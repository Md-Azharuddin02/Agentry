import type { Agreement, CallType, DocumentField, FieldType, FormField, OnboardingSetup } from '@agentry/shared';
import { fieldTypes, hasOptions, MAX_AGREEMENT, MAX_DOCUMENTS, setupProblems } from '@agentry/shared/onboarding';
import { ArrowDown, ArrowUp, CircleAlert, Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/useApi';
import OnboardingForm from '../onboarding/OnboardingForm';
import Button from '../ui/Button';
import FormDialog from '../ui/FormDialog';
import Input, { Textarea } from '../ui/Input';
import LoadState from '../ui/LoadState';
import Modal from '../ui/Modal';
import Select from '../ui/Select';
import UnsavedChanges from '../ui/UnsavedChanges';

interface QuestionDialogProps {
  field: FormField;
  isNew: boolean;
  onSave: (field: FormField) => void;
  onClose: () => void;
}

function QuestionDialog({ field, isNew, onSave, onClose }: QuestionDialogProps) {
  const [form, setForm] = useState({ ...field, choices: field.options?.join('\n') ?? '' });
  return (
    <FormDialog
      title={isNew ? 'Add question' : 'Edit question'}
      submitLabel={isNew ? 'Add question' : 'Done'}
      onClose={onClose}
      onSubmit={async () => {
        const { choices, ...rest } = form;
        const list = choices
          .split('\n')
          .map((o) => o.trim())
          .filter(Boolean);
        const next: FormField = {
          ...rest,
          label: rest.label.trim(),
          hint: rest.hint?.trim() || undefined,
          options: hasOptions(rest.type) ? list : undefined,
        };
        const [problem] = setupProblems({ enabled: true, title: 'x', intro: '', fields: [next] });
        if (problem) throw new Error(problem);
        onSave(next);
      }}
    >
      <Input
        label="Question"
        maxLength={200}
        value={form.label}
        onChange={(e) => setForm({ ...form, label: e.target.value })}
      />
      <Select
        label="Kind of answer"
        value={form.type}
        onChange={(e) => setForm({ ...form, type: e.target.value as FieldType })}
      >
        {Object.entries(fieldTypes).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
      {hasOptions(form.type) && (
        <Textarea
          label="Choices"
          hint="One on each line."
          rows={5}
          value={form.choices}
          onChange={(e) => setForm({ ...form, choices: e.target.value })}
        />
      )}
      <Input
        label="Hint (optional)"
        maxLength={300}
        hint="Shown under the question, like this."
        value={form.hint ?? ''}
        onChange={(e) => setForm({ ...form, hint: e.target.value })}
      />
      <label className="check-line">
        <input
          type="checkbox"
          checked={form.required}
          onChange={(e) => setForm({ ...form, required: e.target.checked })}
        />
        They must answer this
      </label>
    </FormDialog>
  );
}

/** Which Calendly meeting to offer. A saved one stays in the list even when Calendly can't be reached. */
function CallPicker({ value, onChange }: { value?: CallType; onChange: (call?: CallType) => void }) {
  const { data, error } = useApi<CallType[]>('/calendly/event-types');
  const list = data ?? [];
  const options = value && !list.some((t) => t.id === value.id) ? [value, ...list] : list;
  return (
    <section className="panel panel-body">
      <h2 className="panel-title">Call</h2>
      <Select
        label="Meeting they book after the form"
        value={value?.id ?? ''}
        onChange={(e) => onChange(options.find((t) => t.id === e.target.value))}
      >
        <option value="">No call</option>
        {options.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} ({t.minutes} min)
          </option>
        ))}
      </Select>
      {error ? (
        <p className="note">
          {error} See{' '}
          <Link className="link" to="/settings/connections">
            Connections
          </Link>
          .
        </p>
      ) : (
        <p className="note">
          Times, hosts and the join link are set in Calendly. Agentry reminds both sides a day and an hour before.
        </p>
      )}
    </section>
  );
}

interface PartProps {
  setup: OnboardingSetup;
  onChange: (setup: OnboardingSetup) => void;
}

function DocumentList({ setup, onChange }: PartProps) {
  const documents = setup.documents ?? [];
  const set = (next: DocumentField[]) => onChange({ ...setup, documents: next.length ? next : undefined });
  const edit = (id: string, change: Partial<DocumentField>) =>
    set(documents.map((d) => (d.id === id ? { ...d, ...change } : d)));
  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Documents ({documents.length})</h2>
        <Button
          size="sm"
          icon={Plus}
          disabled={documents.length >= MAX_DOCUMENTS}
          // A new id each time: an old one could belong to a file already sent.
          onClick={() => set([...documents, { id: `d${Date.now()}`, label: '', required: true }])}
        >
          Add document
        </Button>
      </div>
      {documents.length === 0 && (
        <p className="panel-body muted">None. Add what streamers must send, such as a photo ID or a tax form.</p>
      )}
      <ul className="rows">
        {documents.map((d, i) => (
          <li key={d.id}>
            <div>
              <Input
                label={`Document ${i + 1}`}
                hideLabel
                placeholder="For example, photo ID"
                maxLength={200}
                value={d.label}
                onChange={(e) => edit(d.id, { label: e.target.value })}
              />
              <label className="check-line">
                <input
                  type="checkbox"
                  checked={d.required}
                  onChange={(e) => edit(d.id, { required: e.target.checked })}
                />
                They must send this
              </label>
            </div>
            <div className="row-actions">
              <Button
                size="sm"
                variant="ghost"
                icon={Trash2}
                aria-label={`Remove: ${d.label || `document ${i + 1}`}`}
                onClick={() => set(documents.filter((x) => x.id !== d.id))}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AgreementText({ setup, onChange }: PartProps) {
  const { title = '', text = '' } = setup.agreement ?? {};
  const set = (next: Agreement) => onChange({ ...setup, agreement: next.title || next.text ? next : undefined });
  return (
    <section className="panel panel-body">
      <h2 className="panel-title">Agreement</h2>
      <Input
        label="Title"
        maxLength={200}
        placeholder="For example, Talent agreement"
        value={title}
        onChange={(e) => set({ title: e.target.value, text })}
      />
      <Textarea
        label="Text"
        rows={8}
        maxLength={MAX_AGREEMENT}
        hint="Leave both empty for no agreement. Changes only affect people who haven't signed yet."
        value={text}
        onChange={(e) => set({ title, text: e.target.value })}
      />
      <p className="note">
        Streamers tick a box and type their name. Agentry keeps the exact text, time, IP address and browser, but
        doesn't check who they are. Ask a lawyer if this is enough for your contracts.
      </p>
    </section>
  );
}

function SetupForm({ campaignId, saved }: { campaignId: number; saved: OnboardingSetup }) {
  const [last, setLast] = useState(saved);
  const [setup, setSetup] = useState(saved);
  const [editing, setEditing] = useState<{ field: FormField; isNew: boolean }>();
  const [previewing, setPreviewing] = useState(false);
  const { busy, run } = useAction();
  const { fields } = setup;
  const problems = setupProblems(setup);
  const changed = JSON.stringify(setup) !== JSON.stringify(last);
  const setFields = (next: FormField[]) => setSetup({ ...setup, fields: next });
  const move = (from: number, to: number) => {
    const next = [...fields];
    next.splice(to, 0, ...next.splice(from, 1));
    setFields(next);
  };
  const nextId = () => `f${Math.max(0, ...fields.map((f) => Number(f.id.match(/^f(\d+)$/)?.[1] ?? 0))) + 1}`;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (problems.length) return;
    run(async () => {
      const next = await api<OnboardingSetup>(`/campaigns/${campaignId}/onboarding`, { method: 'PUT', body: setup });
      setLast(next);
      setSetup(next);
    }, 'Onboarding saved');
  };

  return (
    <>
      <UnsavedChanges when={changed} />
      <form className="split" onSubmit={submit} noValidate>
        <div className="stack">
          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Questions ({fields.length})</h2>
              <Button
                size="sm"
                icon={Plus}
                onClick={() =>
                  setEditing({ field: { id: nextId(), type: 'text', label: '', required: true }, isNew: true })
                }
              >
                Add question
              </Button>
            </div>
            {fields.length === 0 && <p className="panel-body muted">No questions yet.</p>}
            <ol className="rows">
              {fields.map((f, i) => (
                <li key={f.id}>
                  <div>
                    <p>{f.label}</p>
                    <p className="note">
                      {fieldTypes[f.type]}
                      {f.required ? '' : ' · Optional'}
                    </p>
                  </div>
                  <div className="row-actions">
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={ArrowUp}
                      disabled={i === 0}
                      aria-label={`Move up: ${f.label}`}
                      onClick={() => move(i, i - 1)}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={ArrowDown}
                      disabled={i === fields.length - 1}
                      aria-label={`Move down: ${f.label}`}
                      onClick={() => move(i, i + 1)}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Pencil}
                      aria-label={`Edit: ${f.label}`}
                      onClick={() => setEditing({ field: f, isNew: false })}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Trash2}
                      aria-label={`Remove: ${f.label}`}
                      onClick={() => setFields(fields.filter((x) => x !== f))}
                    />
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <DocumentList setup={setup} onChange={setSetup} />
          <AgreementText setup={setup} onChange={setSetup} />
        </div>
        <div className="stack">
          <section className="panel panel-body">
            <label className="check-line">
              <input
                type="checkbox"
                checked={setup.enabled}
                onChange={(e) => setSetup({ ...setup, enabled: e.target.checked })}
              />
              Use onboarding in this campaign
            </label>
            <Input
              label="Page title"
              maxLength={120}
              value={setup.title}
              onChange={(e) => setSetup({ ...setup, title: e.target.value })}
            />
            <Textarea
              label="Welcome text"
              maxLength={2000}
              rows={4}
              hint="Streamers see this above the questions."
              value={setup.intro}
              onChange={(e) => setSetup({ ...setup, intro: e.target.value })}
            />
            {problems.map((p) => (
              <p key={p} className="inline-error">
                <CircleAlert size={16} aria-hidden />
                {p}
              </p>
            ))}
            <div className="row-actions">
              <Button type="submit" variant="primary" loading={busy} disabled={problems.length > 0}>
                Save changes
              </Button>
              <Button icon={Eye} onClick={() => setPreviewing(true)}>
                Preview
              </Button>
              {changed && <span className="note">Not saved yet</span>}
            </div>
          </section>
          <CallPicker value={setup.call} onChange={(call) => setSetup({ ...setup, call })} />
          <section className="panel panel-body">
            <h2 className="panel-title">Send it to streamers</h2>
            <p>
              In the{' '}
              <Link className="link" to={`/workflows/${campaignId}`}>
                workflow
              </Link>
              , add a message and choose Insert detail → Onboarding link. Each streamer gets their own private link,
              which works for 30 days.
            </p>
            <p>Reminders stop once they have finished every part.</p>
          </section>
        </div>
      </form>
      {editing && (
        <QuestionDialog
          field={editing.field}
          isNew={editing.isNew}
          onSave={(next) =>
            setFields(editing.isNew ? [...fields, next] : fields.map((f) => (f.id === next.id ? next : f)))
          }
          onClose={() => setEditing(undefined)}
        />
      )}
      {previewing && (
        <Modal title={setup.title || 'Preview'} onClose={() => setPreviewing(false)}>
          <p className="message-text">{setup.intro}</p>
          {fields.length > 0 && (
            <OnboardingForm fields={fields} submitLabel="Send" onSubmit={() => setPreviewing(false)} />
          )}
          {setup.call && (
            <p className="note">
              Then they pick a time for "{setup.call.name}" ({setup.call.minutes} minutes).
            </p>
          )}
          {setup.documents && <p className="note">Then they send: {setup.documents.map((d) => d.label).join(', ')}.</p>}
          {setup.agreement && (
            <>
              <h3>Then they sign: {setup.agreement.title}</h3>
              <p className="message-text">{setup.agreement.text}</p>
            </>
          )}
        </Modal>
      )}
    </>
  );
}

/** What this campaign asks of its streamers. */
export default function CampaignOnboarding({ campaignId }: { campaignId: number }) {
  const { data, error, retry } = useApi<OnboardingSetup>(`/campaigns/${campaignId}/onboarding`);
  if (!data) return <LoadState what="the onboarding setup" error={error} onRetry={retry} />;
  return <SetupForm campaignId={campaignId} saved={data} />;
}
