import type { ImportResult } from '@agentry/shared';
import { useState } from 'react';
import { api } from '../../lib/api';
import { parseImport } from '../../lib/importRows';
import Button from '../ui/Button';
import FormDialog from '../ui/FormDialog';
import Input, { Textarea } from '../ui/Input';
import Modal from '../ui/Modal';

const MAX_ROWS = 2000;

interface ImportDialogProps {
  campaignId: number;
  /** An active campaign starts contacting new streamers straight away. */
  active: boolean;
  onImported: () => void;
  onClose: () => void;
}

export default function ImportDialog({ campaignId, active, onImported, onClose }: ImportDialogProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<ImportResult>();
  const rows = parseImport(text);

  if (result) {
    return (
      <Modal
        title="Import finished"
        onClose={onClose}
        footer={
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        }
      >
        <p>
          {result.added} {result.added === 1 ? 'streamer' : 'streamers'} added.
          {result.skipped.length > 0 && ` ${result.skipped.length} skipped:`}
        </p>
        {result.skipped.length > 0 && (
          <ul className="skipped">
            {result.skipped.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
      </Modal>
    );
  }

  return (
    <FormDialog
      title="Import streamers"
      submitLabel={rows.length ? `Import ${rows.length} ${rows.length === 1 ? 'row' : 'rows'}` : 'Import'}
      onClose={onClose}
      onSubmit={async () => {
        const problem =
          rows.length === 0
            ? 'Paste some rows or choose a file first.'
            : rows.length > MAX_ROWS
              ? `Import up to ${MAX_ROWS.toLocaleString('en')} rows at a time. This has ${rows.length.toLocaleString('en')}.`
              : undefined;
        setError(problem);
        if (problem) return false;
        setResult(await api(`/campaigns/${campaignId}/streamers`, { method: 'POST', body: { rows } }));
        onImported();
        return false;
      }}
    >
      <Textarea
        label="Paste from a spreadsheet"
        hint="Columns: name, email, Discord, notes. Each row needs a name and an email or Discord."
        rows={5}
        value={text}
        error={error}
        onChange={(e) => {
          setText(e.target.value);
          setError(undefined);
        }}
      />
      <Input
        label="Or choose a CSV file"
        type="file"
        accept=".csv,.tsv,.txt,text/csv"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setText(await file.text());
          setError(undefined);
        }}
      />
      {rows.length > 0 && (
        <div className="stack">
          <h3>
            Preview: first {Math.min(3, rows.length)} of {rows.length}
          </h3>
          <dl className="facts">
            {rows.slice(0, 3).map((r, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: preview rows have no id and never reorder
              <div key={i} className="facts-row">
                <dt>{r.name || 'No name'}</dt>
                <dd>{[r.email, r.discord].filter(Boolean).join(', ') || 'No email or Discord'}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {active && <p className="note">This campaign is active, so new streamers are contacted straight away.</p>}
    </FormDialog>
  );
}
