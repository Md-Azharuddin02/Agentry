import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useToast } from '../components/ui/Toast';
import { clear, load, stateOf, watch } from './requests';

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

interface Options {
  /** Refresh this often, in milliseconds, while the tab is visible. */
  pollMs?: number;
  /** Show the last answer at once when this page is opened again, then refresh. Not for data copied into a form: saving it would undo newer changes. */
  keep?: boolean;
}

/** Loads `path` and keeps it fresh. Components using the same path share one request. A failed refresh keeps showing the data already on screen. */
export function useApi<T>(path: string, { pollMs, keep = false }: Options = {}) {
  const state = useSyncExternalStore(
    useCallback((onChange) => watch(path, keep, onChange), [path, keep]),
    () => stateOf(path),
  );
  const data = state.data as T | undefined;
  const error = state.error === undefined ? undefined : errorMessage(state.error);

  useEffect(() => {
    load(path, { join: true });
    const timer = pollMs ? setInterval(() => !document.hidden && load(path, { join: true }), pollMs) : undefined;
    return () => clearInterval(timer);
  }, [path, pollMs]);

  const reload = useCallback(() => load(path), [path]);
  const retry = () => {
    clear(path);
    reload();
  };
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
