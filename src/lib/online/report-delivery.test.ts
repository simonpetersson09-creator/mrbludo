import { beforeEach, afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ log: vi.fn(), init: vi.fn(async () => "durable-device") }));
vi.mock("./online.functions", () => ({ logEvent: mocks.log }));
vi.mock("./telemetry", () => ({ initDeviceId: mocks.init, platform: () => "android" }));
vi.mock("./build-channel", () => ({ buildChannel: async () => "store" }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));
const key = "mrb-ludo:v1:report-queue";
beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); localStorage.clear(); mocks.log.mockReset(); mocks.log.mockResolvedValue({ ok: true }); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

it("writes before sending and preserves reports queued during an outstanding delivery", async () => {
  let release!: (value: { ok: true }) => void;
  mocks.log.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const { reportLocalGame, flushQueuedReports } = await import("./report");
  const game = { players: [{ isBot: false }, { isBot: true }], current: 1 };
  reportLocalGame("start", game, "g1");
  expect(JSON.parse(localStorage.getItem(key)!)).toHaveLength(1);
  await vi.waitFor(() => expect(mocks.log).toHaveBeenCalledTimes(1));
  reportLocalGame("roll", game, "g1", 6);
  expect(JSON.parse(localStorage.getItem(key)!)).toHaveLength(2);
  release({ ok: true });
  await vi.waitFor(() => expect(mocks.log).toHaveBeenCalledTimes(2));
  await flushQueuedReports();
  await vi.waitFor(() => expect(localStorage.getItem(key)).toBeNull());
  expect(mocks.log.mock.calls[1]?.[0].data).toMatchObject({ deviceId: "durable-device", detail: { phase: "roll", bot: true, seat: 1, value: 6, gid: "g1" } });
});

it("retains failed reports and retries with the same ID and original date", async () => {
  mocks.log.mockRejectedValueOnce(new Error("offline"));
  const { reportLocalGame, flushQueuedReports } = await import("./report");
  reportLocalGame("finish", { players: [{ isBot: false }, { isBot: true }] }, "g2");
  await vi.waitFor(() => expect(mocks.log).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(1));
  await flushQueuedReports();
  expect(mocks.log).toHaveBeenCalledTimes(2);
  expect(mocks.log.mock.calls[0]?.[0].data.reportId).toBe(mocks.log.mock.calls[1]?.[0].data.reportId);
  expect(mocks.log.mock.calls[0]?.[0].data.occurredAt).toBe(mocks.log.mock.calls[1]?.[0].data.occurredAt);
  expect(localStorage.getItem(key)).toBeNull();
});