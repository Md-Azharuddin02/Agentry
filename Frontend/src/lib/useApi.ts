import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '../components/ui/Toast';
import { api } from './api';

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

/** Loads `path` and keeps it fresh. A failed refresh keeps showing the data already on screen. */
export function useApi<T>(path: string, pollMs?: number) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const data = await api<T>(path);
      if (request === latest.current) setState({ path, data });
    } catch (e) {
      if (request !== latest.current) return;
      setState((s) => (s.path === path && s.data !== undefined ? s : { path, error: errorMessage(e) }));
    }
  }, [path]);

  useEffect(() => {
    reload();
    const timer = pollMs ? setInterval(() => !document.hidden && reload(), pollMs) : undefined;
    return () => {
      clearInterval(timer);
      latest.current++; // drop answers for the previous path
    };
  }, [reload, pollMs]);

  const retry = () => {
    setState({ path });
    reload();
  };
  const { data, error }: { data?: T; error?: string } = state.path === path ? state : {};
  return { data, error, loading: data === undefined && !error, reload, retry };
}

/** Runs a change, then reports it in a toast. Resolves to whether it worked. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      toast(done);
      return true;
    } catch (e) {
      toast(errorMessage(e), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
