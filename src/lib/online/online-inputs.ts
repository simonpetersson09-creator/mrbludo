import { isVariant, type Variant } from "@/lib/ludo/engine";
import type { Action } from "./match-logic";
import { isPlayScreen, PLAY_EVENTS, safePlayAction } from "./play-journey";
import { redactSensitive } from "./redact";
export const updateProfileInput = (d: { display_name: string; avatar: string; country: string }) => {
    const name = String(d.display_name ?? "").trim().slice(0, 20);
    if (name.length < 2) throw new Error("err:name_short");
    const country = String(d.country ?? "").toUpperCase();
    if (!isRealCountry(country)) throw new Error("err:invalid_country");
    return { display_name: name, avatar: String(d.avatar ?? "🎲").slice(0, 8), country };
  };
const variantInput = (v: unknown): Variant => (isVariant(v) ? v : "classic");
export const createMatchInput = (d: { isPrivate: boolean; maxPlayers: number; variant?: Variant }) => ({ isPrivate: !!d.isPrivate, maxPlayers: Math.min(4, Math.max(2, Math.round(Number(d.maxPlayers) || 4))), variant: variantInput(d.variant) });
/** Match codes are exactly six characters from makeCode's alphabet; anything else is not a code. */
export const MATCH_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
export const joinByCodeInput = (d: { code: string }) => {
  const code = String(d?.code ?? "").trim().toUpperCase();
  if (!MATCH_CODE_RE.test(code)) throw new Error("err:no_match_code");
  return { code };
};
export const quickMatchInput = (d: { maxPlayers: number; variant?: Variant }) => ({ maxPlayers: Math.min(4, Math.max(2, Math.round(Number(d.maxPlayers) || 2))), variant: variantInput(d.variant) });
export const startMatchInput = (d: { matchId: string }) => ({ matchId: String(d.matchId) });
export const leaveMatchInput = (d: { matchId: string }) => ({ matchId: String(d.matchId) });
export const actInput = (d: { matchId: string; version: number; action: Action }) => {
    const a = d.action;
    // Giving up goes only through leaveMatch, which applies the quick-play computer-takeover rule.
    if (!a || !["roll", "move"].includes(a.kind)) throw new Error("err:bad_action");
    const action: Action = a.kind === "move" ? { kind: "move", piece: Math.trunc(Number(a.piece)), ...(a.walkOut === true ? { walkOut: true } : {}) } : { kind: a.kind };
    return { matchId: String(d.matchId), version: Math.trunc(Number(d.version)), action };
  };
export const heartbeatInput = (d: { matchId: string }) => ({ matchId: String(d.matchId) });
// A profile picture is a small square JPEG made on the phone before it is sent.
// Same accepted shape and size limit as Yatzy's server-side avatar check.
const AVATAR_MAX_CHARS = 120000;
export const setAvatarInput = (d: { image: string | null }) => {
    if (d.image == null || d.image === "") return { image: null };
    const img = String(d.image);
    if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(img)) throw new Error("err:bad_image");
    if (img.length > AVATAR_MAX_CHARS) throw new Error("err:image_too_large");
    return { image: img };
  };
export const getAvatarsInput = (d: { userIds: string[] }) => {
    const ids = [...new Set((Array.isArray(d.userIds) ? d.userIds : []).map((s) => String(s)))].filter((s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s));
    if (!ids.length) throw new Error("err:missing");
    return { userIds: ids.slice(0, 60) };
  };
// Like Yatzy: a friend request goes to a player you have shared an online match with.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const sendFriendRequestInput = (d: { matchId: string; userId: string }) => {
    const matchId = String(d?.matchId ?? ""), userId = String(d?.userId ?? "");
    if (!UUID.test(matchId) || !UUID.test(userId)) throw new Error("err:missing");
    return { matchId, userId };
  };
export const respondFriendInput = (d: { id: string; accept: boolean }) => ({ id: String(d.id), accept: !!d.accept });
export const inviteFriendInput = (d: { matchId: string; userId: string }) => ({ matchId: String(d.matchId), userId: String(d.userId) });
export const respondInviteInput = (d: { id: string; accept: boolean }) => ({ id: String(d.id), accept: !!d.accept });
export const getLeaderboardInput = (d: { sort: "wins" | "played" | "captures" }) => ({ sort: (["wins", "played", "captures"] as const).includes(d.sort) ? d.sort : "wins" });
export const logEventInput = (d: { kind: string; reportId?: string; occurredAt?: string; deviceId?: string; platform?: string; detail?: Record<string, unknown> }) => {
    const kind = ["session", "heartbeat", "session_end", "local_game", "error", "ad", "app"].includes(d.kind) ? d.kind : "session";
    const platform = ["ios", "android", "web"].includes(String(d.platform)) ? String(d.platform) : "web";
    const raw = d.detail ?? {};
    const v = typeof raw["v"] === "string" ? { v: raw["v"].slice(0, 30) } : {};
    let detail: Record<string, unknown>;
    if (kind === "session" || kind === "heartbeat" || kind === "session_end") {
      // Visit reports keep only a visit id, whole foreground seconds (max 4 h) and the app version.
      const secs = Math.round(Number(raw["seconds"]));
      if (kind === "session_end" && !(secs >= 5 && secs <= 4 * 3600)) throw new Error("err:missing");
      const sid = typeof raw["sid"] === "string" && /^[A-Za-z0-9-]{1,40}$/.test(raw["sid"]) ? { sid: raw["sid"] } : {};
      const ch = raw["ch"] === "test" || raw["ch"] === "store" ? { ch: raw["ch"] } : {};
      detail = { ...sid, ...ch, ...(Number.isFinite(secs) && secs >= 0 ? { seconds: Math.min(secs, 4 * 3600) } : {}), ...v };
    } else if (kind === "local_game") {
      const int = (x: unknown, max: number) => (Number.isInteger(x) && (x as number) >= 0 && (x as number) <= max ? (x as number) : 0);
      const phase = ["start", "finish", "forfeit", "resume", "roll"].includes(String(raw["phase"])) ? String(raw["phase"]) : "start";
      const gid = typeof raw["gid"] === "string" && /^[A-Za-z0-9-]{1,64}$/.test(raw["gid"]) ? { gid: raw["gid"] } : {};
      detail = { phase, ...gid, variant: raw["variant"] === "fia" ? "fia" : "classic", humans: int(raw["humans"], 4), bots: int(raw["bots"], 4), ...(phase === "roll" ? { seat: int(raw["seat"], 3), bot: raw["bot"] === true, value: int(raw["value"], 6) } : {}), ...v };
    } else if (kind === "app") {
      if (!(PLAY_EVENTS as readonly unknown[]).includes(raw["name"])) throw new Error("err:missing");
      detail = { name: raw["name"], ...v };
      for (const key of ["screen", "from"]) if (isPlayScreen(raw[key])) detail[key] = raw[key];
      for (const key of ["action", "first_action", "last_action"]) { const action = safePlayAction(typeof raw[key] === "string" ? raw[key] : undefined); if (action) detail[key] = action; }
      for (const key of ["elapsed_ms", "action_number", "action_count", "players"]) { const n = raw[key]; if (typeof n === "number" && Number.isFinite(n)) detail[key] = Math.max(0, Math.min(14_400_000, Math.round(n))); }
      if (typeof raw["open_id"] === "string" && UUID.test(raw["open_id"])) detail["open_id"] = raw["open_id"];
      if (raw["variant"] === "fia" || raw["variant"] === "classic") detail["variant"] = raw["variant"];
      if (raw["reason"] === "background" || raw["reason"] === "pagehide") detail["reason"] = raw["reason"];
    } else {
      // Bound by fields instead of truncating JSON (which could make it invalid).
      detail = {};
      for (const [key, value] of Object.entries(raw).slice(0, 12)) {
        if (/token|secret|password|authorization|cookie|pin|consent|tracking|mrb_report_id/i.test(key)) continue;
        if (typeof value === "string") detail[key.slice(0, 40)] = redactSensitive(value).slice(0, key === "stack" ? 600 : 300);
        else if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) detail[key.slice(0, 40)] = value;
      }
    }
    const reportId = typeof d.reportId === "string" && UUID.test(d.reportId) ? d.reportId : undefined;
    const at = Date.parse(d.occurredAt ?? "");
    const now = Date.now();
    const occurredAt = Number.isFinite(at) && at <= now && at >= now - 7 * 86_400_000 ? new Date(at).toISOString() : undefined;
    return { kind, platform, deviceId: String(d.deviceId ?? "").slice(0, 64) || null, detail, ...(reportId ? { reportId } : {}), ...(occurredAt ? { occurredAt } : {}) };
  };
export const deleteDataInput = (_d?: unknown) => ({ confirm: true as const });

/** Only real ISO 3166 region codes (not "XX" or "ZZ") may be stored as a player's country. */
export function isRealCountry(code: string): boolean {
  if (!/^[A-Z]{2}$/.test(code)) return false;
  try {
    const name = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" }).of(code);
    return !!name && name !== code && name !== "Unknown Region";
  } catch { return false; }
}
export const adminPinInput = (d: { pin: string }) => {
  const pin = String(d?.pin ?? "").trim();
  if (!/^\d{4,12}$/.test(pin)) throw new Error("err:forbidden");
  return { pin };
};

import { pushTokenInput } from "@/lib/push/policy";
import { isLanguageCode } from "@/lib/i18n";
export const registerPushInput = (d: { token: string; locale?: string; platform?: "ios" | "android" }) => pushTokenInput(d, isLanguageCode);
export const unregisterPushInput = (d: { token: string; platform?: "ios" | "android" }) => {
  const { token, platform } = pushTokenInput(d, isLanguageCode);
  return { token, platform };
};

export const setRemindersInput = (d: { turns: boolean; nudges: boolean; weekly: boolean }) => ({ turns: d?.turns !== false, nudges: d?.nudges !== false, weekly: d?.weekly !== false });
