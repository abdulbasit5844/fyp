import { useCallback, useEffect, useRef, useState, createContext, useContext } from 'react';
import { api } from './api';

// Live updates: the server says "something changed" over server-sent events;
// pages listening refetch (debounced so a burst of syncs is one reload).
export const LiveContext = createContext({ connected: false, tick: 0 });
export const useLive = () => useContext(LiveContext);

export function useLiveConnection(enabled) {
  const [state, setState] = useState({ connected: false, tick: 0, lastSync: null });
  useEffect(() => {
    if (!enabled) return undefined;
    const es = new EventSource('/api/stream');
    let timer = null;
    const bump = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setState((s) => ({ ...s, tick: s.tick + 1 })), 600);
    };
    es.onopen = () => setState((s) => ({ ...s, connected: true }));
    es.onerror = () => setState((s) => ({ ...s, connected: false }));
    es.addEventListener('sync', () => { setState((s) => ({ ...s, lastSync: new Date() })); bump(); });
    es.addEventListener('heartbeat', () => setState((s) => ({ ...s, lastSync: new Date() })));
    es.addEventListener('change', bump);
    return () => { clearTimeout(timer); es.close(); };
  }, [enabled]);
  return state;
}

// Loads `path`, again when it changes, on live updates, and on reload().
export function useApi(path, { live = true, keep = true } = {}) {
  const { tick } = useLive();
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [nonce, setNonce] = useState(0);
  const first = useRef(true);
  useEffect(() => {
    if (!path) return undefined;
    const ctrl = new AbortController();
    setState((s) => ({ data: keep ? s.data : null, error: null, loading: true }));
    api(path, { signal: ctrl.signal })
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error) => { if (error.name !== 'AbortError') setState((s) => ({ ...s, error, loading: false })); });
    first.current = false;
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, nonce, live ? tick : 0]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { ...state, reload };
}

export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
