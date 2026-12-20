import { goalOf, legalMoves, targetOf, variantOf, type GameState } from '@/lib/ludo/engine';
import { preloadInterstitial } from './admob';

/** Presentation only: the actual roll permits the last remaining piece to reach goal. */
export function isWinningRoll(state: GameState): boolean {
  if (state.phase !== 'move' || state.dice == null || state.players.some(p => p.forfeited)) return false;
  const variant = variantOf(state);
  const goal = goalOf(variant);
  const pieces = state.pieces[state.current];
  return pieces.filter(p => p === goal).length === 3 && legalMoves(state).some(
    piece => targetOf(pieces[piece], state.dice!, variant) === goal,
  );
}

/** Never shows an ad, waits for loading, or changes the authoritative game state. */
export function prepareWinningRollAd(state: GameState): void {
  if (isWinningRoll(state)) void preloadInterstitial().catch(() => {});
}