import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, subscribe } from './api';

/** Loads data, and loads it again whenever anything changes, so screens update live. */
export function useQuery<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  const key = JSON.stringify(deps);

  useEffect(() => {
    let alive = true;
    const run = () =>
      loadRef.current().then(
        (data) => alive && setState({ data, loading: false }),
        (e) => alive && setState((s) => ({ data: s.data, error: errorText(e), loading: false })),
      );
    run();
    const unsubscribe = subscribe(run);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [key, tick]);

  const refetch = useCallback(() => setTick((t) => t + 1), []);
  /** For pull to refresh: resolves once the fresh data is in. */
  const reload = useCallback(async () => {
    try {
      const data = await loadRef.current();
      setState({ data, loading: false });
    } catch (e) {
      setState((s) => ({ data: s.data, error: errorText(e), loading: false }));
    }
  }, []);
  return { ...state, refetch, reload };
}
