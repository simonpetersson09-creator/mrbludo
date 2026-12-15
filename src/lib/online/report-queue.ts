/** Pure helpers for the offline report queue (no DOM/network) so they can be tested. */
import { randomId } from "@/lib/random-id";
export type QueuedReport = { id?: string; kind: "error" | "ad" | "local_game" | "app"; detail: Record<string, unknown>; at: number };

export const REPORT_QUEUE_MAX = 200;
/** Older reports are dropped: they no longer help and must not pile up forever. */
export const REPORT_QUEUE_MAX_AGE_MS = 7 * 24 * 3600_000;

export function parseQueue(raw: string | null, now: number): QueuedReport[] {
  try {
    const list = JSON.parse(raw ?? "[]") as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter((r): r is QueuedReport =>
      !!r && (r.kind === "error" || r.kind === "ad" || r.kind === "local_game" || r.kind === "app") && Number.isFinite(r.at) && r.at <= now && !!r.detail && typeof r.detail === "object" && !Array.isArray(r.detail) && now - r.at < REPORT_QUEUE_MAX_AGE_MS,
    ).slice(-REPORT_QUEUE_MAX).map(r => ({ ...r, id: r.id && /^[0-9a-f-]{36}$/i.test(r.id) ? r.id : randomId() }));
  } catch { return []; }
}

export function enqueue(queue: QueuedReport[], item: QueuedReport): QueuedReport[] {
  return [...queue, item].slice(-REPORT_QUEUE_MAX);
}
