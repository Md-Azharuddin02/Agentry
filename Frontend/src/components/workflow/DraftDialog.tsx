import type { Sequence } from '@agentry/shared';
import { useState } from 'react';
import { api } from '../../lib/api';
import FormDialog from '../ui/FormDialog';
import { Textarea } from '../ui/Input';

interface DraftDialogProps {
  campaignId: number;
  onDraft: (draft: Sequence) => void;
  onClose: () => void;
}

export default function DraftDialog({ campaignId, onDraft, onClose }: DraftDialogProps) {
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string>();
  return (
    <FormDialog
      title="Draft with AI"
      submitLabel="Create draft"
      onClose={onClose}
      onSubmit={async () => {
        if (description.trim().length < 10) {
          setError('Describe the workflow in at least 10 characters.');
          return false;
        }
        onDraft(await api<Sequence>(`/campaigns/${campaignId}/draft`, { method: 'POST', body: { description } }));
      }}
    >
      <p>
        The draft replaces the steps on the canvas. You can undo that, and streamers aren't affected until you publish.
      </p>
      <p className="note">
        Your description is sent to Google Gemini, with the campaign's name, goal and setup. Leave out names and private
        details. It can take a minute or more.
      </p>
      <Textarea
        label="What should this workflow do?"
        rows={5}
        placeholder="Message them on Discord. If they don't answer in 2 days, send one email. If they're interested, share the booking link."
        value={description}
        error={error}
        onChange={(e) => {
          setDescription(e.target.value);
          setError(undefined);
        }}
      />
    </FormDialog>
  );
}
