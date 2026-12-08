// Supabase Edge Function: Automated Google Apps Script (Gmail) notifications for TOKI SATSUEI bookings.
// Triggered by Supabase Database Webhooks on public.toki_booking_requests (INSERT and UPDATE).
// Required Edge Function secrets:
// - GOOGLE_SCRIPT_WEBHOOK_URL: Deployed Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec)
// - GOOGLE_SCRIPT_SECRET: Shared secret verified by Apps Script doPost(e)
// - TOKI_OWNER_EMAIL: Destination email for new-booking alerts
// - TOKI_WEBHOOK_SECRET: Shared secret sent in the `x-toki-webhook-secret` header
// Optional Edge Function secret:
// - TOKI_REPLY_TO_EMAIL: Reply-To email shown to clients (defaults to TOKI_OWNER_EMAIL)

const GOOGLE_SCRIPT_WEBHOOK_URL = (Deno.env.get('GOOGLE_SCRIPT_WEBHOOK_URL') ?? '').trim()
const GOOGLE_SCRIPT_SECRET = (Deno.env.get('GOOGLE_SCRIPT_SECRET') ?? '').trim()
const OWNER_EMAIL = (Deno.env.get('TOKI_OWNER_EMAIL') ?? '').trim()
const CLIENT_REPLY_TO = (Deno.env.get('TOKI_REPLY_TO_EMAIL') ?? OWNER_EMAIL).trim()
const WEBHOOK_SECRET = Deno.env.get('TOKI_WEBHOOK_SECRET') ?? ''

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const CLIENT_NOTIFY_STATUSES = new Set(['confirmed', 'declined', 'cancelled'])

const jsonHeaders = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
}

function jsonResponse(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders })
}

function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder()
  const aBytes = encoder.encode(a)
  const bBytes = encoder.encode(b)
  if (aBytes.length !== bBytes.length) return false
  let diff = 0
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i] ^ bBytes[i]
  }
  return diff === 0
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim()
}

function isValidEmail(value: string): boolean {
  return value.length > 0 && value.length <= 254 && EMAIL_PATTERN.test(value)
}

function resolveClientEmail(record: Record<string, unknown>): string {
  const explicitEmail = readText(record.client_email)
  if (isValidEmail(explicitEmail)) return explicitEmail
  const contactMethod = readText(record.contact_method)
  const contactValue = readText(record.contact_value)
  if (contactMethod === 'email' && isValidEmail(contactValue)) return contactValue
  return ''
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>'"]/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;',
  }[ch] ?? ch))
}

function formatMoney(value: unknown): string {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return 'TBD / Free'
  return `PHP ${num.toFixed(2)}`
}

async function sendViaGoogleScript(options: {
  to: string
  replyTo?: string
  subject: string
  text: string
  html: string
}) {
  const res = await fetch(GOOGLE_SCRIPT_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'follow',
    body: JSON.stringify({
      secret: GOOGLE_SCRIPT_SECRET,
      to: options.to,
      ...(options.replyTo ? { replyTo: options.replyTo } : {}),
      subject: options.subject,
      text: options.text,
      html: options.html,
    }),
  })

  const rawText = await res.text()
  if (!res.ok) {
    throw new Error(`Apps Script HTTP ${res.status}: ${rawText}`)
  }

  let parsed: Record<string, unknown> | null = null
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>
  } catch {
    throw new Error(`Apps Script returned non-JSON response: ${rawText.slice(0, 200)}`)
  }

  if (parsed?.ok !== true) {
    throw new Error(`Apps Script error: ${String(parsed?.error ?? rawText.slice(0, 200))}`)
  }
}

function buildOwnerNewBookingEmail(record: Record<string, unknown>) {
  const refCode = sanitizeHeader(readText(record.reference_code) || 'N/A')
  const clientName = sanitizeHeader(readText(record.name) || 'Client')
  const contactMethod = readText(record.contact_method) || 'N/A'
  const contactValue = readText(record.contact_value) || 'N/A'
  const clientEmail = resolveClientEmail(record)
  const sessionType = readText(record.session_type) || 'N/A'
  const preferredDate = readText(record.preferred_date) || 'TBD'
  const preferredTime = readText(record.preferred_time) || 'TBD'
  const alternateDate = readText(record.alternate_date) || 'None'
  const location = readText(record.location) || 'TBD'
  const participants = Number(record.participants || 1)
  const additionalPhotos = Number(record.additional_photos || 0)
  const additionalTime = Number(record.additional_time || 0)
  const totalPrice = formatMoney(record.total_price)
  const reservationFee = formatMoney(record.reservation_fee)
  const notes = readText(record.notes) || 'None'

  const subject = `[TOKI SATSUEI] New Booking Request — ${refCode} (${clientName})`
  const replyTo = clientEmail || undefined

  const text = [
    `New booking request received in Supabase.`,
    ``,
    `Reference: ${refCode}`,
    `Client: ${clientName}`,
    `Contact (${contactMethod}): ${contactValue}`,
    ...(clientEmail && contactMethod !== 'email' ? [`Email: ${clientEmail}`] : []),
    `Session: ${sessionType}`,
    `Preferred Date & Time: ${preferredDate} at ${preferredTime}`,
    `Alternate Date: ${alternateDate}`,
    `Location: ${location}`,
    `Participants: ${participants}`,
    `Add-ons: +${additionalPhotos} photos, +${additionalTime} mins`,
    `Estimated Total: ${totalPrice} (20% Reservation Fee: ${reservationFee})`,
    ``,
    `Client Notes:`,
    notes,
  ].join('\n')

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; color: #1f1f1f; line-height: 1.6;">
      <h2 style="margin-bottom: 8px; color: #111;">New Booking Request</h2>
      <p style="margin-top: 0; color: #555;">A new booking record was saved in Supabase.</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px;">
        <tr><td style="padding: 6px 0; color: #666; width: 160px;">Reference Code</td><td style="padding: 6px 0;"><strong>${escapeHtml(refCode)}</strong></td></tr>
        <tr><td style="padding: 6px 0; color: #666;">Client Name</td><td style="padding: 6px 0;">${escapeHtml(clientName)}</td></tr>
        <tr><td style="padding: 6px 0; color: #666;">Contact (${escapeHtml(contactMethod)})</td><td style="padding: 6px 0;">${escapeHtml(contactValue)}</td></tr>
        ${clientEmail && contactMethod !== 'email' ? `<tr><td style="padding: 6px 0; color: #666;">Email</td><td style="padding: 6px 0;">${escapeHtml(clientEmail)}</td></tr>` : ''}
        <tr><td style="padding: 6px 0; color: #666;">Session Type</td><td style="padding: 6px 0;">${escapeHtml(sessionType)}</td></tr>
        <tr><td style="padding: 6px 0; color: #666;">Preferred Schedule</td><td style="padding: 6px 0;">${escapeHtml(preferredDate)} at ${escapeHtml(preferredTime)}</td></tr>
        <tr><td style="padding: 6px 0; color: #666;">Alternate Date</td><td style="padding: 6px 0;">${escapeHtml(alternateDate)}</td></tr>
        <tr><td style="padding: 6px 0; color: #666;">Location</td><td style="padding: 6px 0;">${escapeHtml(location)}</td></tr>
        <tr><td style="padding: 6px 0; color: #666;">Participants</td><td style="padding: 6px 0;">${escapeHtml(participants)}</td></tr>
        <tr><td style="padding: 6px 0; color: #666;">Add-ons</td><td style="padding: 6px 0;">+${escapeHtml(additionalPhotos)} photos, +${escapeHtml(additionalTime)} mins</td></tr>
        <tr><td style="padding: 6px 0; color: #666;">Estimated Total</td><td style="padding: 6px 0;">${escapeHtml(totalPrice)} (20% Fee: ${escapeHtml(reservationFee)})</td></tr>
      </table>
      <div style="background: #f6f4f0; padding: 12px 16px; border-radius: 6px; margin-top: 12px;">
        <div style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: #666; margin-bottom: 4px;">Client Notes</div>
        <div style="white-space: pre-wrap; font-size: 14px;">${escapeHtml(notes)}</div>
      </div>
    </div>
  `

  return { to: OWNER_EMAIL, replyTo, subject, text, html }
}

function buildClientStatusEmail(record: Record<string, unknown>, newStatus: string) {
  const refCode = sanitizeHeader(readText(record.reference_code) || 'N/A')
  const clientName = readText(record.name) || 'there'
  const clientEmail = resolveClientEmail(record)
  const sessionType = readText(record.session_type) || 'Photography Session'
  const confirmedDate = readText(record.confirmed_date) || readText(record.preferred_date) || 'TBD'
  const startTime = readText(record.confirmed_start_time) || readText(record.preferred_time) || 'TBD'
  const endTime = readText(record.confirmed_end_time)
  const scheduleDisplay = endTime ? `${confirmedDate} (${startTime} - ${endTime})` : `${confirmedDate} at ${startTime}`
  const location = readText(record.location) || 'TBD'
  const statusReason = readText(record.status_reason)
  const totalPrice = formatMoney(record.total_price)
  const reservationFee = formatMoney(record.reservation_fee)

  const statusConfig: Record<string, { title: string; subjectTag: string; intro: string; reasonLabel: string }> = {
    confirmed: {
      title: 'Booking Accepted',
      subjectTag: 'Booking Accepted',
      intro: 'Good news! Your booking request with TOKI SATSUEI has been accepted and confirmed.',
      reasonLabel: 'Note from TOKI SATSUEI',
    },
    declined: {
      title: 'Booking Declined',
      subjectTag: 'Booking Declined',
      intro: 'Thank you for reaching out to TOKI SATSUEI. Unfortunately, we are unable to accept your booking request at this time.',
      reasonLabel: 'Reason',
    },
    cancelled: {
      title: 'Booking Cancelled',
      subjectTag: 'Booking Cancelled',
      intro: 'Your booking with TOKI SATSUEI has been cancelled.',
      reasonLabel: 'Cancellation Reason',
    },
  }

  const config = statusConfig[newStatus]
  const subject = `[TOKI SATSUEI] ${config.subjectTag} — ${refCode}`
  const reasonText = statusReason || (newStatus === 'confirmed' ? '' : 'No additional reason was specified.')

  const textLines = [
    `Hi ${clientName},`,
    ``,
    config.intro,
    ``,
    `Reference Code: ${refCode}`,
    `Session Type: ${sessionType}`,
    `Schedule: ${scheduleDisplay}`,
    `Location: ${location}`,
  ]

  if (newStatus === 'confirmed') {
    textLines.push(`Agreed Total: ${totalPrice}`)
    textLines.push(`20% Reservation Fee: ${reservationFee}`)
  }

  if (reasonText) {
    textLines.push(``, `${config.reasonLabel}:`, reasonText)
  }

  textLines.push(``, `— TOKI SATSUEI`)

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; color: #1f1f1f; line-height: 1.6;">
      <h2 style="margin-bottom: 8px; color: #111;">${escapeHtml(config.title)}</h2>
      <p>Hi ${escapeHtml(clientName)},</p>
      <p>${escapeHtml(config.intro)}</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px;">
        <tr><td style="padding: 6px 0; color: #666; width: 160px;">Reference Code</td><td style="padding: 6px 0;"><strong>${escapeHtml(refCode)}</strong></td></tr>
        <tr><td style="padding: 6px 0; color: #666;">Session Type</td><td style="padding: 6px 0;">${escapeHtml(sessionType)}</td></tr>
        <tr><td style="padding: 6px 0; color: #666;">Schedule</td><td style="padding: 6px 0;">${escapeHtml(scheduleDisplay)}</td></tr>
        <tr><td style="padding: 6px 0; color: #666;">Location</td><td style="padding: 6px 0;">${escapeHtml(location)}</td></tr>
        ${newStatus === 'confirmed' ? `
          <tr><td style="padding: 6px 0; color: #666;">Agreed Total</td><td style="padding: 6px 0;">${escapeHtml(totalPrice)}</td></tr>
          <tr><td style="padding: 6px 0; color: #666;">20% Reservation Fee</td><td style="padding: 6px 0;">${escapeHtml(reservationFee)}</td></tr>
        ` : ''}
      </table>
      ${reasonText ? `
        <div style="background: #f6f4f0; padding: 12px 16px; border-radius: 6px; margin: 16px 0;">
          <div style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: #666; margin-bottom: 4px;">${escapeHtml(config.reasonLabel)}</div>
          <div style="white-space: pre-wrap; font-size: 14px;">${escapeHtml(reasonText)}</div>
        </div>
      ` : ''}
      <p style="margin-top: 24px;">— TOKI SATSUEI</p>
    </div>
  `

  return {
    to: clientEmail,
    replyTo: isValidEmail(CLIENT_REPLY_TO) ? CLIENT_REPLY_TO : undefined,
    subject,
    text: textLines.join('\n'),
    html,
  }
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return jsonResponse({ ok: false, message: 'Method not allowed.' }, 405)
  }

  if (!WEBHOOK_SECRET || !GOOGLE_SCRIPT_WEBHOOK_URL || !GOOGLE_SCRIPT_SECRET || !OWNER_EMAIL) {
    console.error('toki-booking-email is missing required Google Apps Script or webhook secrets.')
    return jsonResponse({ ok: false, message: 'Email service is not configured.' }, 500)
  }

  const providedSecret = request.headers.get('x-toki-webhook-secret') ?? ''
  if (!timingSafeEqual(providedSecret, WEBHOOK_SECRET)) {
    return jsonResponse({ ok: false, message: 'Unauthorized.' }, 401)
  }

  let payload: Record<string, unknown>
  try {
    payload = await request.json()
  } catch {
    return jsonResponse({ ok: false, message: 'Invalid JSON payload.' }, 400)
  }

  const eventType = readText(payload.type).toUpperCase()
  const tableName = readText(payload.table)
  const record = (payload.record && typeof payload.record === 'object' ? payload.record : null) as Record<string, unknown> | null
  const oldRecord = (payload.old_record && typeof payload.old_record === 'object' ? payload.old_record : null) as Record<string, unknown> | null

  if (tableName !== 'toki_booking_requests' || !record) {
    return jsonResponse({ ok: true, skipped: 'ignored_event' }, 200)
  }

  let mailOptions: { to: string; replyTo?: string; subject: string; text: string; html: string } | null = null

  if (eventType === 'INSERT') {
    mailOptions = buildOwnerNewBookingEmail(record)
  } else if (eventType === 'UPDATE') {
    const newStatus = readText(record.status)
    const oldStatus = readText(oldRecord?.status)

    if (newStatus === oldStatus || !CLIENT_NOTIFY_STATUSES.has(newStatus)) {
      return jsonResponse({ ok: true, skipped: 'no_notifiable_status_change' }, 200)
    }

    const clientEmail = resolveClientEmail(record)
    if (!clientEmail) {
      return jsonResponse({ ok: true, skipped: 'client_contact_not_email' }, 200)
    }

    mailOptions = buildClientStatusEmail(record, newStatus)
  } else {
    return jsonResponse({ ok: true, skipped: 'unsupported_event_type' }, 200)
  }

  try {
    await sendViaGoogleScript(mailOptions)
    console.info('Booking email sent via Google Apps Script', {
      eventType,
      referenceCode: readText(record.reference_code) || 'unknown',
      status: readText(record.status) || 'unknown',
    })
    return jsonResponse({ ok: true, sent: true }, 200)
  } catch (error) {
    console.error('Failed to send booking email via Google Apps Script:', error instanceof Error ? error.message : 'unknown')
    return jsonResponse({ ok: false, message: 'Failed to send email.' }, 500)
  }
})
