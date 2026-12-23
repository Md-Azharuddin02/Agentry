import type { OnboardingDetail, SentDocument } from '@agentry/shared';
import { Copy, Download, Link2, Link2Off, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, download } from '../../lib/api';
import { onboardingStatus } from '../../lib/labels';
import { useAction, useApi } from '../../lib/useApi';
import Badge from '../ui/Badge';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import Input from '../ui/Input';
import LoadState from '../ui/LoadState';
import Modal from '../ui/Modal';
import { fullTime } from '../ui/Time';
import './onboarding.css';

interface OnboardingDialogProps {
  enrollmentId: number;
  name: string;
  onChange: () => void;
  onClose: () => void;
}

const fileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** One streamer's onboarding: their private link and everything they sent. */
export default function OnboardingDialog({ enrollmentId, name, onChange, onClose }: OnboardingDialogProps) {
  const path = `/enrollments/${enrollmentId}/onboarding`;
  const { data, error, reload, retry } = useApi<OnboardingDetail>(path);
  const { busy, run } = useAction();
  const [asking, setAsking] = useState<'replace' | 'off'>();
  const [removing, setRemoving] = useState<SentDocument>();
  const change = async (method: 'POST' | 'DELETE') => {
    await api(`${path}/link`, { method });
    await reload();
    onChange();
  };

  return (
    <Modal title={`Onboarding: ${name}`} onClose={onClose}>
      {!data ? (
        <LoadState what="this onboarding" error={error} onRetry={retry} />
      ) : (
        <>
          <div className="meta">
            <Badge tone={onboardingStatus[data.status].tone}>{onboardingStatus[data.status].label}</Badge>
            {data.submitted_at && <span>Submitted {fullTime(data.submitted_at)}</span>}
          </div>
          {data.call && (
            <dl className="answers">
              <div>
                <dt>Call</dt>
                <dd>{fullTime(data.call.starts_at)}</dd>
              </div>
              {data.call.place && (
                <div>
                  <dt>Where</dt>
                  <dd>
                    {/^https?:/.test(data.call.place) ? (
                      <a className="link" href={data.call.place} target="_blank" rel="noopener noreferrer">
                        {data.call.place}
                      </a>
                    ) : (
                      data.call.place
                    )}
                  </dd>
                </div>
              )}
            </dl>
          )}
          {data.call && data.status === 'call_booked' && (
            <div className="row-actions">
              <a
                className="btn btn-secondary btn-sm"
                href={data.call.reschedule_url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Change the time
              </a>
              <a
                className="btn btn-secondary btn-sm"
                href={data.call.cancel_url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Cancel the call
              </a>
            </div>
          )}
          {data.answers && (
            <dl className="answers">
              {data.answers.map(({ id, label, type, value }) => (
                <div key={id}>
                  <dt>{label}</dt>
                  <dd>
                    {type === 'link' ? (
                      <a className="link" href={String(value)} target="_blank" rel="noopener noreferrer">
                        {value}
                      </a>
                    ) : Array.isArray(value) ? (
                      value.join(', ')
                    ) : type === 'number' ? (
                      Number(value).toLocaleString('en')
                    ) : (
                      value
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {data.documents.length > 0 && (
            <ul className="rows documents">
              {data.documents.map((d) => (
                <li key={d.id}>
                  <div>
                    <p>{d.label}</p>
                    <p className="note">
                      {d.name}, {fileSize(d.size)}, {fullTime(d.uploaded_at)}
                    </p>
                  </div>
                  <div className="row-actions">
                    <Button
                      size="sm"
                      icon={Download}
                      aria-label={`Download: ${d.label}`}
                      onClick={() => run(() => download(`/documents/${d.id}`, d.name), 'Document downloaded')}
                    />
                    <Button size="sm" icon={Trash2} aria-label={`Delete: ${d.label}`} onClick={() => setRemoving(d)} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          {data.signature && (
            <>
              <dl className="answers">
                <div>
                  <dt>{data.signature.title}</dt>
                  <dd>
                    Signed by {data.signature.name} on {fullTime(data.signature.signed_at)}
                  </dd>
                </div>
              </dl>
              <div>
                <Button
                  size="sm"
                  icon={Download}
                  onClick={() =>
                    run(() => download(`${path}/agreement`, `Agreement - ${name}.txt`), 'Agreement downloaded')
                  }
                >
                  Download signed agreement
                </Button>
              </div>
            </>
          )}
          {data.status === 'completed' ? null : data.link ? (
            <>
              <Input
                label="Private link"
                readOnly
                value={data.link}
                hint={
                  data.expires_at && Date.parse(data.expires_at) < Date.now()
                    ? `Expired ${fullTime(data.expires_at)}. Make a new link to let them in.`
                    : `Only for ${name}. Works until ${fullTime(data.expires_at ?? '')}.`
                }
                onFocus={(e) => e.target.select()}
              />
              <div className="row-actions">
                <Button
                  icon={Copy}
                  onClick={() => run(() => navigator.clipboard.writeText(data.link ?? ''), 'Link copied')}
                >
                  Copy link
                </Button>
                <Button icon={RefreshCw} onClick={() => setAsking('replace')}>
                  New link
                </Button>
                <Button icon={Link2Off} onClick={() => setAsking('off')}>
                  Turn off
                </Button>
              </div>
            </>
          ) : (
            <>
              <p>
                {data.invited_at
                  ? "Their link is turned off, so they can't open the page."
                  : 'They have no link yet. The workflow makes one when it sends a message with the onboarding link, or you can make one now and send it yourself.'}
              </p>
              <div>
                <Button
                  variant="primary"
                  icon={Link2}
                  loading={busy}
                  onClick={() => run(() => change('POST'), 'Link made')}
                >
                  Make link
                </Button>
              </div>
            </>
          )}
        </>
      )}
      {removing && (
        <ConfirmDialog
          title="Delete this document?"
          confirmLabel="Delete document"
          icon={Trash2}
          onConfirm={async () => {
            await api(`/documents/${removing.id}`, { method: 'DELETE' });
            await reload();
            onChange();
          }}
          onClose={() => setRemoving(undefined)}
        >
          "{removing.label}" is deleted for good. If it is required, {name} can send it again with their link.
        </ConfirmDialog>
      )}
      {asking && (
        <ConfirmDialog
          title={asking === 'replace' ? 'Replace the link?' : 'Turn off the link?'}
          confirmLabel={asking === 'replace' ? 'Replace link' : 'Turn off link'}
          icon={asking === 'replace' ? RefreshCw : Link2Off}
          onConfirm={() => change(asking === 'replace' ? 'POST' : 'DELETE')}
          onClose={() => setAsking(undefined)}
        >
          The link {name} has now stops working straight away.
          {asking === 'replace' ? ' Send them the new one.' : ' You can make a new one later.'}
        </ConfirmDialog>
      )}
    </Modal>
  );
}
