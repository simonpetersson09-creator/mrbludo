import { expect, it, vi } from "vitest";
import { createPlayJourney, playScreenForPath, safePlayAction } from "./play-journey";
import { logEventInput } from "./online-inputs";

it("records first action once, background once and starts a new foreground journey", () => {
  let time = 0;
  const emit = vi.fn();
  const journey = createPlayJourney(emit, () => time);
  journey.screen("home"); time = 1000;
  journey.action("quick_match"); journey.action("opponents_2");
  journey.hide("background"); journey.hide("pagehide"); journey.action("settings");
  expect(emit.mock.calls.filter(c => c[0] === "play_first_action")).toHaveLength(1);
  expect(emit.mock.calls.filter(c => c[0] === "play_backgrounded")).toHaveLength(1);
  expect(emit.mock.calls.filter(c => c[0] === "play_action")).toHaveLength(2);
  expect(emit.mock.calls.find(c => c[0] === "play_first_action")?.[1]).toMatchObject({ action: "quick_match", elapsed_ms: 1000 });
  journey.resume(); journey.action("stats");
  expect(emit.mock.calls.filter(c => c[0] === "play_first_action")).toHaveLength(2);
});

it("never measures admin, credentials or arbitrary paths and values", () => {
  expect(playScreenForPath("/admin")).toBeUndefined();
  expect(playScreenForPath("/admin-login")).toBeUndefined();
  expect(playScreenForPath("/join")).toBeUndefined();
  expect(playScreenForPath("/online/abc-123")).toBe("online_game");
  expect(safePlayAction("123456")).toBeUndefined();
  const journey = createPlayJourney(vi.fn());
  const emit = vi.fn();
  const privateJourney = createPlayJourney(emit);
  privateJourney.screen(undefined); privateJourney.action("other_control");
  expect(emit).not.toHaveBeenCalled();
  journey.screen("home");
  const parsed = logEventInput({ kind: "app", detail: { name: "play_action", action: "quick_match", screen: "home", pin: "1234", label: "Simon", route: "/admin?hub_token=secret" } });
  expect(parsed.detail).toEqual({ name: "play_action", action: "quick_match", screen: "home" });
  expect(() => logEventInput({ kind: "app", detail: { name: "unknown" } })).toThrow("err:missing");
});