import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMove, applyRoll, createGame, goalOf, type Variant } from '@/lib/ludo/engine';
const ads = vi.hoisted(() => ({ preloadInterstitial: vi.fn(async () => true) }));
vi.mock('./admob', () => ads);
import { isWinningRoll, prepareWinningRollAd } from './winning-roll';

function game(variant: Variant = 'classic', bot = false) {
  const state = createGame([
    { id: 'a', name: 'A', color: 0, isBot: bot },
    { id: 'b', name: 'B', color: 2, isBot: false },
  ], variant);
  const goal = goalOf(variant);
  state.pieces[0] = [goal, goal, goal, goal - 4];
  return state;
}

describe('prepare the post-match ad on the final winning roll', () => {
  beforeEach(() => ads.preloadInterstitial.mockClear());
  it.each(['classic', 'fia'] as const)('%s: starts loading before the last piece moves, without changing state', variant => {
    const rolled = applyRoll(game(variant), 4);
    const before = structuredClone(rolled);
    prepareWinningRollAd(rolled);
    expect(ads.preloadInterstitial).toHaveBeenCalledOnce();
    expect(rolled).toEqual(before);
    expect(rolled.phase).toBe('move');
    expect(applyMove(rolled, 3).phase).toBe('finished');
  });
  it('also prepares when the computer has the winning roll', () => {
    prepareWinningRollAd(applyRoll(game('classic', true), 4));
    expect(ads.preloadInterstitial).toHaveBeenCalledOnce();
  });
  it('does not load for a roll that cannot finish or for an earlier piece', () => {
    prepareWinningRollAd(applyRoll(game(), 3));
    const earlier = game(); earlier.pieces[0][0] = 20;
    prepareWinningRollAd(applyRoll(earlier, 4));
    expect(ads.preloadInterstitial).not.toHaveBeenCalled();
  });
  it('still prepares a remaining player\'s winning roll after another player gives up', () => {
    const state = game(); state.players[1].forfeited = true;
    expect(isWinningRoll(applyRoll(state, 4))).toBe(true);
    prepareWinningRollAd(applyRoll(state, 4));
    expect(ads.preloadInterstitial).toHaveBeenCalledOnce();
  });
  it('does not load on a discarded third six or a Fia bounce short of goal', () => {
    const state = game(); state.pieces[0][3] = goalOf() - 6; state.sixesInRow = 2;
    prepareWinningRollAd(applyRoll(state, 6));
    prepareWinningRollAd(applyRoll(game('fia'), 5));
    expect(ads.preloadInterstitial).not.toHaveBeenCalled();
  });
  it('does not load before the roll or after the match', () => {
    const state = game(); prepareWinningRollAd(state);
    prepareWinningRollAd(applyMove(applyRoll(state, 4), 3));
    expect(ads.preloadInterstitial).not.toHaveBeenCalled();
  });
});