-- TOKI SATSUEI: Allow authenticated portfolio admins to create booking records directly from the admin dashboard.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'toki_booking_requests'
      AND policyname = 'portfolio admins insert TOKI booking requests'
  ) THEN
    CREATE POLICY "portfolio admins insert TOKI booking requests"
      ON public.toki_booking_requests
      FOR INSERT
      TO authenticated
      WITH CHECK ((SELECT private.is_portfolio_admin()));
  END IF;
END $$;
