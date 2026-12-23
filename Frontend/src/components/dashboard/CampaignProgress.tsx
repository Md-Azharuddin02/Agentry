import type { CampaignRow } from '@agentry/shared';
import { ChevronRight, Megaphone } from 'lucide-react';
import { Link } from 'react-router';
import { campaignStatus } from '../../lib/labels';
import Badge from '../ui/Badge';
import EmptyState from '../ui/EmptyState';
import LoadState from '../ui/LoadState';

const stages = [
  { key: 'completed', label: 'Completed' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'needs_human', label: 'Waiting for you' },
  { key: 'dropped', label: 'Closed' },
] as const;
const order = { active: 0, paused: 1, draft: 2 };

function summary(c: CampaignRow) {
  const people = `${c.total} ${c.total === 1 ? 'streamer' : 'streamers'}`;
  if (c.status === 'draft') return `${people}, not launched yet`;
  return c.needs_human ? `${people}, ${c.needs_human} waiting for you` : people;
}

interface CampaignProgressProps {
  campaigns?: CampaignRow[];
  /** Only the signed-in user's own campaigns are listed. */
  mine: boolean;
  error?: string;
  onRetry: () => void;
}

export default function CampaignProgress({ campaigns, mine, error, onRetry }: CampaignProgressProps) {
  return (
    <section className="panel list-panel" aria-labelledby="campaigns">
      <div className="panel-head">
        <h2 id="campaigns" className="panel-title">
          Campaigns
        </h2>
        <ul className="legend" aria-hidden>
          {stages.map((s) => (
            <li key={s.key} className={`stage-${s.key}`}>
              {s.label}
            </li>
          ))}
        </ul>
      </div>
      {!campaigns ? (
        <LoadState what="campaigns" error={error} onRetry={onRetry} />
      ) : campaigns.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title={mine ? 'No campaigns of your own yet' : 'No campaigns yet'}
          description={
            mine
              ? "Campaigns you create or are made the owner of show up here. Choose All work to see the team's."
              : 'Create your first campaign to start contacting streamers.'
          }
        />
      ) : (
        <ul className="rows campaign-rows">
          {campaigns
            .toSorted((a, b) => order[a.status] - order[b.status])
            .map((c) => {
              // Nobody in a draft has started, so nothing is in progress yet.
              const shown = c.status === 'draft' ? [] : stages.filter((s) => c[s.key] > 0);
              return (
                <li key={c.id}>
                  <div>
                    <p className="campaign-name">
                      <Link className="link truncate" to={`/campaigns/${c.id}`} title={c.name}>
                        {c.name}
                      </Link>
                      <Badge tone={campaignStatus[c.status].tone}>{campaignStatus[c.status].label}</Badge>
                    </p>
                    <p className="note">{summary(c)}</p>
                  </div>
                  <span
                    className="stage-bar"
                    role="img"
                    aria-label={shown.map((s) => `${c[s.key]} ${s.label.toLowerCase()}`).join(', ') || 'Not started'}
                  >
                    {shown.map((s) => (
                      <span
                        key={s.key}
                        className={`stage-${s.key}`}
                        style={{ flexGrow: c[s.key] }}
                        title={`${s.label}: ${c[s.key]}`}
                      />
                    ))}
                  </span>
                  <span className="campaign-share">
                    {c.total ? Math.round((c.completed / c.total) * 100) : 0}%
                    <span className="sr-only"> completed</span>
                  </span>
                  <ChevronRight size={18} aria-hidden className="muted" />
                </li>
              );
            })}
        </ul>
      )}
    </section>
  );
}
