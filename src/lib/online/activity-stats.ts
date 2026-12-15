/**
 * Pure admin activity maths (no DB/DOM): Stockholm calendar days, app devices, visits and
 * local games. Visits are linked by a per-visit id, so a visit whose end report is lost still counts.
 */
const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit" });

/** Calendar date (YYYY-MM-DD) in Stockholm, like Yatzy's admin. */
export const stockholmDate = (t: number | string) => fmt.format(new Date(t));

/** The last 30 Stockholm dates, oldest first, never before the period start. */
export function stockholmDays(now: number, periodStart: number): string[] {
  const [y, m, d] = stockholmDate(now).split("-").map(Number);
  const first = stockholmDate(periodStart);
  return Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(y, m - 1, d - (29 - i))).toISOString().slice(0, 10))
    .filter((date) => date >= first);
}

export type ActivityEvent = { kind: string; device_id: string | null; platform: string | null; detail: unknown; created_at: string };
const APP = (p: string | null) => p === "ios" || p === "android";
const VISIT_KINDS = new Set(["session", "heartbeat", "session_end"]);
const det = (e: ActivityEvent) => (e.detail && typeof e.detail === "object" ? e.detail : {}) as { sid?: unknown; seconds?: unknown; phase?: unknown; gid?: unknown };

export type DayActivity = { appDevices: number; iosDevices: number; androidDevices: number; appSessions: number; avgMinutes: number | null; localStarted: number; localFinished: number };

export function activityByDay(events: ActivityEvent[], days: string[]): Map<string, DayActivity> {
  const out = new Map<string, DayActivity>(days.map((d) => [d, { appDevices: 0, iosDevices: 0, androidDevices: 0, appSessions: 0, avgMinutes: null, localStarted: 0, localFinished: 0 }]));
  const devices = new Map<string, Set<string>>();
  // visit key -> first day and longest reported foreground time
  const visits = new Map<string, { day: string; at: string; seconds: number }>();
  const games = new Set<string>();
  events.forEach((e, i) => {
    if (!APP(e.platform)) return;
    const day = stockholmDate(e.created_at);
    const row = out.get(day);
    if (!row) return;
    if (e.device_id && e.device_id !== "unknown") {
      (devices.get(day) ?? devices.set(day, new Set()).get(day)!).add(e.device_id);
      const pk = `${e.platform}:${day}`;
      (devices.get(pk) ?? devices.set(pk, new Set()).get(pk)!).add(e.device_id);
    }
    const x = det(e);
    if (e.kind === "local_game") {
      if (typeof x.gid === "string") {
        const key = `${e.device_id}:${x.gid}:${x.phase}`;
        if (games.has(key)) return;
        games.add(key);
      }
      if (x.phase === "start") row.localStarted++;
      else if (x.phase === "finish") row.localFinished++;
      return;
    }
    if (!VISIT_KINDS.has(e.kind)) return;
    const sid = typeof x.sid === "string" && x.sid ? `${e.device_id}:${x.sid}` : e.kind === "session_end" ? `legacy:${i}` : null;
    if (!sid) return;
    const seconds = Number(x.seconds) || 0;
    const v = visits.get(sid);
    if (!v) visits.set(sid, { day, at: e.created_at, seconds });
    else {
      v.seconds = Math.max(v.seconds, seconds);
      if (e.created_at < v.at) { v.at = e.created_at; v.day = day; }
    }
  });
  for (const [key, set] of devices) {
    const [plat, day] = key.includes(":") ? key.split(":") : [null, key];
    const row = out.get(day!);
    if (!row) continue;
    if (plat === "ios") row.iosDevices = set.size;
    else if (plat === "android") row.androidDevices = set.size;
    else row.appDevices = set.size;
  }
  const perDay = new Map<string, number[]>();
  for (const v of visits.values()) (perDay.get(v.day) ?? perDay.set(v.day, []).get(v.day)!).push(v.seconds);
  for (const [day, secs] of perDay) {
    const row = out.get(day);
    if (!row) continue;
    row.appSessions = secs.length;
    const timed = secs.filter((s) => s > 0);
    row.avgMinutes = timed.length ? Math.round((timed.reduce((a, b) => a + b, 0) / timed.length / 60) * 10) / 10 : null;
  }
  return out;
}

export type ExtraEvent = ActivityEvent & { user_id: string | null };
export type DayExtras = { played: number; returning: number; newPlayers: number; avgAppAge: number | null; issues: number; postShown: number; postOpportunities: number; onlineFinished: number };

const prevDay = (d: string) => new Date(Date.parse(d + "T12:00:00Z") - 86_400_000).toISOString().slice(0, 10);

/**
 * Per-day "who played" maths. A player is a device (or the account when no device id is known);
 * local games come from local_game reports, online games from the player's own match seats.
 * Rows before `since` (earlier in the 30-day window) are play history only: they decide who is
 * new, but are never counted in a day's figures.
 */
export function extrasByDay(
  events: ExtraEvent[],
  seats: { user_id: string; joined_at: string }[],
  profileCreated: Map<string, string>,
  days: string[],
  since = "",
): Map<string, DayExtras> {
  const allApp = events.filter((e) => APP(e.platform));
  const app = allApp.filter((e) => e.created_at >= since);
  const deviceOf = new Map<string, string>();
  for (const e of allApp) if (e.user_id && e.device_id && e.device_id !== "unknown") deviceOf.set(e.user_id, e.device_id);
  const keyOf = (user: string | null, device: string | null) => (device && device !== "unknown" ? device : user ? deviceOf.get(user) ?? `u:${user}` : null);
  const appUsers = new Set(allApp.map((e) => e.user_id).filter(Boolean) as string[]);
  const played = new Map<string, Set<string>>();
  const history = new Map<string, Set<string>>();
  const add = (at: string, k: string | null) => {
    if (!k) return;
    const day = stockholmDate(at);
    (history.get(day) ?? history.set(day, new Set()).get(day)!).add(k);
    if (at >= since) (played.get(day) ?? played.set(day, new Set()).get(day)!).add(k);
  };
  for (const e of allApp) if (e.kind === "local_game") add(e.created_at, keyOf(e.user_id, e.device_id));
  for (const s of seats) if (appUsers.has(s.user_id)) add(s.joined_at, keyOf(s.user_id, null));
  const firstPlay = new Map<string, string>();
  for (const [day, set] of [...history].sort(([a], [b]) => a.localeCompare(b))) for (const k of set) if (!firstPlay.has(k)) firstPlay.set(k, day);
  // A phone's age starts at its oldest player identity, so one phone with several identities counts once.
  const firstCreated = new Map<string, number>();
  for (const e of allApp) {
    const k = keyOf(e.user_id, e.device_id);
    const c = e.user_id ? profileCreated.get(e.user_id) : undefined;
    if (k && c) firstCreated.set(k, Math.min(firstCreated.get(k) ?? Infinity, Date.parse(c)));
  }
  // Two newest app versions for problem counts.
  const versions = [...new Set(app.map((e) => (det(e) as { v?: unknown }).v).filter((v): v is string => typeof v === "string" && v !== "web"))]
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).slice(0, 2);
  const out = new Map<string, DayExtras>();
  for (const day of days) {
    const today = played.get(day) ?? new Set<string>();
    const yesterday = played.get(prevDay(day)) ?? new Set<string>();
    const dayEv = app.filter((e) => stockholmDate(e.created_at) === day);
    const ages = [...new Set(dayEv.map((e) => keyOf(e.user_id, e.device_id)).filter(Boolean) as string[])]
      .map((k) => firstCreated.get(k)).filter((c): c is number => c !== undefined)
      .map((c) => Math.max(0, (Date.parse(day + "T12:00:00Z") - c) / 86_400_000));
    const post = dayEv.filter((e) => e.kind === "ad" && (det(e) as { name?: unknown }).name === "post_match_exit") as ExtraEvent[];
    const pd = (e: ExtraEvent) => det(e) as { result?: unknown; completed?: unknown; matchKey?: unknown };
    out.set(day, {
      played: today.size,
      returning: [...today].filter((k) => yesterday.has(k)).length,
      newPlayers: [...today].filter((k) => firstPlay.get(k) === day).length,
      avgAppAge: ages.length ? Math.round((ages.reduce((a, b) => a + b, 0) / ages.length) * 10) / 10 : null,
      issues: dayEv.filter((e) => e.kind === "error" && !isPushError(det(e)) && versions.includes(String((det(e) as { v?: unknown }).v))).length,
      postShown: post.filter((e) => pd(e).result === "shown").length,
      postOpportunities: new Set(post.filter((e) => pd(e).result === "clicked" && pd(e).completed === true).map((e) => String(pd(e).matchKey))).size,
      onlineFinished: 0,
    });
  }
  return out;
}

/** Push is on hold: its plugin errors are not counted as admin problem events. */
export function isPushError(detail: unknown): boolean {
  const d = (detail ?? {}) as { message?: unknown; stack?: unknown };
  return /pushnotification/i.test(`${String(d.message ?? "")} ${String(d.stack ?? "")}`);
}
