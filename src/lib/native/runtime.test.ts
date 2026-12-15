import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listen: vi.fn(async (_event: string, _handler: unknown) => ({ remove: vi.fn() })), state: vi.fn(async () => ({ isActive: false })) }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock("@capacitor/app", () => ({ App: { addListener: mocks.listen, getState: mocks.state } }));
vi.mock("@capacitor/network", () => ({ Network: { addListener: mocks.listen } }));
vi.mock("@capacitor/status-bar", () => ({ StatusBar: { setStyle: vi.fn(async () => {}) }, Style: { Dark: "DARK" } }));
vi.mock("@/lib/auth/client", () => ({ supabase: { auth: { startAutoRefresh: vi.fn(), stopAutoRefresh: vi.fn() } } }));
afterEach(() => vi.clearAllMocks());
it("leaves Android back exclusively to the confirmation-aware component", async () => {
  const { startNativeRuntime } = await import("./runtime");
  const cleanup = await startNativeRuntime(() => {});
  expect(mocks.listen.mock.calls.map(call => call[0])).toEqual(["appStateChange", "networkStatusChange"]);
  cleanup();
});
it("network recovery in the background does not emit an app resume", async () => {
  const { startNativeRuntime, RESUME_EVENT } = await import("./runtime");
  const resume = vi.fn();
  window.addEventListener(RESUME_EVENT, resume);
  const cleanup = await startNativeRuntime(() => {});
  const handler = mocks.listen.mock.calls.find(c => c[0] === "networkStatusChange")?.[1] as (d: { connected: boolean }) => Promise<void>;
  await handler({ connected: true });
  expect(resume).not.toHaveBeenCalled();
  window.removeEventListener(RESUME_EVENT, resume);
  cleanup();
});