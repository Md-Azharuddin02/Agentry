import type { Sequence, Step, WorkflowDetail } from '@agentry/shared';
import {
  arrange,
  connect,
  findProblems,
  insertAfter,
  newStep,
  openInEditor,
  type Scenario,
  simulate,
} from '@agentry/shared/workflow';
import { ReactFlowProvider, useReactFlow } from '@xyflow/react';
import {
  AlignCenterHorizontal,
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  FlaskConical,
  Pencil,
  Plus,
  Send,
  Undo2,
  Unplug,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMediaQuery } from '../../lib/useMediaQuery';
import Badge from '../ui/Badge';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import Modal from '../ui/Modal';
import { useToast } from '../ui/Toast';
import Tooltip from '../ui/Tooltip';
import Canvas, { showAll } from './Canvas';
import DraftDialog from './DraftDialog';
import Inspector from './Inspector';
import StepLibrary from './StepLibrary';
import { kindOf, type StepKind, stepKinds } from './stepTypes';
import TestPanel from './TestPanel';
import { useDraft } from './useDraft';
import '@xyflow/react/dist/base.css';
import './workflow.css';

const saveText = {
  saved: 'All changes saved',
  unsaved: 'Saving…',
  saving: 'Saving…',
  error: 'Not saved',
  conflict: 'Not saved',
};

function Editor({ loaded }: { loaded: WorkflowDetail }) {
  const { detail, draft, edit, undo, canUndo, state, error, save, loadTheirs, publish } = useDraft(loaded);
  const flow = useReactFlow();
  const toast = useToast();
  const narrow = useMediaQuery('(max-width: 1023px)');
  const header = useRef<HTMLElement>(null);
  // An empty workflow starts with its trigger selected, so the first step added connects to it.
  const [selected, setSelected] = useState<string | null>(
    draft.steps.length === 1 ? (draft.steps[0]?.id ?? null) : null,
  );
  const [scenario, setScenario] = useState<Scenario>();
  // On small screens the side panels open as dialogs.
  const [sheet, setSheet] = useState<'library' | 'panel'>();
  const [dialog, setDialog] = useState<'publish' | 'ai'>();

  const problems = useMemo(() => findProblems(draft), [draft]);
  const visits = useMemo(() => (scenario ? simulate(draft, scenario) : undefined), [draft, scenario]);
  const path = useMemo(() => visits?.flatMap((v) => [v.step.id, `${v.step.id}:${v.way}`]), [visits]);
  const step = draft.steps.find((s) => s.id === selected);
  const [fromId, way] = selected?.split(':') ?? [];
  const upToDate = Boolean(detail.published_at) && !detail.has_changes && state === 'saved';

  const select = (id: string | null) => {
    setSelected(id);
    if (id) setScenario(undefined);
  };
  const reveal = (target: Step | undefined) => {
    if (!target?.position) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const { x, y } = target.position;
    flow.setCenter(x, y + 50, { zoom: flow.getZoom(), duration: still ? 0 : 200 });
  };

  const add = (kind: StepKind, position?: Step['position']) => {
    const added = newStep(draft, kind.blank);
    const next = position
      ? { steps: [...draft.steps, { ...added, position }] }
      : insertAfter(draft, added, step?.id ?? null);
    edit(() => next);
    select(added.id);
    if (!position) reveal(next.steps.find((s) => s.id === added.id));
    setSheet(narrow ? 'panel' : undefined);
  };
  /** Replaces the whole layout, then brings it into view once it is drawn. */
  const relayout = (next: Sequence) => {
    edit(() => next);
    requestAnimationFrame(() => showAll(flow, next));
  };
  const startPublish = () => {
    if (problems.length === 0) return setDialog('publish');
    setSelected(null);
    setScenario(undefined);
    setSheet('panel');
    toast(`Finish ${problems.length === 1 ? '1 item' : `${problems.length} items`} before publishing`, 'info');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, select, dialog');
      if (typing || e.shiftKey || e.key !== 'z' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    document.title = `${loaded.name} workflow · Agentry`;
  }, [loaded.name]);

  const library = <StepLibrary draft={draft} canDrag={!narrow} onAdd={add} onDraft={() => setDialog('ai')} />;
  const closePanel = () => {
    setSheet(undefined);
    header.current?.focus();
  };
  const panel =
    scenario && visits
      ? {
          title: 'Test workflow',
          body: (
            <TestPanel
              campaign={detail.name}
              goalLink={detail.goal_link}
              scenario={scenario}
              onScenario={setScenario}
              visits={visits}
            />
          ),
        }
      : step
        ? {
            title: kindOf(step).label,
            body: (
              <Inspector
                key={step.id}
                draft={draft}
                step={step}
                problems={problems}
                edit={edit}
                onDeleted={() => {
                  select(null);
                  closePanel();
                }}
              />
            ),
          }
        : fromId && way
          ? {
              title: 'Connection',
              body: (
                <div className="form">
                  <p className="muted">Removing a connection keeps both steps.</p>
                  <div>
                    <Button
                      size="sm"
                      icon={Unplug}
                      onClick={() => {
                        edit((seq) => connect(seq, fromId, way, undefined));
                        select(null);
                        closePanel();
                      }}
                    >
                      Remove connection
                    </Button>
                  </div>
                </div>
              ),
            }
          : {
              title: 'Checklist',
              body: problems.length ? (
                <ul className="problems">
                  {problems.map((p) => {
                    const at = draft.steps.find((s) => s.id === p.stepId);
                    const text = (
                      <>
                        <CircleAlert size={16} aria-hidden className="tone-warning" />
                        <span>
                          {p.message}
                          {at && <span className="note">{kindOf(at).label}</span>}
                        </span>
                      </>
                    );
                    return (
                      <li key={`${p.stepId} ${p.message}`}>
                        {at ? (
                          <button
                            type="button"
                            className="library-item"
                            onClick={() => {
                              select(at.id);
                              reveal(at);
                            }}
                          >
                            {text}
                          </button>
                        ) : (
                          <div className="library-item">{text}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="todo">
                  <CircleCheck size={16} aria-hidden className="tone-success" />
                  <div>
                    <h3>{upToDate ? 'Published' : 'Ready to publish'}</h3>
                    <p className="muted">Select a step to change it, or test the workflow to see what streamers get.</p>
                  </div>
                </div>
              ),
            };

  return (
    <div className="editor">
      <header className="editor-head" ref={header} tabIndex={-1}>
        <Link className="btn btn-ghost btn-icon" to="/workflows" aria-label="Back to workflows">
          <ArrowLeft size={16} aria-hidden />
        </Link>
        <div className="editor-name">
          <h1 className="truncate">{detail.name}</h1>
          <p className="note" role="status">
            {saveText[state]}
          </p>
        </div>
        <Badge tone={upToDate ? 'success' : detail.published_at ? 'warning' : 'neutral'}>
          {upToDate ? 'Published' : detail.published_at ? 'Unpublished changes' : 'Not published'}
        </Badge>
        <div className="editor-actions">
          <Tooltip label="Undo">
            <Button variant="ghost" icon={Undo2} aria-label="Undo" disabled={!canUndo} onClick={undo} />
          </Tooltip>
          <Tooltip label="Tidy up layout">
            <Button
              variant="ghost"
              icon={AlignCenterHorizontal}
              aria-label="Tidy up layout"
              onClick={() => relayout(arrange(draft))}
            />
          </Tooltip>
          <Button
            icon={FlaskConical}
            aria-pressed={Boolean(scenario)}
            onClick={() => {
              setSelected(null);
              setScenario(
                scenario ? undefined : { reply: 'no_reply', goalDone: false, hasDiscord: true, hasEmail: true },
              );
              setSheet(scenario ? undefined : 'panel');
            }}
          >
            Test
          </Button>
          <Button variant="primary" icon={Send} disabled={upToDate} onClick={startPublish}>
            Publish
          </Button>
        </div>
      </header>
      {state === 'error' && (
        <div className="editor-error" role="alert">
          <CircleAlert size={16} aria-hidden className="tone-error" />
          <span>Your latest changes aren't saved. {error}</span>
          <Button size="sm" onClick={() => save()}>
            Try again
          </Button>
        </div>
      )}
      {state === 'conflict' && (
        <div className="editor-error" role="alert">
          <CircleAlert size={16} aria-hidden className="tone-error" />
          <span>{error} Your latest changes aren't saved.</span>
          <Button size="sm" onClick={loadTheirs}>
            Load their version
          </Button>
          <Button size="sm" onClick={() => save(true)}>
            Replace it with mine
          </Button>
        </div>
      )}
      <main className="editor-body" id="main">
        {!narrow && (
          <aside className="editor-side" aria-label="Step library">
            <h2 className="panel-title">Add a step</h2>
            {library}
          </aside>
        )}
        <Canvas
          draft={draft}
          problems={problems}
          selected={selected}
          onSelect={select}
          onOpen={() => setSheet('panel')}
          edit={edit}
          onDropStep={(key, position) => {
            const kind = stepKinds.find((k) => k.key === key);
            if (kind) add(kind, position);
          }}
          path={path}
        />
        {!narrow && (
          <aside className="editor-side editor-inspector" aria-label="Configuration">
            <div className="section-head">
              <h2 className="panel-title">{panel.title}</h2>
              {(scenario || selected) && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={X}
                  aria-label={`Close ${panel.title.toLowerCase()}`}
                  onClick={() => {
                    setSelected(null);
                    setScenario(undefined);
                  }}
                />
              )}
            </div>
            {panel.body}
          </aside>
        )}
      </main>
      {narrow && (
        <div className="editor-bar">
          <Button icon={Plus} onClick={() => setSheet('library')}>
            Add step
          </Button>
          <Button icon={Pencil} onClick={() => setSheet('panel')}>
            {scenario ? 'Test details' : step ? 'Edit step' : selected ? 'Edit connection' : 'Checklist'}
          </Button>
        </div>
      )}
      {narrow && sheet === 'library' && (
        <Modal title="Add a step" placement="left" onClose={() => setSheet(undefined)}>
          {library}
        </Modal>
      )}
      {narrow && sheet === 'panel' && (
        <Modal
          title={panel.title}
          onClose={() => setSheet(undefined)}
          footer={
            <Button variant="primary" onClick={() => setSheet(undefined)}>
              Done
            </Button>
          }
        >
          {panel.body}
        </Modal>
      )}
      {dialog === 'ai' && (
        <DraftDialog
          campaignId={detail.campaign_id}
          onClose={() => setDialog(undefined)}
          onDraft={(next) => {
            relayout(openInEditor(next));
            select(null);
            setSheet(undefined);
            toast('Draft ready. Check each message before publishing.');
          }}
        />
      )}
      {dialog === 'publish' && (
        <ConfirmDialog
          title="Publish this workflow?"
          confirmLabel="Publish"
          icon={Send}
          variant="primary"
          onClose={() => setDialog(undefined)}
          onConfirm={async () => {
            await publish();
            toast('Workflow published');
          }}
        >
          {detail.campaign_status === 'active'
            ? 'This campaign is running, so the new version takes effect right away.'
            : 'Nothing is sent until you launch the campaign.'}
          {detail.in_progress > 0 &&
            ` ${detail.in_progress} ${detail.in_progress === 1 ? 'streamer is' : 'streamers are'} part-way through. They continue on the new version, and anyone on a step you deleted pauses for a person.`}
        </ConfirmDialog>
      )}
    </div>
  );
}

export default function WorkflowEditor({ loaded }: { loaded: WorkflowDetail }) {
  return (
    <ReactFlowProvider>
      <Editor loaded={loaded} />
    </ReactFlowProvider>
  );
}
