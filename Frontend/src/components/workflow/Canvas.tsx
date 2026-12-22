import type { Sequence, Step } from '@agentry/shared';
import { canConnect, connect, outputs, type Problem, removeStep, updateStep } from '@agentry/shared/workflow';
import {
  Background,
  Controls,
  type Edge,
  type EdgeChangeset,
  MarkerType,
  type NodeChangeset,
  ReactFlow,
  type ReactFlowInstance,
  useReactFlow,
} from '@xyflow/react';
import { type DragEvent, useMemo, useState } from 'react';
import { stepName } from '../../lib/labels';
import StepNode, { type StepNodeType } from './StepNode';

export const DRAG_TYPE = 'application/x-agentry-step';
const nodeTypes = { step: StepNode };
const fitOptions = { maxZoom: 1, padding: '32px' } as const;

/** Shows the whole workflow, or on small screens its start, when the whole would be too small to read. */
export async function showAll(
  flow: Pick<ReactFlowInstance, 'fitView' | 'getZoom' | 'setViewport'>,
  { steps }: Sequence,
) {
  await flow.fitView(fitOptions);
  const start = (steps.find((s) => s.type === 'trigger') ?? steps[0])?.position;
  if (!start || window.innerWidth >= 1024 || flow.getZoom() >= 0.6) return;
  const zoom = 0.85;
  flow.setViewport({ zoom, x: window.innerWidth / 2 - start.x * zoom, y: 24 - start.y * zoom });
}

interface CanvasProps {
  draft: Sequence;
  problems: Problem[];
  /** Id of the selected step or connection. */
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** A click or tap on a step, as opposed to keyboard focus. */
  onOpen: () => void;
  edit: (change: (seq: Sequence) => Sequence, tag?: string) => void;
  onDropStep: (kind: string, position: NonNullable<Step['position']>) => void;
  /** Ids of the steps and connections a test run went through; everything else fades. */
  path?: string[];
}

export default function Canvas({ draft, problems, selected, onSelect, onOpen, edit, onDropStep, path }: CanvasProps) {
  const flow = useReactFlow();
  // React Flow hides a node until it has been measured, so sizes must survive every edit.
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});

  const nodes = useMemo<StepNodeType[]>(
    () =>
      draft.steps.map((step) => {
        const count = problems.filter((p) => p.stepId === step.id).length;
        return {
          id: step.id,
          type: 'step',
          position: step.position ?? { x: 0, y: 0 },
          data: { step, problems: count, path: path && (path.includes(step.id) ? 'on' : 'off') },
          measured: sizes[step.id],
          selected: selected === step.id,
          ariaLabel: `${stepName(step)}${count ? ', not finished' : ''}`,
        };
      }),
    [draft, problems, path, sizes, selected],
  );
  const edges = useMemo<Edge[]>(
    () =>
      draft.steps.flatMap((step) =>
        outputs(step)
          .filter((o) => o.target)
          .map((o) => {
            const id = `${step.id}:${o.id}`;
            return {
              id,
              source: step.id,
              sourceHandle: o.id,
              target: o.target ?? '',
              type: 'smoothstep',
              selected: selected === id,
              markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: 'var(--text-2)' },
              className: path && !path.includes(id) ? 'path-off' : undefined,
              ariaLabel: `Connection from ${stepName(step)}${outputs(step).length > 1 ? `, ${o.label}` : ''}`,
            };
          }),
      ),
    [draft, path, selected],
  );

  const applySelection = (changes: { id: string; selected: boolean }[]) => {
    const on = changes.find((c) => c.selected);
    if (on) onSelect(on.id);
    else if (changes.some((c) => c.id === selected)) onSelect(null);
  };
  const onNodesChange = (changes: NodeChangeset<StepNodeType>) => {
    applySelection(changes.getByType('select'));
    const measured = changes.getByType('dimensions').flatMap((c) => (c.dimensions ? [[c.id, c.dimensions]] : []));
    if (measured.length) setSizes((all) => ({ ...all, ...Object.fromEntries(measured) }));
    for (const { id, position } of changes.getByType('position'))
      if (position) edit((seq) => updateStep(seq, id, (s) => ({ ...s, position })), `move ${id}`);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: drop target only; steps can also be added with a click
    <div
      className="canvas"
      onDragOver={(e: DragEvent) => e.dataTransfer.types.includes(DRAG_TYPE) && e.preventDefault()}
      onDrop={(e: DragEvent) => {
        const kind = e.dataTransfer.getData(DRAG_TYPE);
        if (!kind) return;
        e.preventDefault();
        onDropStep(kind, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
      }}
    >
      <ReactFlow
        aria-label="Workflow canvas"
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        nodeOrigin={[0.5, 0]}
        onNodesChange={onNodesChange}
        onEdgesChange={(changes: EdgeChangeset) => applySelection(changes.getByType('select'))}
        onNodeClick={onOpen}
        onConnect={(c) => edit((seq) => connect(seq, c.source, c.sourceHandle ?? 'next', c.target))}
        isValidConnection={(c) => canConnect(draft, c.source, c.target)}
        // The draft is the source of truth: delete there, as one undoable change.
        onBeforeDelete={async (gone) => {
          // Focus can sit on a different step than the selected one. Never delete something the user isn't on.
          const focused = document.activeElement?.closest<HTMLElement>('.react-flow__node, .react-flow__edge')?.dataset
            .id;
          const targets: { id: string }[] = gone.nodes.length ? gone.nodes : gone.edges;
          if (focused && !targets.some((t) => t.id === focused)) {
            onSelect(focused);
            return false;
          }
          edit((seq) => {
            const cut = gone.edges.reduce((s, e) => connect(s, e.source, e.sourceHandle ?? 'next', undefined), seq);
            return gone.nodes.reduce((s, n) => removeStep(s, n.id), cut);
          });
          onSelect(null);
          return false;
        }}
        deleteKeyCode={['Delete', 'Backspace']}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        connectionRadius={32}
        minZoom={0.25}
        maxZoom={1.5}
        onInit={() => showAll(flow, draft)}
        forceColorMode="light"
      >
        <Background gap={20} />
        <Controls showInteractive={false} fitViewOptions={fitOptions} />
      </ReactFlow>
    </div>
  );
}
