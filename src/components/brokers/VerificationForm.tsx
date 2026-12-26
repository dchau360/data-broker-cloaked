import { CircleCheck } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import type { DataBroker } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { BUSY, useActions } from '../../context/useActions';
import { Button } from '../ui/Button';
import { Field, Input } from '../ui/Fields';

/** Records that the user finished a broker's manual step. */
export function VerificationForm({ broker, secondaryAction }: { broker: DataBroker; secondaryAction?: ReactNode }) {
  const { isBusy } = useApp();
  const { completeVerification } = useActions();
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void completeVerification(broker, {
      confirmationCode: code.trim() || undefined,
      note: note.trim() || undefined,
    });
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Confirmation code (optional)">
          <Input value={code} maxLength={100} onChange={(e) => setCode(e.target.value)} placeholder="e.g. 4821" />
        </Field>
        <Field label="Note (optional)">
          <Input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Reference or reminder" />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        {secondaryAction}
        <Button type="submit" variant="primary" icon={CircleCheck} busy={isBusy(BUSY.broker(broker.id))}>
          Complete Verification
        </Button>
      </div>
    </form>
  );
}

/** Numbered steps to tick off while working through them; progress is not saved. */
export function VerificationSteps({ steps }: { steps: string[] }) {
  const [done, setDone] = useState<ReadonlySet<number>>(new Set());
  const toggle = (index: number) =>
    setDone((current) => {
      const next = new Set(current);
      if (!next.delete(index)) next.add(index);
      return next;
    });

  return (
    <ol className="space-y-1">
      {steps.map((step, index) => {
        const isDone = done.has(index);
        return (
          <li key={step}>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-white/4">
              <input type="checkbox" checked={isDone} onChange={() => toggle(index)} className="peer sr-only" />
              <span
                className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums ring-1 ring-inset peer-focus-visible:ring-2 peer-focus-visible:ring-accent ${
                  isDone ? 'bg-protected/20 text-protected ring-protected/40' : 'bg-white/5 text-muted ring-line-strong'
                }`}
              >
                {isDone ? '✓' : index + 1}
              </span>
              <span className={`pt-px leading-snug ${isDone ? 'text-faint line-through' : 'text-ink'}`}>{step}</span>
            </label>
          </li>
        );
      })}
    </ol>
  );
}
