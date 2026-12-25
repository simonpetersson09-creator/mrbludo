-- Minimal stand-ins for the hosted platform pieces the migrations reference.
-- Used ONLY by the throwaway local test database (scripts/test-db/run.sh), never applied anywhere else.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY,
  email text,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb
);
-- Same contract as the hosted auth.uid(): the signed-in user's id from the request claims.
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(coalesce(current_setting('request.jwt.claim.sub', true), current_setting('request.jwt.claims', true)::jsonb ->> 'sub'), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE PUBLICATION supabase_realtime;
-- Login role for the local PostgREST, which switches to anon/authenticated/service_role per request token.
CREATE ROLE authenticator LOGIN NOINHERIT;
GRANT anon, authenticated, service_role TO authenticator;

-- Stand-in for the hosted scheduler: just enough to see which job was switched on or off, and how often.
CREATE SCHEMA cron;
CREATE TABLE cron.job (jobid bigint PRIMARY KEY, jobname text NOT NULL, active boolean NOT NULL DEFAULT true, writes integer NOT NULL DEFAULT 0);
INSERT INTO cron.job (jobid, jobname) VALUES (1, 'ludo-stale-match-cleanup'), (2, 'ludo-maintenance-every-minute');
CREATE FUNCTION cron.alter_job(job_id bigint, schedule text DEFAULT NULL, command text DEFAULT NULL, database text DEFAULT NULL, username text DEFAULT NULL, active boolean DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE cron.job SET active = coalesce(alter_job.active, cron.job.active), writes = writes + 1 WHERE jobid = job_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'could not find valid entry for job %', job_id; END IF;
END $$;
