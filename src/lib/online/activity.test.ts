import { beforeEach, afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ log: vi.fn(async (_data: unknown) => ({ ok: true })) }));
vi.mock("./online.functions", () => ({ logEvent: mocks.log }));
vi.mock("./telemetry", () => ({ deviceId: () => "device", platform: () => "ios" }));
vi.mock("./report", () => ({ appVersion: async () => "2.0 (8)" }));
vi.mock("./build-channel", () => ({ buildChannel: async () => "test" }));
vi.mock("@/lib/native/runtime", () => ({ PAUSE_EVENT: "mrb-ludo:pause", RESUME_EVENT: "mrb-ludo:resume" }));
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); mocks.log.mockClear(); Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" }); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

it("excludes native background time even if the webview still says visible", async () => {
  const { startActivityTracking } = await import("./activity");
  const tracker = startActivityTracking();
  tracker.ready(); tracker.ready();
  await vi.advanceTimersByTimeAsync(60_000);
  window.dispatchEvent(new Event("mrb-ludo:pause"));
  await vi.advanceTimersByTimeAsync(600_000);
  tracker.ready();
  expect(mocks.log.mock.calls.filter(c => (c[0] as { data: { kind: string } }).data.kind === "session")).toHaveLength(1);
  window.dispatchEvent(new Event("mrb-ludo:resume"));
  await vi.advanceTimersByTimeAsync(60_000);
  tracker.stop();
  await vi.advanceTimersByTimeAsync(0);
  const ends = mocks.log.mock.calls.map(c => (c[0] as { data: { kind: string; detail: { seconds: number; ch: string } } }).data).filter(d => d.kind === "session_end");
  expect(ends.map(d => d.detail.seconds)).toEqual([60, 120]);
  expect(ends[0]?.detail.ch).toBe("test");
});