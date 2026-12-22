import type { DayActivity } from '@agentry/shared';
import { useState } from 'react';
import { axisTicks, smoothPath } from '../../lib/chart';

// The day is a plain date, so it is read and shown in UTC to stop it shifting.
const format = (options: Intl.DateTimeFormatOptions) => {
  const dates = new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' });
  return (day: string) => dates.format(new Date(day));
};
const short = format({ month: 'short', day: 'numeric' });
const long = format({ weekday: 'short', month: 'short', day: 'numeric' });

const series = [
  { key: 'sent', className: 'series-sent' },
  { key: 'replies', className: 'series-replies' },
] as const;

export default function OutreachChart({ days }: { days: DayActivity[] }) {
  const [hovered, setHovered] = useState<string>();
  const ticks = axisTicks(Math.max(...days.flatMap((d) => [d.sent, d.replies])));
  const top = ticks.at(-1) ?? 1;
  const day = days.find((d) => d.day === hovered);
  const sum = (key: 'sent' | 'replies') => days.reduce((n, d) => n + d[key], 0);
  const shown = day ?? { sent: sum('sent'), replies: sum('replies') };
  // About seven labels, counted back from today, so they never collide.
  const every = Math.ceil(days.length / 7);
  const height = (value: number) => (1 - value / top) * 100;

  return (
    <section className="panel chart-panel" aria-labelledby="outreach">
      <div className="chart-head">
        <h2 id="outreach" className="panel-title">
          Outreach activity
        </h2>
        <div className="legend">
          <span className="note">{day ? long(day.day) : `Last ${days.length} days`}</span>
          <span className="series-sent">
            <strong>{shown.sent}</strong> sent
          </span>
          <span className="series-replies">
            <strong>{shown.replies}</strong> {shown.replies === 1 ? 'reply' : 'replies'}
          </span>
        </div>
      </div>
      <div className="chart" aria-hidden onPointerLeave={() => setHovered(undefined)}>
        {ticks.map((t) => (
          <span key={t} className="chart-tick" style={{ bottom: `${(t / top) * 100}%` }}>
            {t}
          </span>
        ))}
        {/* Drawn half a day in from each side, so points sit in the middle of their day. */}
        <svg viewBox={`0 0 ${days.length} 100`} preserveAspectRatio="none" aria-hidden="true">
          {series.map(({ key, className }) => {
            const line = smoothPath(days.map((d, i) => [i + 0.5, height(d[key])]));
            return (
              <g key={key} className={className}>
                <path className="area" d={`${line}V100H0.5Z`} />
                <path className="line" d={line} />
              </g>
            );
          })}
        </svg>
        <div className="chart-days">
          {days.map((d, i) => (
            <div
              key={d.day}
              className={d.day === hovered ? 'hovered' : undefined}
              onPointerEnter={() => setHovered(d.day)}
            >
              {d.day === hovered &&
                series.map(({ key, className }) => (
                  <span key={key} className={`chart-dot ${className}`} style={{ top: `${height(d[key])}%` }} />
                ))}
              {(days.length - 1 - i) % every === 0 && (
                <span className={((days.length - 1 - i) / every) % 2 ? 'chart-label minor' : 'chart-label'}>
                  {short(d.day)}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
      {/* On a wrapper: a table ignores the fixed height that hides it. */}
      <div className="sr-only">
        <table>
          <caption>Messages sent and replies per day</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Sent</th>
              <th scope="col">Replies</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.day}>
                <th scope="row">{long(d.day)}</th>
                <td>{d.sent}</td>
                <td>{d.replies}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
