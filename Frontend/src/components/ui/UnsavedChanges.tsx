import { LogOut } from 'lucide-react';
import { useEffect } from 'react';
import { useBlocker } from 'react-router';
import ConfirmDialog from './ConfirmDialog';

/** Asks before the page is left, and before the browser closes it, while there are changes to lose. */
export default function UnsavedChanges({ when }: { when: boolean }) {
  const blocker = useBlocker(when);
  useEffect(() => {
    if (!when) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [when]);

  if (blocker.state !== 'blocked') return null;
  return (
    <ConfirmDialog
      title="Leave without saving?"
      confirmLabel="Leave without saving"
      icon={LogOut}
      // Never settles: leaving removes the dialog, and closing it would call the leaving off.
      onConfirm={() => new Promise(() => blocker.proceed())}
      onClose={() => blocker.reset()}
    >
      Your latest changes on this page will be lost.
    </ConfirmDialog>
  );
}
