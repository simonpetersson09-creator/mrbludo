# Telemetry
- Mobile reports use a bounded write-ahead queue and the unique `(user_id, detail.mrb_report_id)` index; acknowledge only saved reports and retain occurrence dates to avoid lost or double-counted telemetry.
- Play journey fields/actions are allowlisted and omit admin, input values and consent; local roll diagnostics read gameplay without changing rules, and native pause/resume controls foreground duration.
# Scheduled maintenance
- The minute maintenance job is on only while work exists: the database arms it when a quick match starts and `maintenance_settle` disarms it at the end of an idle run, because a job that polls every minute keeps the backend awake around the clock. New minute-level server work must be added to `maintenance_work_pending`, or it will not run while the job is off; `docs/server-schedules.md` lists the jobs.
