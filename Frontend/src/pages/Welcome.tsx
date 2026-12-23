import type { Call, Portal } from '@agentry/shared';
import { CircleCheck } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { SendDocuments, SignAgreement, SignedAgreement } from '../components/onboarding/Documents';
import OnboardingForm from '../components/onboarding/OnboardingForm';
import LoadState from '../components/ui/LoadState';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';

/** Calendly's own page, inside ours: free times, time zones and the booking are all theirs. */
function BookCall({
  portal,
  email,
  onBooked,
}: {
  portal: Portal;
  email?: string;
  onBooked: (invitee: string) => Promise<void>;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  /** Unknown until Calendly's page has loaded, which can take some seconds. */
  const [height, setHeight] = useState<number>();
  const [problem, setProblem] = useState(false);
  const link = portal.call?.booking_url;
  const book = useEffectEvent((invitee: string) => onBooked(invitee).catch(() => setProblem(true)));

  // Fixed for as long as this shows, so nothing reloads the page they are choosing on.
  const [src] = useState(() => {
    if (!link) return undefined;
    const url = new URL(link);
    // Without these two, Calendly doesn't tell us about the booking.
    url.searchParams.set('embed_domain', window.location.hostname);
    url.searchParams.set('embed_type', 'Inline');
    if (email) url.searchParams.set('email', email);
    return url;
  });

  useEffect(() => {
    const listen = ({ origin, source, data }: MessageEvent) => {
      if (origin !== src?.origin || source !== frame.current?.contentWindow) return;
      if (data?.event === 'calendly.page_height')
        setHeight(Math.max(500, Number.parseInt(data.payload?.height, 10) || 700));
      if (data?.event === 'calendly.event_scheduled') void book(String(data.payload?.invitee?.uri));
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [src]);

  return (
    <>
      <div className="welcome-text">
        <h1>Choose a time for your call</h1>
        <p>
          {portal.submitted_at ? `Thank you, ${portal.first_name}. Your answers are in. ` : `Hi ${portal.first_name}. `}
          {portal.documents.length || portal.agreement ? 'Next' : 'The last step'} is a {portal.call?.minutes}-minute
          call with {portal.organization}.
        </p>
      </div>
      {problem && (
        <p role="alert" className="note">
          Calendly has your booking and will email you the details. We couldn't show it here yet: open this page again
          in a few minutes.
        </p>
      )}
      {src && (
        <>
          {!height && (
            <p className="note" role="status">
              Loading the free times…
            </p>
          )}
          <iframe
            ref={frame}
            className="booking"
            title="Choose a time"
            src={src.href}
            style={{ height: height ?? 700 }}
          />
          <p className="note">
            Times not showing?{' '}
            <a className="link" href={link ?? undefined} target="_blank" rel="noopener noreferrer">
              Open them on their own page
            </a>
          </p>
        </>
      )}
    </>
  );
}

const callDay = new Intl.DateTimeFormat('en', { dateStyle: 'full' });
const callHour = new Intl.DateTimeFormat('en', { timeStyle: 'short' });

/** `more`: there are steps left above this. */
function Booked({ portal, call, more }: { portal: Portal; call: Call; more: boolean }) {
  const start = new Date(call.starts_at);
  const over = Date.parse(call.ends_at) < Date.now();
  if (over && more) return null;
  const Heading = more ? 'h2' : 'h1';
  return (
    <div className="panel panel-body">
      <div className="welcome-done" role="status">
        <CircleCheck size={28} aria-hidden className="tone-success" />
        <Heading>{over ? `Thank you, ${portal.first_name}` : 'Your call is booked'}</Heading>
        {over ? (
          <p>You have finished every step.</p>
        ) : (
          <>
            <p className="welcome-when">
              {callDay.format(start)} at {callHour.format(start)}
            </p>
            <p className="note">Shown in your time zone, {Intl.DateTimeFormat().resolvedOptions().timeZone}.</p>
            <p>The details are in the email from Calendly.{more ? '' : ' There is nothing more to do here.'}</p>
            <div className="row-actions">
              <a className="btn btn-secondary" href={call.reschedule_url} target="_blank" rel="noopener noreferrer">
                Change the time
              </a>
              <a className="btn btn-secondary" href={call.cancel_url} target="_blank" rel="noopener noreferrer">
                Cancel the call
              </a>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** The page behind a streamer's private link. No account: the token in the address is the key. */
export default function Welcome() {
  const { token = '' } = useParams();
  const path = `/portal/${encodeURIComponent(token)}`;
  const { data: portal, error, reload, retry } = useApi<Portal>(path);
  const [email, setEmail] = useState<string>();

  useEffect(() => {
    document.title = portal ? `${portal.title} · ${portal.organization}` : 'Welcome';
  }, [portal]);

  if (!portal)
    return (
      <main className="welcome">
        <LoadState what="this page" error={error} onRetry={retry} />
      </main>
    );
  const { call } = portal;
  const formDone = Boolean(portal.submitted_at) || !portal.fields.length;
  const toSend = portal.documents.some((d) => d.required && !d.sent);
  const toSign = Boolean(portal.agreement && !portal.agreement.signed);
  return (
    <main className="welcome">
      <span className="brand">
        <span className="brand-mark" aria-hidden>
          {[...portal.organization][0]?.toUpperCase()}
        </span>
        {portal.organization}
      </span>
      {formDone && call && !call.booked ? (
        <BookCall
          portal={portal}
          email={email}
          onBooked={async (invitee) => {
            await api(`${path}/call`, { method: 'POST', body: { invitee } });
            await reload();
          }}
        />
      ) : formDone && toSend ? (
        <SendDocuments portal={portal} path={path} onDone={reload} />
      ) : formDone && toSign ? (
        <SignAgreement portal={portal} path={path} onDone={reload} />
      ) : formDone && call?.booked ? null : formDone ? (
        <div className="panel panel-body">
          <div className="welcome-done" role="status">
            <CircleCheck size={28} aria-hidden className="tone-success" />
            <h1>Thank you, {portal.first_name}</h1>
            <p>{portal.organization} has everything it needs. There is nothing more to do here.</p>
          </div>
        </div>
      ) : (
        <>
          <div className="welcome-text">
            <h1>{portal.title}</h1>
            <p>Hi {portal.first_name},</p>
            {portal.intro && <p>{portal.intro}</p>}
          </div>
          <div className="panel panel-body">
            <OnboardingForm
              fields={portal.fields}
              submitLabel={call ? 'Next: choose a time' : toSend || toSign ? 'Send and continue' : 'Send'}
              onSubmit={async (answers) => {
                try {
                  await api(`${path}/form`, { method: 'POST', body: { answers } });
                  // Saves typing it again for the call.
                  const field = portal.fields.find((f) => f.type === 'email');
                  setEmail(field && String(answers[field.id] ?? ''));
                  await reload();
                } catch (e) {
                  // The questions may have changed while this page was open.
                  reload();
                  throw e;
                }
              }}
            />
          </div>
          <p className="note">
            Only the team at {portal.organization} can see your answers. This link is just for you.
          </p>
        </>
      )}
      {call?.booked && <Booked portal={portal} call={call.booked} more={!formDone || toSend || toSign} />}
      <SignedAgreement portal={portal} path={path} />
    </main>
  );
}
