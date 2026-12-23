import type { Sequence, WorkflowDetail, WorkflowInput } from '@agentry/shared';
import { openInEditor } from '@agentry/shared/workflow';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError, api } from '../../lib/api';
import { errorMessage } from '../../lib/useApi';
import { useToast } from '../ui/Toast';

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'error' | 'conflict';

/** The workflow being edited: saves itself shortly after each change, and can be undone. */
export function useDraft(loaded: WorkflowDetail) {
  const path = `/campaigns/${loaded.campaign_id}/workflow`;
  const [detail, setDetail] = useState(loaded);
  const [draft, setDraft] = useState(() => openInEditor(loaded.draft));
  const [past, setPast] = useState<Sequence[]>([]);
  const [state, setState] = useState<SaveState>('saved');
  const [error, setError] = useState<string>();
  const latest = useRef(draft);
  const saved = useRef(draft);
  /** The saved version these changes build on. */
  const version = useRef(loaded.edited_at);
  const saving = useRef<Promise<boolean>>(null);
  const toast = useToast();
  const lastTag = useRef<string>(undefined);

  /** Resolves to whether everything is saved. Never runs two saves at once, so an old one can't win. */
  const save = useCallback(
    (replace = false): Promise<boolean> => {
      if (saving.current) return saving.current;
      if (saved.current === latest.current) {
        setState('saved');
        return Promise.resolve(true);
      }
      const run = async () => {
        setState('saving');
        try {
          while (saved.current !== latest.current) {
            const sending = latest.current;
            const body: WorkflowInput = { ...sending, edited_at: replace ? undefined : version.current };
            const next = await api<WorkflowDetail>(path, { method: 'PUT', body });
            setDetail(next);
            version.current = next.edited_at;
            saved.current = sending;
            replace = false;
          }
          setState('saved');
          return true;
        } catch (e) {
          setError(errorMessage(e));
          setState(e instanceof ApiRequestError && e.code === 'CONFLICT' ? 'conflict' : 'error');
          return false;
        } finally {
          saving.current = null;
        }
      };
      saving.current = run();
      return saving.current;
    },
    [path],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: every new draft restarts the countdown
  useEffect(() => {
    const timer = setTimeout(() => save(), 800);
    return () => clearTimeout(timer);
  }, [draft, save]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saved.current !== latest.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      save().then((ok) => ok || toast(`Your last changes to ${loaded.name} weren't saved.`, 'error'));
    };
  }, [save, toast, loaded.name]);

  const show = (next: Sequence) => {
    latest.current = next;
    setDraft(next);
    if (!saving.current) setState('unsaved');
  };
  /** Changes in a row with the same `tag` (typing, dragging) undo as one. */
  const edit = (change: (seq: Sequence) => Sequence, tag?: string) => {
    const before = latest.current;
    if (!tag || tag !== lastTag.current) setPast((list) => [...list.slice(-49), before]);
    lastTag.current = tag;
    show(change(before));
  };
  const undo = () => {
    const previous = past.at(-1);
    if (!previous) return;
    lastTag.current = undefined;
    setPast(past.slice(0, -1));
    show(previous);
  };
  /** Drops the unsaved changes for the version someone else saved. */
  const loadTheirs = async () => {
    try {
      const theirs = await api<WorkflowDetail>(path);
      version.current = theirs.edited_at;
      saved.current = latest.current = openInEditor(theirs.draft);
      setDetail(theirs);
      setDraft(saved.current);
      setPast([]);
      setState('saved');
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const publish = async () => {
    if (!(await save())) throw new Error("Your latest changes couldn't be saved, so nothing was published. Try again.");
    setDetail(await api<WorkflowDetail>(`${path}/publish`, { method: 'POST' }));
  };

  return { detail, draft, edit, undo, canUndo: past.length > 0, state, error, save, loadTheirs, publish };
}
