import type { Channel, SystemStatus } from '@agentry/shared';
import {
  CalendarCheck,
  CalendarDays,
  FileText,
  type LucideIcon,
  Mail,
  MessageSquare,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/useApi';
import Badge, { type Tone } from '../ui/Badge';
import Button from '../ui/Button';
import LoadState from '../ui/LoadState';

const states: Record<'connected' | 'connecting' | 'error' | 'off', { label: string; tone: Tone }> = {
  connected: { label: 'Connected', tone: 'success' },
  connecting: { label: 'Connecting', tone: 'info' },
  error: { label: 'Problem', tone: 'error' },
  off: { label: 'Not connected', tone: 'neutral' },
};
const stateOf = (c: Pick<SystemStatus['channels'][Channel], 'enabled' | 'connected' | 'error'>) =>
  !c.enabled ? 'off' : c.error ? 'error' : c.connected ? 'connected' : 'connecting';

const megabytes = (bytes: number) => Math.ceil(bytes / 1024 / 1024).toLocaleString('en');

interface ConnectionProps {
  icon: LucideIcon;
  name: string;
  state?: keyof typeof states;
  children: ReactNode;
  /** Server settings that control it, for whoever runs the server. */
  settings?: string[];
}

function Connection({ icon: Icon, name, state, children, settings }: ConnectionProps) {
  return (
    <li>
      <Icon size={16} aria-hidden className="muted" />
      <div>
        <div className="timeline-head">
          <h2 className="panel-title">{name}</h2>
          {state && <Badge tone={states[state].tone}>{states[state].label}</Badge>}
        </div>
        {children}
        {settings && (
          <details open={state === 'error' || state === 'off'}>
            <summary>{!state || state === 'connected' ? 'Server settings' : 'How to fix this'}</summary>
            <p>
              Ask the person who runs your Agentry server to check these settings, then restart it. They hold passwords,
              so they are never shown or edited here.
            </p>
            <p className="tags">
              {settings.map((s) => (
                <code key={s}>{s}</code>
              ))}
            </p>
          </details>
        )}
      </div>
    </li>
  );
}

export default function Connections() {
  const { data, error, reload, retry } = useApi<SystemStatus>('/status', { pollMs: 30_000, keep: true });
  const { busy, run } = useAction();
  if (!data) return <LoadState what="connections" error={error} onRetry={retry} />;
  const { discord, email } = data.channels;
  const { calendly } = data;
  return (
    <>
      <div className="section-head">
        <p className="muted">What Agentry can send and receive messages with.</p>
        <Button
          size="sm"
          icon={RefreshCw}
          loading={busy}
          onClick={() => run(() => api('/status').then(reload), 'Connections checked')}
        >
          Check again
        </Button>
      </div>
      <ul className="panel rows connections">
        <Connection
          icon={MessageSquare}
          name="Discord"
          state={stateOf(discord)}
          settings={['DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID']}
        >
          <p>Sends direct messages from your bot and receives replies.</p>
          {discord.error && <p className="tone-error">{discord.error}</p>}
          <p className="note">Streamers must share a server with the bot and allow direct messages.</p>
        </Connection>
        <Connection
          icon={Mail}
          name="Email"
          state={stateOf(email)}
          settings={['SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM_ADDRESS', 'EMAIL_REPLY_TO', 'IMAP_USER', 'IMAP_PASS']}
        >
          <p>Sends from your sender address and reads replies from your mailbox.</p>
          {email.error && <p className="tone-error">{email.error}</p>}
          {email.enabled && !email.receiving && (
            <p className="tone-error">Replies aren't being received: no mailbox is set up.</p>
          )}
        </Connection>
        <Connection
          icon={Sparkles}
          name="AI"
          state={data.ai.enabled ? 'connected' : 'off'}
          settings={['GEMINI_API_KEY', 'AI_READ_REPLIES']}
        >
          <p>Google Gemini drafts workflows and can read replies.</p>
          {!data.ai.reads_replies && (
            <p className="note">Reading replies is off: unclear ones are handed to a person.</p>
          )}
        </Connection>
        <Connection icon={CalendarDays} name="Calendly" state={stateOf(calendly)} settings={['CALENDLY_TOKEN']}>
          <p>Lets streamers book a call while onboarding.</p>
          {calendly.error && <p className="tone-error">{calendly.error}</p>}
          {calendly.connected && !calendly.live && (
            <p className="note">
              Calendly can't send news to this server yet. Calls moved or cancelled later are noticed before each
              reminder. If this doesn't go away, the token is missing the permissions users:read and webhooks:write.
            </p>
          )}
        </Connection>
        <Connection icon={FileText} name="Documents" settings={['FILES_LIMIT_MB']}>
          <p>
            {megabytes(data.files.used)} of {megabytes(data.files.limit)} MB used by streamers' documents.
          </p>
          {data.files.used > data.files.limit * 0.9 && (
            <p className="tone-error">Almost full. Delete documents you no longer need, or raise the limit.</p>
          )}
        </Connection>
        <Connection icon={CalendarCheck} name="Booking and forms">
          <p>
            Cal.com or your form tool can mark streamers completed. Each campaign has its own address, under Details on
            the{' '}
            <Link className="link" to="/campaigns">
              campaign page
            </Link>
            .
          </p>
        </Connection>
      </ul>
    </>
  );
}
