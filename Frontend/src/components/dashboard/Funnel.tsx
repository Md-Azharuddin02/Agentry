import type { Dashboard } from '@agentry/shared';
import { Send } from 'lucide-react';
import EmptyState from '../ui/EmptyState';

const STAGE = 100;
const HEIGHT = 84;

/** Each band is as thick as its share of the streamers contacted. */
export default function Funnel({ funnel, days }: { funnel: Dashboard['funnel']; days: number }) {
  const stages = [
    { label: 'Contacted', count: funnel.contacted, tone: 'ink' },
    { label: 'Replied', count: funnel.replied, tone: 'accent' },
    { label: 'Converted', count: funnel.converted, tone: 'success' },
  ];
  const share = (count: number) => count / funnel.contacted;
  // A stage with nobody in it stays visible as a hairline.
  const half = (count: number) => Math.max(1, (share(count) * HEIGHT) / 2);

  return (
    <section className="panel funnel" aria-labelledby="funnel">
      <h2 id="funnel" className="panel-title">
        From first message to yes
      </h2>
      {funnel.contacted === 0 ? (
        <EmptyState
          icon={Send}
          title="Nobody contacted yet"
          description={`No messages were sent in the last ${days} days.`}
        />
      ) : (
        <div className="funnel-body">
          <dl>
            {stages.map((s) => (
              <div key={s.label}>
                <dt className="note">{s.label}</dt>
                <dd>
                  <strong>{s.count.toLocaleString('en')}</strong>{' '}
                  <span className="note">{Math.round(share(s.count) * 100)}%</span>
                </dd>
              </div>
            ))}
          </dl>
          <svg viewBox={`0 0 ${STAGE * 3} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
            {stages.map((s, i) => {
              const [x, end, mid] = [i * STAGE, (i + 1) * STAGE - 2, HEIGHT / 2];
              const from = half(s.count);
              const to = half((stages[i + 1] ?? s).count);
              return (
                <path
                  key={s.label}
                  className={`funnel-${s.tone}`}
                  d={`M${x},${mid - from}C${x + 60},${mid - from} ${x + 55},${mid - to} ${end},${mid - to}V${mid + to}C${x + 55},${mid + to} ${x + 60},${mid + from} ${x},${mid + from}Z`}
                />
              );
            })}
          </svg>
          <p className="note">Streamers messaged in the last {days} days</p>
        </div>
      )}
    </section>
  );
}
