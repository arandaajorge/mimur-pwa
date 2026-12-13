CREATE TABLE mimur_private.sandbox_expiration_job_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  request_id bigint
);
REVOKE ALL ON mimur_private.sandbox_expiration_job_state FROM PUBLIC, anon, authenticated;
INSERT INTO mimur_private.sandbox_expiration_job_state DEFAULT VALUES;

SELECT cron.schedule('mimur-sandbox-expire-checkouts', '*/15 * * * *', $job$
  UPDATE mimur_private.sandbox_expiration_job_state AS job
  SET request_id = (
    SELECT net.http_post(
      url := 'https://hzkaiqurrzqngzanmppg.supabase.co/functions/v1/mimur-conciliar-vencidos-sandbox',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-mimur-scheduler-token', secret.decrypted_secret),
      body := COALESCE((
        SELECT jsonb_strip_nulls(jsonb_build_object('after', response.content::jsonb->>'next_after'))
        FROM net._http_response AS response
        WHERE response.id = job.request_id AND response.status_code IN (200, 503)
          AND response.content LIKE '{%'
      ), '{}'::jsonb),
      timeout_milliseconds := 60000
    )
    FROM vault.decrypted_secrets AS secret
    WHERE secret.name = 'mimur_sandbox_expiration_worker'
  )
  WHERE job.singleton;
$job$);
