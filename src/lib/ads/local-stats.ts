/** Yatzy waits for one finished match before any App Open ad; Ludo counts fully played local and online matches. */
import { loadStats } from "@/lib/ludo/storage";

/**
 * Fully played matches on this phone, each counted exactly once: local games when they end and
 * online matches via recordOnlineFinish (once per match id). Give-ups never count.
 */
export function getRankedGames(): number {
  try { return loadStats().lifetimePlayed ?? 0; } catch { return 0; }
}
