import type { ExecutionRow } from '@agentry/shared';
import { RotateCw } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { api } from '../../lib/api';
import ConfirmDialog from '../ui/ConfirmDialog';
import { useToast } from '../ui/Toast';

/** Retries failed executions from the step they failed on, after confirming: it can message real people. */
export function useRetry(onDone: () => void): { ask: (rows: ExecutionRow[]) => void; dialog: ReactNode } {
  const [rows, setRows] = useState<ExecutionRow[]>();
  const toast = useToast();

  const confirm = async (targets: ExecutionRow[]) => {
    const results = await Promise.allSettled(
      targets.map((r) => api(`/enrollments/${r.enrollment_id}/resume`, { method: 'POST', body: {} })),
    );
    const failed = targets.filter((_, i) => results[i]?.status === 'rejected');
    onDone();
    if (failed.length) {
      setRows(failed);
      throw new Error(`${failed.length} of ${targets.length} couldn't be retried. Try again.`);
    }
    toast(targets.length === 1 ? `Retrying ${targets[0]?.streamer.name}` : `Retrying ${targets.length} executions`);
  };

  return {
    ask: setRows,
    dialog: rows && (
      <ConfirmDialog
        title={rows.length === 1 ? `Retry ${rows[0]?.streamer.name}?` : `Retry ${rows.length} executions?`}
        confirmLabel="Retry"
        icon={RotateCw}
        variant="primary"
        onConfirm={() => confirm(rows)}
        onClose={() => setRows(undefined)}
      >
        The step that failed runs again and the workflow continues from there. Fix the cause first, or it will fail
        again.
      </ConfirmDialog>
    ),
  };
}
