import { useCallback, useEffect, useRef, useState } from 'react';
import { preloadInterstitial, showPostMatchInterstitial } from '@/lib/ads/admob';
import { trackEvent } from '@/lib/ads/analytics';

// Share one attempt across re-renders, StrictMode and revisiting the result.
const attempts = new Map<string, { promise: Promise<void>; viewers: number }>();
export const RESULT_LOAD_WAIT_MS = 2000;

async function presentBeforeResult(matchKey: string, active: () => boolean): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ready = await Promise.race([
      preloadInterstitial().catch(() => false),
      new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), RESULT_LOAD_WAIT_MS); }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
    if (!active()) return;
    if (!ready) {
      trackEvent('post_match_result', { matchKey, result: 'unavailable' });
      return;
    }
    const result = await showPostMatchInterstitial({ matchKey, action: 'result' });
    trackEvent('post_match_result', { matchKey, result });
  } catch {
    trackEvent('post_match_result', { matchKey, result: 'failed' });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function usePostMatchExit(matchKey: string, completed: boolean, onHome: () => void, finished = true, adEligible = completed) {
  const busy = useRef(false);
  const [leaving, setLeaving] = useState(false);
  const [readyKey, setReadyKey] = useState<string | null>(null);

  useEffect(() => {
    busy.current = false;
    setLeaving(false);
  }, [matchKey]);

  useEffect(() => {
    if (!finished || !adEligible) return;
    let attempt = attempts.get(matchKey);
    if (!attempt) {
      const entry = { promise: Promise.resolve(), viewers: 0 };
      attempt = entry;
      attempts.set(matchKey, entry);
      entry.promise = presentBeforeResult(matchKey, () => entry.viewers > 0);
    }
    attempt.viewers++;
    let mounted = true;
    void attempt.promise.then(() => { if (mounted) setReadyKey(matchKey); });
    return () => { mounted = false; attempt.viewers--; };
  }, [adEligible, finished, matchKey]);

  const leave = useCallback(async (onContinue?: () => void) => {
    const action = onContinue ? 'replay' : 'home';
    const log = (result: string) => trackEvent('post_match_exit', { matchKey, action, completed, result });
    if (busy.current) { log('duplicate_tap'); return; }
    busy.current = true;
    setLeaving(true);
    log('clicked');
    log('continued');
    (onContinue ?? onHome)();
  }, [completed, matchKey, onHome]);

  return { leaving, leave, resultReady: !adEligible || readyKey === matchKey };
}