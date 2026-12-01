-- TOKI SATSUEI scheduled database maintenance.
-- Database and pg_cron use UTC/GMT. These schedules run at 02:05 and
-- 02:10 Asia/Manila respectively.

create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- Expired anonymous quota buckets are no longer needed for rate limiting.
delete from public.submission_rate_limits
where expires_at < clock_timestamp();

select cron.schedule(
  'toki-expired-rate-limit-cleanup',
  '5 18 * * *',
  $job$
    delete from public.submission_rate_limits
    where expires_at < clock_timestamp();
  $job$
);

-- Retain 30 days of scheduler execution history for diagnostics.
select cron.schedule(
  'toki-cron-run-history-cleanup',
  '10 18 * * *',
  $job$
    delete from cron.job_run_details
    where end_time < clock_timestamp() - interval '30 days';
  $job$
);
