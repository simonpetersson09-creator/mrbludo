import { useEffect, useRef } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Capacitor } from "@capacitor/core";
import { createPlayJourney, playScreenForPath, safePlayAction } from "@/lib/online/play-journey";
import { reportAppEvent } from "@/lib/online/report";
import { PAUSE_EVENT, RESUME_EVENT } from "@/lib/native/runtime";

/** Only installed apps; explicit action tags, never button text or input values. */
export function PlayJourneyHost() {
  const pathname = useRouterState({ select: s => s.location.pathname });
  const journey = useRef<ReturnType<typeof createPlayJourney> | null>(null);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    journey.current ??= createPlayJourney(reportAppEvent);
    journey.current.screen(playScreenForPath(pathname));
  }, [pathname]);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const click = (event: MouseEvent) => {
      const screen = playScreenForPath(window.location.pathname);
      if (!screen) return; // Admin/credentials excluded.
      const target = event.target instanceof Element ? event.target.closest("[data-play-action],button,a,[role=button]") : null;
      if (!target || target.matches(":disabled")) return;
      journey.current?.action(safePlayAction(target.getAttribute("data-play-action") ?? undefined) ?? (screen === "local_game" || screen === "online_game" ? "game_control" : "other_control"));
    };
    const hide = () => journey.current?.hide("background");
    const resume = () => { if (document.visibilityState === "visible") journey.current?.resume(); };
    const visibility = () => document.visibilityState === "hidden" ? hide() : resume();
    document.addEventListener("click", click, true);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener(PAUSE_EVENT, hide);
    window.addEventListener(RESUME_EVENT, resume);
    window.addEventListener("pagehide", hide);
    return () => {
      document.removeEventListener("click", click, true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener(PAUSE_EVENT, hide);
      window.removeEventListener(RESUME_EVENT, resume);
      window.removeEventListener("pagehide", hide);
    };
  }, []);
  return null;
}