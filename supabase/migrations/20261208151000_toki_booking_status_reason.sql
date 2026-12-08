-- TOKI SATSUEI: Add client-facing status_reason for booking approval, rejection, and cancellation emails.

ALTER TABLE public.toki_booking_requests
  ADD COLUMN IF NOT EXISTS status_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.toki_booking_requests'::regclass
      AND conname = 'toki_booking_status_reason_length_check'
  ) THEN
    ALTER TABLE public.toki_booking_requests
      ADD CONSTRAINT toki_booking_status_reason_length_check
      CHECK (status_reason IS NULL OR pg_catalog.char_length(status_reason) <= 1000);
  END IF;
END $$;

CREATE OR REPLACE VIEW public.toki_booking_inbox
WITH (security_invoker = true)
AS
  SELECT
    id AS booking_id,
    reference_code,
    status,
    created_at AS submitted_at,
    name AS client_name,
    contact_method,
    contact_value,
    session_type,
    preferred_date AS requested_date,
    alternate_date,
    preferred_time AS requested_time,
    requested_time_of_day_legacy AS legacy_requested_time_of_day,
    location,
    participants,
    notes AS client_notes,
    privacy_consent,
    confirmed_date,
    confirmed_start_time,
    confirmed_end_time,
    admin_notes AS private_admin_notes,
    updated_at AS last_updated,
    booking_terms_version,
    booking_terms_accepted_at,
    total_price,
    reservation_fee,
    reservation_fee_paid,
    reservation_fee_paid_at,
    balance_paid,
    balance_paid_at,
    add_ons,
    additional_photos,
    additional_time,
    delivery_status,
    delivery_folder_url,
    delivery_expires_at,
    client_selected_photos,
    client_selection_submitted_at,
    status_reason
  FROM public.toki_booking_requests;
