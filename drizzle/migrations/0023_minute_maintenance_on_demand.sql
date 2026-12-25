-- The every-minute maintenance schedule runs only while it has work; otherwise it is switched off so the backend can rest.

-- Which scheduler job is the minute job, and whether we last switched it on. Server-only.
CREATE TABLE public.maintenance_schedule (
  id integer PRIMARY KEY CHECK (id = 1),
  job_id bigint NOT NULL,
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.maintenance_schedule TO service_role;
ALTER TABLE public.maintenance_schedule ENABLE ROW LEVEL SECURITY;
INSERT INTO public.maintenance_schedule (id, job_id, active) VALUES (1, 2, true);

-- Switches the minute schedule on or off. Skips the scheduler when it is already in that state (unless forced),
-- does nothing where no scheduler exists, and never fails its caller (a match start must not depend on it).
CREATE OR REPLACE FUNCTION public.set_minute_maintenance(_active boolean, _force boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE jid bigint; cur boolean;
BEGIN
  SELECT job_id, active INTO jid, cur FROM public.maintenance_schedule WHERE id = 1;
  IF jid IS NULL OR (cur = _active AND NOT _force) THEN RETURN false; END IF;
  IF to_regnamespace('cron') IS NULL THEN RETURN false; END IF;
  EXECUTE 'SELECT cron.alter_job($1, active := $2)' USING jid, _active;
  UPDATE public.maintenance_schedule SET active = _active, updated_at = now() WHERE id = 1;
  RETURN true;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'set_minute_maintenance failed: %', SQLERRM;
  RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.set_minute_maintenance(boolean, boolean) FROM PUBLIC, anon, authenticated;

-- Is there anything the minute job must do? Running quick matches (turn clock), or reminders that are due.
CREATE OR REPLACE FUNCTION public.maintenance_work_pending(_reminders boolean DEFAULT true) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.matches WHERE status = 'playing' AND NOT is_private)
    OR (_reminders AND (
      EXISTS (
        SELECT 1 FROM public.matches m
        JOIN public.push_tokens t
          ON t.nudges AND m.state->>'current' ~ '^[0-9]+$'
         AND t.user_id::text = m.state->'players'->((m.state->>'current')::int)->>'id'
        WHERE m.status = 'playing' AND m.is_private
          AND m.turn_started_at < now() - interval '30 minutes'
          AND NOT EXISTS (
            SELECT 1 FROM public.push_sent s
            WHERE s.user_id = t.user_id AND s.key LIKE 'remind:' || m.id::text || ':%'
              AND s.created_at > now() - interval '6 hours'))
      OR EXISTS (SELECT 1 FROM public.weekly_reminder_targets(1))))
$$;
REVOKE ALL ON FUNCTION public.maintenance_work_pending(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_work_pending(boolean) TO service_role;

-- Decides on/off in one step. The lock is shared with the match-start trigger, so a match that starts
-- while a run is switching the job off always ends with the job on.
CREATE OR REPLACE FUNCTION public.maintenance_settle(_reminders boolean DEFAULT true, _force boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pending boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ludo-minute-maintenance'));
  pending := public.maintenance_work_pending(_reminders);
  PERFORM public.set_minute_maintenance(pending, _force);
  RETURN pending;
END $$;
REVOKE ALL ON FUNCTION public.maintenance_settle(boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_settle(boolean, boolean) TO service_role;

-- A quick match that begins switches the minute job on at once.
CREATE OR REPLACE FUNCTION public.arm_minute_maintenance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ludo-minute-maintenance'));
  PERFORM public.set_minute_maintenance(true);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.arm_minute_maintenance() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS arm_minute_maintenance_insert ON public.matches;
CREATE TRIGGER arm_minute_maintenance_insert AFTER INSERT ON public.matches
  FOR EACH ROW WHEN (NEW.status = 'playing' AND NOT NEW.is_private)
  EXECUTE FUNCTION public.arm_minute_maintenance();
DROP TRIGGER IF EXISTS arm_minute_maintenance_update ON public.matches;
CREATE TRIGGER arm_minute_maintenance_update AFTER UPDATE OF status ON public.matches
  FOR EACH ROW WHEN (NEW.status = 'playing' AND NOT NEW.is_private AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.arm_minute_maintenance();

-- Unchanged clean-up windows. Each run now ends by switching the minute job on or off to match the work waiting;
-- the hourly run thereby also repairs the switch if it ever drifted (forced write at minute 17).
CREATE OR REPLACE FUNCTION public.cleanup_stale_matches() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w int; q int; g int; p int; e int;
BEGIN
  UPDATE public.matches SET status = 'abandoned', updated_at = now() WHERE status = 'waiting' AND created_at < now() - interval '6 hours';
  GET DIAGNOSTICS w = ROW_COUNT;
  UPDATE public.matches SET status = 'abandoned', updated_at = now() WHERE status = 'playing' AND NOT is_private AND updated_at < now() - interval '24 hours';
  GET DIAGNOSTICS q = ROW_COUNT;
  UPDATE public.matches m SET status = 'abandoned', updated_at = now() WHERE m.status = 'playing' AND NOT m.is_private
    AND m.created_at < now() - interval '10 minutes'
    AND NOT EXISTS (SELECT 1 FROM public.match_players s WHERE s.match_id = m.id AND s.left_at IS NULL AND s.last_seen > now() - interval '10 minutes');
  GET DIAGNOSTICS g = ROW_COUNT;
  UPDATE public.matches SET status = 'abandoned', updated_at = now() WHERE status = 'playing' AND is_private AND updated_at < now() - interval '14 days';
  GET DIAGNOSTICS p = ROW_COUNT;
  DELETE FROM public.quick_search_locks WHERE locked_at < now() - interval '1 minute';
  UPDATE public.match_invites SET status = 'expired' WHERE status = 'pending' AND created_at < now() - interval '6 hours';
  DELETE FROM public.rate_limit_hits WHERE window_start < now() - interval '2 days';
  -- Log retention: diagnostics 30 days (Yatzy's rule), all other admin events 90 days.
  DELETE FROM public.app_events WHERE created_at < now() - interval '30 days'
    AND kind IN ('error', 'ad', 'server_timing', 'admin_pin_fail');
  DELETE FROM public.app_events WHERE created_at < now() - interval '90 days';
  GET DIAGNOSTICS e = ROW_COUNT;
  PERFORM public.maintenance_settle(true, extract(minute FROM now())::int = 17);
  RETURN jsonb_build_object('waiting', w, 'quick_stale', q, 'quick_empty', g, 'private_stale', p, 'old_events', e);
END $$;
REVOKE ALL ON FUNCTION public.cleanup_stale_matches() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_stale_matches() TO service_role;