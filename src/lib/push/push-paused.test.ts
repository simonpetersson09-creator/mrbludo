import { expect, it, vi } from "vitest";
import { PUSH_PAUSED } from "./policy";

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => "ios" } }));
const plugin = vi.hoisted(() => ({ loaded: vi.fn() }));
vi.mock("@capacitor/push-notifications", () => { plugin.loaded(); return { PushNotifications: {} }; });
vi.mock("@/lib/online/online.functions", () => ({ registerPushToken: vi.fn(), setReminders: vi.fn(), unregisterPushToken: vi.fn() }));

it("while push is on hold the server sends nothing, also for the admin test, even with credentials set", async () => {
  expect(PUSH_PAUSED).toBe(true);
  const { notify } = await import("./push-server");
  const fetchFn = vi.fn();
  const db = { from: vi.fn() };
  expect(await notify(db as never, { kind: "test", userId: "u", path: "/online" }, fetchFn as never)).toBeNull();
  expect(await notify(db as never, { kind: "turn", userId: "u", path: "/online" }, fetchFn as never)).toBeNull();
  expect(fetchFn).not.toHaveBeenCalled();
  expect(db.from).not.toHaveBeenCalled();
});

it("while push is on hold the phone never loads the plugin, asks for permission or registers", async () => {
  const push = await import("@/lib/native/push");
  await push.startPush(() => {});
  await push.askPushPermission();
  await push.syncPushPrefs();
  expect(await push.pushPermission()).toBe("unsupported");
  expect(await push.enablePush()).toBe("unsupported");
  await push.forgetPushToken();
  expect(plugin.loaded).not.toHaveBeenCalled();
});
