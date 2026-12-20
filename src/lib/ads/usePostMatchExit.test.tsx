import { StrictMode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const ads = vi.hoisted(() => ({ preload: vi.fn(async () => true), show: vi.fn(async () => 'shown') }));
const analytics = vi.hoisted(() => ({ trackEvent: vi.fn() }));
vi.mock('@/lib/ads/analytics', () => analytics);
vi.mock('./admob', () => ({ preloadInterstitial: ads.preload, showPostMatchInterstitial: ads.show }));
import { usePostMatchExit } from './usePostMatchExit';

const flush = async () => { await act(async () => { await Promise.resolve(); }); };

describe('ad before the match result', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    analytics.trackEvent.mockClear();
    ads.preload.mockReset(); ads.preload.mockResolvedValue(true);
    ads.show.mockReset(); ads.show.mockResolvedValue('shown');
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it.each(['local', 'online'])('%s: automatically shows before revealing the result, not again on either exit', async mode => {
    let close: (value: string) => void = () => {};
    ads.show.mockReturnValue(new Promise(resolve => { close = resolve; }));
    const home = vi.fn(); const replay = vi.fn();
    const { result, unmount } = renderHook(() => usePostMatchExit(`${mode}:auto`, true, home));
    expect(result.current.resultReady).toBe(false);
    await flush();
    expect(ads.show).toHaveBeenCalledWith({ matchKey: `${mode}:auto`, action: 'result' });
    expect(result.current.resultReady).toBe(false);
    expect(home).not.toHaveBeenCalled();
    await act(async () => { close('shown'); });
    expect(result.current.resultReady).toBe(true);
    await act(async () => { await result.current.leave(replay); });
    expect(replay).toHaveBeenCalledOnce();
    unmount();
    const revisit = renderHook(() => usePostMatchExit(`${mode}:auto`, true, home));
    await flush();
    expect(revisit.result.current.resultReady).toBe(true);
    await act(async () => { await revisit.result.current.leave(); });
    expect(home).toHaveBeenCalledOnce();
    expect(ads.show).toHaveBeenCalledOnce();
    expect(ads.preload).toHaveBeenCalledOnce();
  });

  it('waits for loading up to exactly two seconds and never shows a late ad', async () => {
    let loaded: (value: boolean) => void = () => {};
    ads.preload.mockReturnValue(new Promise(resolve => { loaded = resolve; }));
    const { result } = renderHook(() => usePostMatchExit('load:timeout', true, vi.fn()));
    await act(async () => { await vi.advanceTimersByTimeAsync(1999); });
    expect(result.current.resultReady).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(result.current.resultReady).toBe(true);
    expect(ads.show).not.toHaveBeenCalled();
    await act(async () => { loaded(true); });
    expect(ads.show).not.toHaveBeenCalled();
  });

  it('shows if loading finishes within the two-second window', async () => {
    let loaded: (value: boolean) => void = () => {};
    ads.preload.mockReturnValue(new Promise(resolve => { loaded = resolve; }));
    const { result } = renderHook(() => usePostMatchExit('load:within', true, vi.fn()));
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); loaded(true); });
    expect(ads.show).toHaveBeenCalledOnce();
    expect(result.current.resultReady).toBe(true);
  });

  it('an ineligible viewer never requests an ad', async () => {
    const home = vi.fn();
    const { result } = renderHook(() => usePostMatchExit('forfeit', false, home));
    expect(result.current.resultReady).toBe(true);
    await act(async () => { await result.current.leave(); });
    expect(ads.preload).not.toHaveBeenCalled();
    expect(ads.show).not.toHaveBeenCalled();
    expect(home).toHaveBeenCalledOnce();
  });

  it.each(['local', 'online-private', 'online-quick-takeover', 'online-late'])('%s: give-up gets an ad before the result and no second ad at exit', async mode => {
    let close: (value: string) => void = () => {};
    ads.show.mockReturnValue(new Promise(resolve => { close = resolve; }));
    const home = vi.fn();
    const { result, rerender } = renderHook(({ ended }) =>
      usePostMatchExit(`forfeit:${mode}`, false, home, ended, true),
    { initialProps: { ended: false } });
    await flush();
    expect(ads.preload).not.toHaveBeenCalled();
    rerender({ ended: true });
    await flush();
    expect(ads.show).toHaveBeenCalledOnce();
    expect(result.current.resultReady).toBe(false);
    await act(async () => { close('shown'); });
    expect(result.current.resultReady).toBe(true);
    await act(async () => { await result.current.leave(); });
    expect(home).toHaveBeenCalledOnce();
    expect(ads.show).toHaveBeenCalledOnce();
    expect(analytics.trackEvent).toHaveBeenCalledWith('post_match_exit', expect.objectContaining({ completed: false }));
  });

  it('give-up waits at most two seconds and never presents a late ad', async () => {
    let loaded: (value: boolean) => void = () => {};
    ads.preload.mockReturnValue(new Promise(resolve => { loaded = resolve; }));
    const { result } = renderHook(() => usePostMatchExit('forfeit:timeout', false, vi.fn(), true, true));
    await act(async () => { await vi.advanceTimersByTimeAsync(1999); });
    expect(result.current.resultReady).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(result.current.resultReady).toBe(true);
    await act(async () => { loaded(true); });
    expect(ads.show).not.toHaveBeenCalled();
  });

  it('online spectator gets no ad even when the match has ended', async () => {
    const { result } = renderHook(() => usePostMatchExit('spectator:finished', false, vi.fn(), true, false));
    await flush();
    expect(result.current.resultReady).toBe(true);
    expect(ads.preload).not.toHaveBeenCalled();
  });

  it('does not request an ad until the online match is finished', async () => {
    const { result, rerender } = renderHook(({ finished }) => usePostMatchExit('online:waiting', true, vi.fn(), finished), { initialProps: { finished: false } });
    await flush();
    expect(ads.preload).not.toHaveBeenCalled();
    rerender({ finished: true }); await flush();
    expect(ads.show).toHaveBeenCalledOnce();
    expect(result.current.resultReady).toBe(true);
  });

  it('does not show after leaving the screen while loading', async () => {
    let loaded: (value: boolean) => void = () => {};
    ads.preload.mockReturnValue(new Promise(resolve => { loaded = resolve; }));
    const { unmount } = renderHook(() => usePostMatchExit('unmount:loading', true, vi.fn()));
    unmount(); await act(async () => { loaded(true); });
    expect(ads.show).not.toHaveBeenCalled();
  });

  it('shares a single attempt under StrictMode and simultaneous mounts', async () => {
    const first = renderHook(() => usePostMatchExit('strict:shared', true, vi.fn()), { wrapper: StrictMode });
    const second = renderHook(() => usePostMatchExit('strict:shared', true, vi.fn()));
    await flush();
    expect(ads.preload).toHaveBeenCalledOnce();
    expect(ads.show).toHaveBeenCalledOnce();
    expect(first.result.current.resultReady).toBe(true);
    expect(second.result.current.resultReady).toBe(true);
  });

  it.each(['unavailable', 'failed', 'busy', 'throws'])('%s show always reveals the result', async status => {
    if (status === 'throws') ads.show.mockRejectedValue(new Error('SDK failure'));
    else ads.show.mockResolvedValue(status);
    const { result } = renderHook(() => usePostMatchExit(`show:${status}`, true, vi.fn()));
    await flush(); expect(result.current.resultReady).toBe(true);
  });

  it.each(['unavailable', 'throws'])('%s load reveals the result without a show request', async status => {
    if (status === 'throws') ads.preload.mockRejectedValue(new Error('load failed'));
    else ads.preload.mockResolvedValue(false);
    const { result } = renderHook(() => usePostMatchExit(`load:${status}`, true, vi.fn()));
    await flush(); expect(result.current.resultReady).toBe(true);
    expect(ads.show).not.toHaveBeenCalled();
  });

  it('a replayed match gets its own attempt without flashing the old result', async () => {
    const { result, rerender } = renderHook(({ key }) => usePostMatchExit(key, true, vi.fn()), { initialProps: { key: 'replay:first' } });
    await flush(); expect(result.current.resultReady).toBe(true);
    rerender({ key: 'replay:second' });
    expect(result.current.resultReady).toBe(false);
    await flush(); expect(result.current.resultReady).toBe(true);
    expect(ads.show).toHaveBeenCalledTimes(2);
  });
});
