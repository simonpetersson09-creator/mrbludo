/**
 * Sends app errors and ad events to the admin logs (app_events). Fire-and-forget,
 * capped per session, only short allowlisted fields: no URLs with queries, identities or consent choices.
 * Every report carries the app version; reports that cannot be delivered (offline, server down)
 * are kept on the device (max 200, 7 days) and sent on the next start or when the network returns.
 */
import { enqueue, parseQueue, type QueuedReport } from "./report-queue";
import { randomId } from "@/lib/random-id";
import { redactSensitive } from "./redact";
import { buildChannel } from "./build-channel";

const MAX_PER_SESSION = { error: 10, ad: 60, local_game: 2000, app: 200 } as const;
const QUEUE_KEY = "mrb-ludo:v1:report-queue";
const sent = { error: 0, ad: 0, local_game: 0, app: 0 };
const seenErrors = new Set<string>();

function clean(data: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(data).slice(0, 12)) {
    if (typeof v === "number" || typeof v === "boolean") out[k.slice(0, 40)] = v;
    else if (typeof v === "string") out[k.slice(0, 40)] = v.slice(0, 120);
  }
  return out;
}

let versionPromise: Promise<string> | null = null;
export function appVersion(): Promise<string> {
  versionPromise ??= (async () => {
    try {
      const { Capacitor } = await import("@capacitor/core");
      if (!Capacitor.isNativePlatform()) return "web";
      const { App } = await import("@capacitor/app");
      const i = await App.getInfo();
      return `${i.version} (${i.build})`.slice(0, 30);
    } catch { return "unknown"; }
  })();
  return versionPromise;
}

const readQueue = (): QueuedReport[] => { try { return parseQueue(localStorage.getItem(QUEUE_KEY), Date.now()); } catch { return []; } };
const writeQueue = (q: QueuedReport[]) => { try { if (q.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); else localStorage.removeItem(QUEUE_KEY); } catch { /* full */ } };

async function deliver(item: QueuedReport): Promise<void> {
  const [{ logEvent }, { initDeviceId, platform }, v, ch] = await Promise.all([import("./online.functions"), import("./telemetry"), appVersion(), buildChannel()]);
  const deviceId = await initDeviceId();
  const late = Date.now() - item.at > 60_000;
  await logEvent({ data: { kind: item.kind, ...(item.id ? { reportId: item.id } : {}), occurredAt: new Date(item.at).toISOString(), deviceId, platform: platform(), detail: { ...item.detail, v, ...(ch ? { ch } : {}), ...(late ? { queued: new Date(item.at).toISOString() } : {}) } } });
}

let flushing = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
/** Sends reports saved while offline. Safe to call often. */
export async function flushQueuedReports(): Promise<void> {
  if (typeof window === "undefined" || flushing) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  flushing = true;
  try {
    // Persist legacy IDs before awaiting; remove only the acknowledged item, never a stale snapshot.
    writeQueue(readQueue());
    while (true) {
      const item = readQueue()[0];
      if (!item) break;
      try { await deliver(item); } catch { break; }
      writeQueue(readQueue().filter(r => r.id !== item.id));
    }
  } finally {
    flushing = false;
    if (readQueue().length && !retryTimer) retryTimer = setTimeout(() => { retryTimer = undefined; void flushQueuedReports(); }, 60_000);
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => { void flushQueuedReports(); });
  window.setTimeout(() => { void flushQueuedReports(); }, 5000);
}

async function send(kind: QueuedReport["kind"], detail: Record<string, unknown>) {
  if (typeof window === "undefined" || sent[kind] >= MAX_PER_SESSION[kind]) return;
  sent[kind]++;
  const item: QueuedReport = { id: randomId(), kind, detail, at: Date.now() };
  // Write before sending: closing the app during delivery cannot lose the tail report.
  writeQueue(enqueue(readQueue(), item));
  void flushQueuedReports();
}

export function reportAppError(error: unknown, source: string): void {
  const message = redactSensitive(error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 300);
  if (seenErrors.has(message)) return;
  seenErrors.add(message);
  const stack = error instanceof Error && error.stack ? redactSensitive(error.stack.split("\n").slice(0, 4).join(" | ")).slice(0, 600) : undefined;
  void send("error", { source, message, ...(stack ? { stack } : {}), route: typeof location !== "undefined" ? location.pathname : "" });
}

export function reportAdEvent(name: string, data: Record<string, unknown> = {}): void {
  // Consent and tracking-permission answers stay on the device.
  if (/consent|att_|privacy/i.test(name)) return;
  void send("ad", { name: name.slice(0, 60), ...clean(data) });
}

/** A local game started or finished on this phone (admin counts all play, not only online). */
export function reportLocalGame(phase: "start" | "finish" | "forfeit" | "resume" | "roll", state: { variant?: string; players: { isBot: boolean }[]; current?: number }, gid?: string | null, value?: number): void {
  const bots = state.players.filter((p) => p.isBot).length;
  void send("local_game", { phase, variant: state.variant === "fia" ? "fia" : "classic", humans: state.players.length - bots, bots, ...(gid ? { gid } : {}), ...(phase === "roll" ? { seat: state.current, bot: !!state.players[state.current ?? 0]?.isBot, value } : {}) });
}

/** Coarse, allowlisted play journey only; never labels, input values or credentials. */
export function reportAppEvent(name: string, detail: Record<string, unknown> = {}): void {
  void send("app", { name, ...detail });
}
