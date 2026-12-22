import type { Sequence } from '@agentry/shared';
import { Sparkles } from 'lucide-react';
import Button from '../ui/Button';
import { DRAG_TYPE } from './Canvas';
import { type StepKind, stepKinds } from './stepTypes';

interface StepLibraryProps {
  draft: Sequence;
  onAdd: (kind: StepKind) => void;
  onDraft: () => void;
  canDrag: boolean;
}

const groups = Map.groupBy(stepKinds, (k) => k.group);

export default function StepLibrary({ draft, onAdd, onDraft, canDrag }: StepLibraryProps) {
  const hasTrigger = draft.steps.some((s) => s.type === 'trigger');
  return (
    <div className="library">
      <Button size="sm" icon={Sparkles} onClick={onDraft}>
        Draft with AI
      </Button>
      <p className="note">
        {canDrag
          ? 'Click to add after the selected step, or drag onto the canvas.'
          : 'New steps go after the selected step.'}
      </p>
      {[...groups].map(([group, kinds]) => (
        <section key={group} aria-label={group}>
          <h3 className="note">{group}</h3>
          <ul>
            {kinds.map((kind) => {
              const { key, label, hint, icon: Icon } = kind;
              // One way in keeps it clear where everybody starts.
              const used = key === 'trigger' && hasTrigger;
              return (
                <li key={key}>
                  <button
                    type="button"
                    className="library-item"
                    disabled={used}
                    draggable={canDrag && !used}
                    onDragStart={(e) => {
                      e.dataTransfer.setData(DRAG_TYPE, key);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    onClick={() => onAdd(kind)}
                  >
                    <Icon size={16} aria-hidden />
                    <span>
                      {label}
                      <span className="note">{used ? 'Already in this workflow' : hint}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
