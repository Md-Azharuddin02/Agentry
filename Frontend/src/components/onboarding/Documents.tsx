import type { Portal } from '@agentry/shared';
import { CONSENT, MAX_FILE_MB, nameProblem } from '@agentry/shared/onboarding';
import { CircleAlert, Download } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { api, download } from '../../lib/api';
import { errorMessage, useAction } from '../../lib/useApi';
import Button from '../ui/Button';
import Input from '../ui/Input';
import { fullTime } from '../ui/Time';

interface StepFormProps {
  submitLabel: string;
  /** Throw to show a message above the button. */
  onSubmit: () => Promise<void>;
  children: ReactNode;
}
function StepForm({ submitLabel, onSubmit, children }: StepFormProps) {
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem(undefined);
    await onSubmit().catch((err) => setProblem(errorMessage(err)));
    setBusy(false);
  };
  return (
    <form className="panel panel-body onboarding-form" onSubmit={submit} noValidate>
      {children}
      {problem && (
        <p role="alert" className="inline-error">
          <CircleAlert size={16} aria-hidden />
          {problem}
        </p>
      )}
      <Button type="submit" variant="primary" loading={busy}>
        {submitLabel}
      </Button>
    </form>
  );
}

interface StepProps {
  portal: Portal;
  /** This streamer's address in the API. */
  path: string;
  onDone: () => Promise<void> | void;
}

export function SendDocuments({ portal, path, onDone }: StepProps) {
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const waiting = portal.documents.filter((d) => !d.sent);

  const send = async () => {
    const found: Record<string, string> = {};
    for (const { id, required } of waiting) {
      const file = files[id];
      if (!file && required) found[id] = 'Choose a file.';
      if (file && file.size > MAX_FILE_MB * 1024 * 1024) found[id] = `Choose a file smaller than ${MAX_FILE_MB} MB.`;
    }
    setErrors(found);
    if (Object.keys(found).length) throw new Error('Some documents need another look.');
    try {
      // The optional ones first: the page moves on once the required ones are in.
      for (const { id } of waiting.toSorted((a, b) => Number(a.required) - Number(b.required))) {
        const file = files[id];
        if (!file) continue;
        await api(`${path}/documents/${encodeURIComponent(id)}`, { method: 'PUT', body: file }).catch((e) => {
          setErrors({ [id]: errorMessage(e) });
          throw new Error("Not everything was sent. What we have is saved, so you don't need to send it again.");
        });
      }
    } finally {
      await onDone();
    }
  };

  return (
    <>
      <div className="welcome-text">
        <h1>Send your documents</h1>
        <p>
          PDF, JPG or PNG, up to {MAX_FILE_MB} MB each. A clear photo is fine. Only the team at {portal.organization}{' '}
          can open them.
        </p>
      </div>
      <StepForm submitLabel="Send documents" onSubmit={send}>
        {portal.documents.map(({ id, label, required, sent }) =>
          sent ? (
            <p key={id} className="note">
              {label}: received
            </p>
          ) : (
            <Input
              key={id}
              label={required ? label : `${label} (optional)`}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              error={errors[id]}
              onChange={(e) => {
                setFiles({ ...files, [id]: e.target.files?.[0] });
                setErrors(({ [id]: _fixed, ...rest }) => rest);
              }}
            />
          ),
        )}
      </StepForm>
    </>
  );
}

export function SignAgreement({ portal, path, onDone }: StepProps) {
  const [name, setName] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string>();
  const { agreement } = portal;
  if (!agreement) return null;

  const sign = async () => {
    const problem = nameProblem(name);
    setError(problem);
    if (!agreed) throw new Error('Tick the box if you agree.');
    if (problem) throw new Error(problem);
    try {
      await api(`${path}/agreement`, { method: 'POST', body: { version: agreement.version, name, agreed } });
    } finally {
      // Also when refused: the text may have changed, and they must read the new one.
      await onDone();
    }
  };

  return (
    <>
      <div className="welcome-text">
        <h1>{agreement.title}</h1>
        <p>Read this agreement with {portal.organization}, then sign below.</p>
      </div>
      <div className="panel panel-body">
        <p className="message-text">{agreement.text}</p>
      </div>
      <StepForm submitLabel="Sign agreement" onSubmit={sign}>
        <label className="check-line">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          {CONSENT}
        </label>
        <Input
          label="Your full name"
          autoComplete="name"
          maxLength={120}
          hint="We also keep the time, your IP address and your browser as proof of signing."
          error={error}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(undefined);
          }}
        />
      </StepForm>
    </>
  );
}

/** Their own copy, for as long as the link works. */
export function SignedAgreement({ portal, path }: Omit<StepProps, 'onDone'>) {
  const { busy, run } = useAction();
  const { agreement } = portal;
  if (!agreement?.signed) return null;
  return (
    <div className="panel panel-body">
      <h2 className="panel-title">{agreement.title}</h2>
      <p>
        Signed by {agreement.signed.name} on {fullTime(agreement.signed.at)}. Keep a copy for yourself.
      </p>
      <div>
        <Button
          icon={Download}
          loading={busy}
          onClick={() => run(() => download(`${path}/agreement`, 'Signed agreement.txt'), 'Copy downloaded')}
        >
          Download my copy
        </Button>
      </div>
    </div>
  );
}
