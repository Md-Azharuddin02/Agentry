import { api, CHANGED } from './api.ts';

export interface Loaded {
  data?: unknown;
  error?: unknown;
}
interface Entry {
  state: Loaded;
  listeners: Set<() => void>;
  request?: {
    controller: AbortController;
    done: Promise<void> /** Started before the latest change. */;
    outdated?: boolean;
  };
  /** Something was changed since this loaded, so it can't be shown again later. */
  stale?: boolean;
}

const nothing: Loaded = {};
const entries = new Map<string, Entry>();

export const stateOf = (path: string): Loaded => entries.get(path)?.state ?? nothing;

function update(entry: Entry, state: Loaded) {
  entry.state = state;
  for (const listener of entry.listeners) listener();
}

/** Watches `path`. When nobody watches it any more its request stops, and it is forgotten unless `keep` is set. */
export function watch(path: string, keep: boolean, listener: () => void) {
  const entry = entries.get(path) ?? { state: nothing, listeners: new Set() };
  entries.set(path, entry);
  entry.listeners.add(listener);
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size) return;
    entry.request?.controller.abort();
    entry.request = undefined;
    if (!keep || entry.stale || entry.state.data === undefined) entries.delete(path);
  };
}

/** Loads `path` for everyone watching it. A failed refresh keeps the data already there. */
export function load(path: string, { join = false } = {}): Promise<void> {
  const entry = entries.get(path);
  if (!entry) return Promise.resolve();
  if (join && entry.request && !entry.request.outdated) return entry.request.done;
  entry.request?.controller.abort(); // it may have started before a change

  const controller = new AbortController();
  const run = async () => {
    const result = await api(path, { signal: controller.signal }).then(
      (data) => ({ data }),
      (error: unknown) => ({ error }),
    );
    if (entry.request?.controller !== controller) return; // replaced, or nobody is watching
    if ('data' in result) entry.stale = entry.request.outdated;
    entry.request = undefined;
    if ('data' in result || entry.state.data === undefined) update(entry, result);
  };
  entry.request = { controller, done: run() };
  return entry.request.done;
}

export function clear(path: string) {
  const entry = entries.get(path);
  if (entry) update(entry, nothing);
}

/** After any change, sign-in or sign-out: nothing loaded before it is shown on a page opened later. */
export function forget() {
  for (const [path, entry] of entries) {
    if (!entry.listeners.size) entries.delete(path);
    entry.stale = true;
    if (entry.request) entry.request.outdated = true;
  }
}
globalThis.addEventListener?.(CHANGED, forget);
