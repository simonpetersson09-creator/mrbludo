# Server schedules (Mr. B Ludo)

Managed by Lovable Cloud's scheduler; this file is the checked-in record of what runs.

| Job | When | Does |
|---|---|---|
| `ludo-maintenance-every-minute` (id 2) | every minute, **only while switched on** | `POST /api/public/maintenance` (managed bearer auth): runs `cleanup_stale_matches`, plays idle quick-match turns, sends turn and weekly reminders, then calls `maintenance_settle` |
| `ludo-stale-match-cleanup` (id 1) | hourly at :17, always on | `cleanup_stale_matches`, which ends with `maintenance_settle` |

## When the minute job is on

The minute job is switched on and off by the database (migration `0023`), so the backend is not touched every minute when nobody plays:

- **On**: at once when a quick match starts (triggers `arm_minute_maintenance_*` on `matches`), and by the hourly job when work is waiting.
- **Off**: when a run ends with no work (`maintenance_settle` → `maintenance_work_pending`).
- **Work** = a running quick match, or (only while push is not paused) a paused-friend-match reminder that is due (30 min idle, none sent in 6 h, device allows it) or a weekly reminder target.
- `maintenance_schedule` (one row, server-only) holds the job id (`2`) and the last state written; if the minute job is ever recreated, update `job_id` there. The hourly run at :17 rewrites the switch even if the record says it is already right.
- Timing: the computer's takeover in quick play is unchanged (the job is on for the whole match). Reminders are found by the hourly check when the job is off, so a paused-match reminder can go out up to an hour later than 30 minutes, and weekly reminders go out at :18 of the player's hour instead of :00–:05.
- With no running quick match: quick-search locks, expired invites and waiting rooms are cleaned hourly instead of every minute (all are also checked on demand by the actions that use them).

`cleanup_stale_matches` windows: waiting 6 h, quick inactive 24 h or empty 10 min, private inactive 14 days,
quick-search locks 1 min, invites expire 6 h, rate-limit counters 2 days,
admin diagnostics (`error`, `ad`, `server_timing`, `admin_pin_fail`) 30 days, other admin events 90 days.

Server health: server actions slower than 1 s or failing unexpectedly are stored as `server_timing`;
the admin panel flags ≥3 slow or ≥2 failed within 5 minutes (last 7 days).

Change schedules only with the scheduler tools, then update this file.
