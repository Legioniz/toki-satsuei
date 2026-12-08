(() => {
  "use strict";

  // Frame-busting guard for hosts that do not enforce CSP frame-ancestors (e.g., GitHub Pages).
  if (window.self !== window.top) {
    document.documentElement.innerHTML = "";
    throw new Error("Admin console cannot be embedded in a frame.");
  }

  const SUPABASE_URL = "https://pjuwrngnrrvdiwqspkic.supabase.co";
  const PUBLISHABLE_KEY = "sb_publishable_PRGb0-smtTzCm9VHuM9NOQ_ZFh1wKRS";

  // Elements
  const authSection = document.querySelector("#admin-auth-section");
  const dashboardSection = document.querySelector("#admin-dashboard-section");
  const loginForm = document.querySelector("#admin-login-form");
  const emailInput = document.querySelector("#admin-email");
  const passwordInput = document.querySelector("#admin-password");
  const authError = document.querySelector("#admin-auth-error");
  const userNav = document.querySelector("#admin-user-nav");
  const userEmailDisplay = document.querySelector("#admin-user-email");
  const logoutBtn = document.querySelector("#admin-logout-btn");

  const searchInput = document.querySelector("#admin-search-input");
  const filterPills = document.querySelectorAll(".admin-pill");
  const bookingTbody = document.querySelector("#admin-booking-tbody");
  const syncStatusEl = document.querySelector("#admin-sync-status");
  const syncNowBtn = document.querySelector("#admin-sync-btn");
  const newBookingBtn = document.querySelector("#admin-new-booking-btn");

  // Metrics
  const metricTotal = document.querySelector("#metric-total");
  const metricReview = document.querySelector("#metric-review");
  const metricConfirmed = document.querySelector("#metric-confirmed");
  const metricEditing = document.querySelector("#metric-editing");
  const metricDelivered = document.querySelector("#metric-delivered");

  // Modal
  const modal = document.querySelector("#admin-detail-modal");
  const modalCloseBtn = document.querySelector("#modal-close-btn");
  const modalCancelBtn = document.querySelector("#modal-cancel-btn");
  const modalForm = document.querySelector("#admin-booking-form");
  const modalBookingId = document.querySelector("#modal-booking-id");
  const modalBookingRef = document.querySelector("#modal-booking-ref");
  const modalClientName = document.querySelector("#modal-client-name");
  const modalContactInfo = document.querySelector("#modal-contact-info");
  const modalSessionType = document.querySelector("#modal-session-type");
  const modalRequestedDateTime = document.querySelector("#modal-requested-datetime");
  const modalParticipantsLocation = document.querySelector("#modal-participants-location");
  const modalClientNotes = document.querySelector("#modal-client-notes");
  const modalEditName = document.querySelector("#modal-edit-name");
  const modalEditSession = document.querySelector("#modal-edit-session");
  const modalEditContactMethod = document.querySelector("#modal-edit-contact-method");
  const modalEditContactValue = document.querySelector("#modal-edit-contact-value");
  const modalEditClientEmail = document.querySelector("#modal-edit-client-email");
  const modalEditParticipants = document.querySelector("#modal-edit-participants");
  const modalEditPreferredDate = document.querySelector("#modal-edit-preferred-date");
  const modalEditPreferredTime = document.querySelector("#modal-edit-preferred-time");
  const modalEditLocation = document.querySelector("#modal-edit-location");
  const modalEditNotes = document.querySelector("#modal-edit-notes");
  const modalStatusSelect = document.querySelector("#modal-status-select");
  const modalStatusReason = document.querySelector("#modal-status-reason");
  const modalConfirmedDate = document.querySelector("#modal-confirmed-date");
  const modalStartTime = document.querySelector("#modal-start-time");
  const modalEndTime = document.querySelector("#modal-end-time");
  const modalTotalPrice = document.querySelector("#modal-total-price");
  const modalReservationFee = document.querySelector("#modal-reservation-fee");
  const modalReservationPaid = document.querySelector("#modal-reservation-paid");
  const modalBalancePaid = document.querySelector("#modal-balance-paid");
  const modalDeliveryUrl = document.querySelector("#modal-delivery-url");
  const modalDeliveryToken = document.querySelector("#modal-delivery-token");
  const modalGenTokenBtn = document.querySelector("#modal-gen-token-btn");
  const modalCopyTokenBtn = document.querySelector("#modal-copy-token-btn");
  const modalAdminNotes = document.querySelector("#modal-admin-notes");

  let currentSession = null;
  let allBookings = [];
  let currentFilter = "all";
  let searchQuery = "";
  let adminIdleTimer = null;
  let modalReturnFocus = null;
  let bodyOverflowBeforeModal = "";
  let saveInFlight = false;
  let autoSyncTimer = null;
  const modalSaveBtn = document.querySelector("#modal-save-btn");
  const modalDeleteBtn = document.querySelector("#modal-delete-btn");
  const ADMIN_IDLE_TIMEOUT_MS = 20 * 60 * 1000;
  const AUTO_SYNC_INTERVAL_MS = 15000;

  // Helper: headers for authenticated requests
  function getAuthHeaders() {
    const token = currentSession?.access_token || "";
    return {
      "apikey": PUBLISHABLE_KEY,
      "Authorization": "Bearer " + token,
      "Content-Type": "application/json",
      "Prefer": "return=representation"
    };
  }

  // Auth: Check saved session
  function initSession() {
    try {
      const saved = sessionStorage.getItem("toki_admin_session");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.access_token && parsed?.expires_at > Date.now() / 1000) {
          currentSession = { access_token: parsed.access_token, expires_at: parsed.expires_at, user: { email: parsed.user?.email || "" } };
          sessionStorage.setItem("toki_admin_session", JSON.stringify(currentSession));
          showDashboard();
          return;
        }
      }
    } catch {
      sessionStorage.removeItem("toki_admin_session");
    }
    showAuth();
  }

  function showAuth() {
    if (adminIdleTimer) window.clearTimeout(adminIdleTimer);
    if (autoSyncTimer) window.clearInterval(autoSyncTimer);
    adminIdleTimer = null;
    autoSyncTimer = null;
    currentSession = null;
    allBookings = [];
    sessionStorage.removeItem("toki_admin_session");
    if (emailInput) emailInput.value = "";
    if (passwordInput) passwordInput.value = "";
    if (modal && !modal.hidden) closeBookingModal(true);
    if (bookingTbody) bookingTbody.innerHTML = "";
    authSection.hidden = false;
    dashboardSection.hidden = true;
    userNav.hidden = true;
  }

  function scheduleAdminIdleLogout() {
    if (adminIdleTimer) window.clearTimeout(adminIdleTimer);
    if (currentSession?.access_token) adminIdleTimer = window.setTimeout(() => { void logoutAdminSession(); }, ADMIN_IDLE_TIMEOUT_MS);
  }

  async function logoutAdminSession() {
    const accessToken = currentSession?.access_token || "";
    showAuth();
    if (!accessToken) return;
    try {
      await fetch(SUPABASE_URL + "/auth/v1/logout", { method: "POST", headers: { "apikey": PUBLISHABLE_KEY, "Authorization": "Bearer " + accessToken } });
    } catch { /* Local credentials are cleared even if remote revocation is unavailable. */ }
  }

  ["pointerdown", "keydown", "touchstart"].forEach((eventName) => document.addEventListener(eventName, scheduleAdminIdleLogout, { passive: true }));

  function startAutoSync() {
    if (autoSyncTimer) window.clearInterval(autoSyncTimer);
    autoSyncTimer = window.setInterval(() => {
      if (!currentSession?.access_token) return;
      if (document.visibilityState !== "visible") return;
      if (!modal?.hidden || saveInFlight) return;
      void loadBookings(true);
    }, AUTO_SYNC_INTERVAL_MS);
  }

  function showDashboard() {
    scheduleAdminIdleLogout();
    authSection.hidden = true;
    dashboardSection.hidden = false;
    userNav.hidden = false;
    userEmailDisplay.textContent = currentSession?.user?.email || "Admin";
    loadBookings(false);
    startAutoSync();
  }

  // Auth: Login
  loginForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    authError.style.display = "none";
    const email = emailInput.value.trim();
    const password = passwordInput.value;

    try {
      const res = await fetch(SUPABASE_URL + "/auth/v1/token?grant_type=password", {
        method: "POST",
        headers: {
          "apikey": PUBLISHABLE_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ email, password })
      });

      const data = await res.json();
      if (!res.ok) {
        authError.textContent = data.error_description || data.msg || "Authentication failed. Verify credentials.";
        authError.style.display = "block";
        return;
      }

      // Persist only the short-lived access token; never store the refresh token in browser storage.
      currentSession = { access_token: data.access_token, expires_at: data.expires_at, user: { email: data.user?.email || email } };
      sessionStorage.setItem("toki_admin_session", JSON.stringify(currentSession));
      if (passwordInput) passwordInput.value = "";
      showDashboard();
    } catch (err) {
      authError.textContent = "Unable to connect to authorization service.";
      authError.style.display = "block";
    }
  });

  logoutBtn?.addEventListener("click", () => { void logoutAdminSession(); });

  // Fetch Bookings
  async function loadBookings(silent = false) {
    if (!silent) {
      bookingTbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--admin-subtext);">Fetching booking inbox...</td></tr>`;
    }
    if (syncStatusEl) syncStatusEl.textContent = "Syncing…";
    try {
      const res = await fetch(SUPABASE_URL + "/rest/v1/toki_booking_requests?select=*&order=created_at.desc", {
        headers: getAuthHeaders()
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showAuth();
          return;
        }
        throw new Error("Query failed");
      }

      allBookings = await res.json();
      renderDashboard();
      if (syncStatusEl) {
        const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        syncStatusEl.textContent = `Synced ${now} · Auto 15s`;
      }
    } catch (err) {
      if (syncStatusEl) syncStatusEl.textContent = "Sync error — retry";
      if (!silent) {
        bookingTbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:28px;color:#f1a1a6;">Failed to load bookings. Please check authorization policies.</td></tr>`;
      }
    }
  }

  syncNowBtn?.addEventListener("click", () => { void loadBookings(false); });

  function renderDashboard() {
    updateMetrics();
    renderTable();
  }

  function updateMetrics() {
    metricTotal.textContent = String(allBookings.length);
    metricReview.textContent = String(allBookings.filter(b => b.status === "reviewing").length);
    metricConfirmed.textContent = String(allBookings.filter(b => b.status === "confirmed").length);
    metricEditing.textContent = String(allBookings.filter(b => b.delivery_status === "editing").length);
    metricDelivered.textContent = String(allBookings.filter(b => b.delivery_status === "delivered").length);
  }

  function formatSessionAddons(b) {
    const parts = [];
    const photos = Number(b.additional_photos || 0);
    const mins = Number(b.additional_time || 0);
    if (photos > 0) parts.push(`+${photos} photo${photos === 1 ? "" : "s"}`);
    if (mins > 0) parts.push(`+${mins} mins`);
    return parts.length ? ` (${parts.join(", ")})` : "";
  }

  function renderTable() {
    const filtered = allBookings.filter(b => {
      const matchesFilter = currentFilter === "all" || b.status === currentFilter;
      const q = searchQuery.toLowerCase();
      const matchesSearch = !q ||
        (b.name && b.name.toLowerCase().includes(q)) ||
        (b.reference_code && b.reference_code.toLowerCase().includes(q)) ||
        (b.contact_value && b.contact_value.toLowerCase().includes(q));
      return matchesFilter && matchesSearch;
    });

    if (!filtered.length) {
      bookingTbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--admin-subtext);">No booking records found matching current criteria.</td></tr>`;
      return;
    }

    bookingTbody.innerHTML = filtered.map(b => {
      const statusClass = "status-tag--" + (
        b.status === "new" ? "new" :
        b.status === "reviewing" ? "review" :
        b.status === "confirmed" ? "confirmed" : "cancelled"
      );
      const statusLabel = ({ new: "New", reviewing: "Under Review", confirmed: "Confirmed", declined: "Declined", cancelled: "Cancelled" })[b.status] || "New";
      const feeStatus = b.reservation_fee_paid ? "Fee Paid" : "Fee Due";
      const feeColor = b.reservation_fee_paid ? "#73c4b2" : "#d68c94";

      return `
        <tr data-id="${b.id}">
          <td><strong style="font-family:var(--c-mono, monospace);">${escapeHtml(b.reference_code || "N/A")}</strong></td>
          <td>
            <div style="font-weight:600;color:#e2eaf4;">${escapeHtml(b.name || "Anonymous")}</div>
            <div style="font-size:11px;color:var(--admin-subtext);font-family:var(--c-mono, monospace);">${escapeHtml(b.contact_method || "")}: ${escapeHtml(b.contact_value || "")}</div>
          </td>
          <td>
            <div style="color:#ede6dd;">${escapeHtml((b.session_type || "Session") + formatSessionAddons(b))}</div>
            <div style="font-size:12px;color:var(--admin-subtext);">${escapeHtml(b.confirmed_date || b.preferred_date || "Unscheduled")} (${escapeHtml(b.preferred_time || "TBD")})</div>
          </td>
          <td><span class="status-tag ${statusClass}">${escapeHtml(statusLabel)}</span></td>
          <td>
            <div style="font-size:12px;color:${feeColor};">${feeStatus}</div>
            <div style="font-size:11px;color:var(--admin-subtext);font-family:var(--c-mono, monospace);">₱${Number(b.total_price || 0).toFixed(2)}</div>
          </td>
          <td>
            <button type="button" class="admin-btn admin-btn-secondary btn-manage-booking admin-action-btn" data-id="${b.id}" style="width:auto;min-height:32px;padding:0 12px;font-size:11px;">Manage</button>
          </td>
        </tr>
      `;
    }).join("");

    bookingTbody.querySelectorAll(".btn-manage-booking").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.id;
        const booking = allBookings.find(b => String(b.id) === String(id));
        if (booking) openBookingModal(booking);
      });
    });
  }

  // Filter & Search Events
  filterPills.forEach(pill => {
    pill.addEventListener("click", () => {
      filterPills.forEach(p => p.classList.remove("is-active"));
      pill.classList.add("is-active");
      currentFilter = pill.dataset.status;
      renderTable();
    });
  });

  searchInput?.addEventListener("input", (e) => {
    searchQuery = e.target.value.trim();
    renderTable();
  });

  function generateReferenceCode() {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    let code = "TOKI-";
    for (let i = 0; i < 8; i += 1) code += chars[bytes[i] % chars.length];
    return code;
  }

  // Modal Open (Edit or Create)
  function openBookingModal(b) {
    const isCreate = !b;
    modalBookingId.value = isCreate ? "" : b.id;
    modalBookingRef.textContent = isCreate ? "NEW BOOKING" : (b.reference_code || "TOKI-");
    modalClientName.textContent = isCreate ? "Create Booking Record" : (b.name || "Client");
    modalContactInfo.textContent = isCreate ? "New Supabase record" : `${b.contact_method || "Contact"}: ${b.contact_value || "Not provided"}${b.client_email && b.contact_method !== "email" ? ` · Email: ${b.client_email}` : ""}`;
    modalSessionType.textContent = isCreate ? "Select package below" : ((b.session_type || "Session") + formatSessionAddons(b));
    modalRequestedDateTime.textContent = isCreate ? "Set date & time below" : (`${b.preferred_date || "Unscheduled"} at ${b.preferred_time || "TBD"}${b.alternate_date ? ` (Alt: ${b.alternate_date})` : ""}`);
    modalParticipantsLocation.textContent = isCreate ? "Set participants & location below" : (`${b.participants || 1} participant(s) at ${b.location || "Quezon City"}`);
    modalClientNotes.textContent = isCreate ? "Enter notes in the editable field below." : (b.notes || "No additional notes provided.");

    if (modalEditName) modalEditName.value = isCreate ? "" : (b.name || "");
    if (modalEditSession) modalEditSession.value = isCreate ? "Toki Portraits" : (b.session_type || "Toki Portraits");
    if (modalEditContactMethod) modalEditContactMethod.value = isCreate ? "email" : (b.contact_method || "email");
    if (modalEditContactValue) modalEditContactValue.value = isCreate ? "" : (b.contact_value || "");
    if (modalEditClientEmail) modalEditClientEmail.value = isCreate ? "" : (b.client_email || "");
    if (modalEditParticipants) modalEditParticipants.value = isCreate ? "1" : String(b.participants || 1);
    if (modalEditPreferredDate) modalEditPreferredDate.value = isCreate ? new Date().toISOString().slice(0, 10) : (b.preferred_date || "");
    if (modalEditPreferredTime) modalEditPreferredTime.value = isCreate ? "14:00" : (b.preferred_time ? String(b.preferred_time).slice(0, 5) : "14:00");
    if (modalEditLocation) modalEditLocation.value = isCreate ? "Quezon City" : (b.location || "");
    if (modalEditNotes) modalEditNotes.value = isCreate ? "" : (b.notes || "");

    modalStatusSelect.value = isCreate ? "new" : (b.status || "new");
    modalConfirmedDate.value = isCreate ? "" : (b.confirmed_date || "");
    modalStartTime.value = (!isCreate && b.confirmed_start_time) ? b.confirmed_start_time.slice(0, 8) : "";
    modalEndTime.value = (!isCreate && b.confirmed_end_time) ? b.confirmed_end_time.slice(0, 8) : "";

    const totalNum = (!isCreate && b.total_price) ? Number(b.total_price) : 0;
    modalTotalPrice.value = totalNum > 0 ? totalNum.toFixed(2) : "";
    modalReservationFee.value = totalNum > 0 ? (totalNum * 0.50).toFixed(2) : "";
    modalReservationPaid.checked = isCreate ? false : Boolean(b.reservation_fee_paid);
    modalBalancePaid.checked = isCreate ? false : Boolean(b.balance_paid);

    modalDeliveryUrl.value = isCreate ? "" : (b.delivery_folder_url || "");
    modalDeliveryToken.value = "";
    modalDeliveryToken.dataset.hasToken = isCreate ? "false" : String(Boolean(b.delivery_token_hash));
    modalDeliveryToken.dataset.currentStatus = isCreate ? "pending" : (b.delivery_status || "pending");
    modalDeliveryToken.placeholder = (!isCreate && b.delivery_token_hash) ? "Saved key cannot be viewed. Generate a new key to rotate it." : "Generate a new private key";
    if (modalStatusReason) modalStatusReason.value = isCreate ? "" : (b.status_reason || "");
    modalAdminNotes.value = isCreate ? "" : (b.admin_notes || "");

    if (modalDeleteBtn) modalDeleteBtn.hidden = isCreate;
    if (modalSaveBtn) modalSaveBtn.textContent = isCreate ? "Create Booking ↗" : "Save Changes ↗";

    modalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    bodyOverflowBeforeModal = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    modal.hidden = false;
    (isCreate ? modalEditName : modalCloseBtn)?.focus({ preventScroll: true });
  }

  newBookingBtn?.addEventListener("click", () => { openBookingModal(null); });

  modalTotalPrice?.addEventListener("input", () => {
    const total = Number(modalTotalPrice.value);
    if (modalReservationFee) {
      modalReservationFee.value = (Number.isFinite(total) && total > 0) ? (total * 0.50).toFixed(2) : "";
    }
  });

  function closeBookingModal(force = false) {
    if (saveInFlight && !force) return;
    modalDeliveryToken.value = "";
    modal.hidden = true;
    document.body.style.overflow = bodyOverflowBeforeModal;
    const returnTarget = modalReturnFocus;
    modalReturnFocus = null;
    if (returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
  }

  modalCloseBtn?.addEventListener("click", () => closeBookingModal());
  modalCancelBtn?.addEventListener("click", () => closeBookingModal());
  modal?.addEventListener("click", event => {
    if (event.target === modal) closeBookingModal();
  });
  document.addEventListener("keydown", event => {
    if (!modal || modal.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeBookingModal();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(modal.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(element => element.getClientRects().length > 0 && !element.closest("[hidden]"));
    if (!focusable.length) {
      event.preventDefault();
      modalCloseBtn?.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  });

  modalGenTokenBtn?.addEventListener("click", () => {
    if (!window.crypto || typeof window.crypto.getRandomValues !== "function") {
      modalDeliveryToken.value = "";
      window.alert("Secure token generation is unavailable in this browser. Use an updated browser over HTTPS.");
      return;
    }
    const bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);
    const token = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
    modalDeliveryToken.value = "toki-" + token;
    modalDeliveryToken.dataset.hasToken = "true";
  });

  modalCopyTokenBtn?.addEventListener("click", async () => {
    const token = modalDeliveryToken.value.trim();
    if (!token) return window.alert("Generate a new access key first.");
    try { await navigator.clipboard.writeText(token); window.alert("Access key copied. Store it securely; it cannot be retrieved after this window closes."); }
    catch { window.alert("Clipboard access is unavailable. Select and copy the key manually before saving."); }
  });

  async function sha256Hex(value) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  // Save changes (Create or Update)
  modalForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (saveInFlight) return;
    const id = modalBookingId.value;
    const isCreate = !id;

    const deliveryUrl = modalDeliveryUrl.value.trim();
    const newDeliveryToken = modalDeliveryToken.value.trim();
    if (newDeliveryToken && (!/^toki-[0-9a-f]{64}$/.test(newDeliveryToken) || !deliveryUrl)) return window.alert("A valid generated access key and a private HTTPS delivery URL are both required.");
    if (deliveryUrl) {
      try { if (new URL(deliveryUrl).protocol !== "https:") throw new Error("HTTPS required"); }
      catch { return window.alert("The private delivery URL must be a valid HTTPS URL."); }
    }
    const statusValue = modalStatusSelect.value;
    const statusReason = modalStatusReason ? modalStatusReason.value.trim() : "";
    if ((statusValue === "declined" || statusValue === "cancelled") && !statusReason) {
      window.alert("Please enter a reason for declining or cancelling this booking so the client can be notified.");
      modalStatusReason?.focus();
      return;
    }

    const editName = modalEditName ? modalEditName.value.trim() : "";
    const editContactMethod = modalEditContactMethod ? modalEditContactMethod.value : "email";
    const editContactValue = modalEditContactValue ? modalEditContactValue.value.trim() : "";
    const editClientEmail = modalEditClientEmail ? (modalEditClientEmail.value.trim() || null) : null;
    const editSession = modalEditSession ? modalEditSession.value : "Toki Portraits";
    const editParticipants = modalEditParticipants ? Number(modalEditParticipants.value || 1) : 1;
    const editPreferredDate = modalEditPreferredDate ? modalEditPreferredDate.value : "";
    const editPreferredTime = modalEditPreferredTime ? modalEditPreferredTime.value : "";
    const editLocation = modalEditLocation ? modalEditLocation.value.trim() : "";
    const editNotes = modalEditNotes ? modalEditNotes.value.trim() : "";

    if (!editName || !editContactValue || !editPreferredDate || !editPreferredTime || !editLocation) {
      window.alert("Client name, contact detail, requested date/time, and location are required.");
      return;
    }

    const payload = {
      name: editName,
      session_type: editSession,
      contact_method: editContactMethod,
      contact_value: editContactValue,
      client_email: editClientEmail,
      participants: Number.isInteger(editParticipants) && editParticipants >= 1 ? editParticipants : 1,
      preferred_date: editPreferredDate,
      preferred_time: editPreferredTime,
      location: editLocation,
      notes: editNotes || "Added via admin dashboard.",
      status: statusValue,
      status_reason: statusReason || null,
      confirmed_date: modalConfirmedDate.value || null,
      confirmed_start_time: modalStartTime.value || null,
      confirmed_end_time: modalEndTime.value || null,
      total_price: modalTotalPrice.value ? Number(modalTotalPrice.value) : 0,
      reservation_fee: modalTotalPrice.value ? Number((Number(modalTotalPrice.value) * 0.50).toFixed(2)) : 0,
      reservation_fee_paid: modalReservationPaid.checked,
      reservation_fee_paid_at: modalReservationPaid.checked ? new Date().toISOString() : null,
      balance_paid: modalBalancePaid.checked,
      balance_paid_at: modalBalancePaid.checked ? new Date().toISOString() : null,
      delivery_folder_url: deliveryUrl || null,
      admin_notes: modalAdminNotes.value.trim() || null,
      updated_at: new Date().toISOString()
    };

    if (isCreate) {
      payload.reference_code = generateReferenceCode();
      payload.privacy_consent = true;
      payload.booking_terms_accepted_at = new Date().toISOString();
      payload.booking_terms_version = "2026-11-16-v1";
    }

    saveInFlight = true;
    if (modalSaveBtn) {
      modalSaveBtn.disabled = true;
      modalSaveBtn.textContent = isCreate ? "Creating…" : "Saving…";
    }
    if (modalDeleteBtn) modalDeleteBtn.disabled = true;
    if (modalCancelBtn) modalCancelBtn.disabled = true;
    if (modalCloseBtn) modalCloseBtn.disabled = true;
    try {
      if (newDeliveryToken) {
        payload.delivery_token_hash = await sha256Hex(newDeliveryToken);
        payload.delivery_expires_at = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        payload.delivery_status = "ready";
      } else if (!deliveryUrl && modalDeliveryToken.dataset.hasToken === "true") {
        payload.delivery_token_hash = null; payload.delivery_expires_at = null; payload.delivery_status = "revoked";
      }
      const endpoint = isCreate
        ? SUPABASE_URL + "/rest/v1/toki_booking_requests"
        : SUPABASE_URL + `/rest/v1/toki_booking_requests?id=eq.${id}`;
      const res = await fetch(endpoint, {
        method: isCreate ? "POST" : "PATCH",
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        alert(`Failed to ${isCreate ? "create" : "update"} booking. Check the details and try again.`);
        return;
      }

      closeBookingModal(true);
      loadBookings(false);
    } catch {
      alert(`Network error ${isCreate ? "creating" : "updating"} booking. Your changes were not confirmed; please retry.`);
    } finally {
      saveInFlight = false;
      if (modalSaveBtn) {
        modalSaveBtn.disabled = false;
        modalSaveBtn.textContent = isCreate ? "Create Booking ↗" : "Save Changes ↗";
      }
      if (modalDeleteBtn) modalDeleteBtn.disabled = false;
      if (modalCancelBtn) modalCancelBtn.disabled = false;
      if (modalCloseBtn) modalCloseBtn.disabled = false;
    }
  });

  // Delete booking
  modalDeleteBtn?.addEventListener("click", async () => {
    const id = modalBookingId.value;
    if (!id || saveInFlight) return;
    const refLabel = modalBookingRef?.textContent || "this booking";
    if (!window.confirm(`Permanently delete ${refLabel} from Supabase? This cannot be undone.`)) return;

    saveInFlight = true;
    if (modalDeleteBtn) modalDeleteBtn.disabled = true;
    if (modalSaveBtn) modalSaveBtn.disabled = true;
    try {
      const res = await fetch(SUPABASE_URL + `/rest/v1/toki_booking_requests?id=eq.${id}`, {
        method: "DELETE",
        headers: getAuthHeaders()
      });
      if (!res.ok) {
        alert("Failed to delete booking. Please check permissions and retry.");
        return;
      }
      closeBookingModal(true);
      loadBookings(false);
    } catch {
      alert("Network error deleting booking. Please retry.");
    } finally {
      saveInFlight = false;
      if (modalDeleteBtn) modalDeleteBtn.disabled = false;
      if (modalSaveBtn) modalSaveBtn.disabled = false;
    }
  });

  function escapeHtml(str) {
    return String(str).replace(/[&<>'"]/g, tag => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      "\"": "&quot;"
    }[tag] || tag));
  }

  // Initialize
  initSession();
})();
