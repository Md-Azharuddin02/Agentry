import type { CampaignRow } from '@agentry/shared';
import { Pause, Play, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/useApi';
import ConfirmDialog from '../ui/ConfirmDialog';
import { useToast } from '../ui/Toast';

type Kind = 'launch' | 'pause' | 'delete';

const actions = {
  launch: {
    label: 'Launch',
    done: 'launched',
    icon: Play,
    variant: 'primary',
    effect: (streamers: number) =>
      `Agentry starts sending messages to ${streamers === 1 ? '1 streamer' : `${streamers} streamers`}. You can pause at any time.`,
  },
  pause: {
    label: 'Pause',
    done: 'paused',
    icon: Pause,
    variant: 'primary',
    effect: () => 'No more automated messages go out until you launch again. Replies are still recorded.',
  },
  delete: {
    label: 'Delete',
    done: 'deleted',
    icon: Trash2,
    variant: 'danger',
    effect: () =>
      "Outreach stops, and this campaign's messages, history, documents and signed agreements are deleted. The streamers are kept. This can't be undone.",
  },
} as const;

/** Launch, pause and delete for one or many campaigns, each behind a confirmation. Render `dialog`. */
export function useCampaignActions(onDone: (kind: Kind) => void) {
  const toast = useToast();
  const [asking, setAsking] = useState<{ kind: Kind; campaigns: CampaignRow[] }>();
  if (!asking) return { ask: (kind: Kind, campaigns: CampaignRow[]) => setAsking({ kind, campaigns }), dialog: null };

  const { kind, campaigns } = asking;
  const { label, done, icon, variant, effect } = actions[kind];
  const only = campaigns.length === 1 ? campaigns[0] : undefined;

  const confirm = async () => {
    const results = await Promise.allSettled(
      campaigns.map((c) =>
        kind === 'delete'
          ? api(`/campaigns/${c.id}`, { method: 'DELETE' })
          : api(`/campaigns/${c.id}/${kind}`, { method: 'POST' }),
      ),
    );
    const errors = results.flatMap((r) => (r.status === 'rejected' ? [errorMessage(r.reason)] : []));
    const worked = campaigns.length - errors.length;
    // Some may have worked even when others failed.
    if (worked > 0) {
      toast(only ? `${only.name} ${done}` : `${worked} ${worked === 1 ? 'campaign' : 'campaigns'} ${done}`);
      onDone(kind);
    }
    if (errors.length === 0) return;
    // Trying again must only repeat what failed.
    setAsking({ kind, campaigns: campaigns.filter((_, i) => results[i]?.status === 'rejected') });
    throw new Error([...new Set(errors)].join(' '));
  };

  return {
    ask: (next: Kind, targets: CampaignRow[]) => setAsking({ kind: next, campaigns: targets }),
    dialog: (
      <ConfirmDialog
        title={only ? `${label} ${only.name}?` : `${label} ${campaigns.length} campaigns?`}
        confirmLabel={only ? `${label} campaign` : `${label} campaigns`}
        icon={icon}
        variant={variant}
        onConfirm={confirm}
        onClose={() => setAsking(undefined)}
      >
        {effect(campaigns.reduce((sum, c) => sum + c.in_progress, 0))}
      </ConfirmDialog>
    ),
  };
}
