import { FlaskConical } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { SPAM_CATEGORIES, type SpamAction, type SpamCategory, type SpamEvent, type SpamKind } from '../../../shared/types';
import { type ToastTone, useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { SPAM_ACTION_STYLES, SPAM_CATEGORY_STYLES } from '../../lib/format';
import { SpamActionBadge } from '../ui/Badges';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Field, Input, SegmentedControl, Select, TextArea } from '../ui/Fields';

const KIND_OPTIONS = [
  { value: 'call' as const, label: 'Call' },
  { value: 'sms' as const, label: 'SMS' },
];
const CATEGORY_OPTIONS = SPAM_CATEGORIES.map((value) => ({ value, label: SPAM_CATEGORY_STYLES[value].label }));
const ACTION_TONES: Record<SpamAction, ToastTone> = { blocked: 'success', screened: 'warning', allowed: 'info' };

export function SpamSimulator({ onEvent }: { onEvent(event: SpamEvent): void }) {
  const { isBusy, runAction, pushToast } = useApp();
  const [kind, setKind] = useState<SpamKind>('call');
  const [category, setCategory] = useState<SpamCategory>('robocall');
  const [fromNumber, setFromNumber] = useState('');
  const [content, setContent] = useState('');
  const [last, setLast] = useState<SpamEvent>();

  const simulate = (submitEvent: FormEvent) => {
    submitEvent.preventDefault();
    void runAction('simulate-spam', async () => {
      const event = await api.simulateSpamEvent({
        kind,
        category,
        fromNumber: fromNumber.trim() || undefined,
        content: content.trim() || undefined,
      });
      setLast(event);
      onEvent(event);
      pushToast({
        tone: ACTION_TONES[event.action],
        title: `${SPAM_ACTION_STYLES[event.action].label}: ${event.kind === 'call' ? 'call' : 'text'} from ${event.callerLabel}`,
        description: event.reason,
      });
    });
  };

  return (
    <Card>
      <CardHeader title="Live spam simulator" subtitle="See what your current settings and rules would do. No real call or text is made." />
      <form onSubmit={simulate} className="space-y-3">
        <div className="flex items-start gap-3">
          <div>
            <span className="mb-1.5 block text-xs font-medium text-muted">Kind</span>
            <SegmentedControl label="Kind" value={kind} options={KIND_OPTIONS} onChange={setKind} />
          </div>
          <div className="flex-1">
            <Field label="Category">
              <Select value={category} options={CATEGORY_OPTIONS} onChange={setCategory} className="w-full" />
            </Field>
          </div>
        </div>
        <Field label="From number (optional)">
          <Input
            type="tel"
            maxLength={32}
            value={fromNumber}
            onChange={(event) => setFromNumber(event.target.value)}
            placeholder="Leave empty for a sample number"
          />
        </Field>
        <Field label={kind === 'call' ? 'Transcript (optional)' : 'Message (optional)'}>
          <TextArea
            rows={2}
            maxLength={1000}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            placeholder="Leave empty for a sample that fits the category"
          />
        </Field>
        <Button type="submit" variant="primary" icon={FlaskConical} busy={isBusy('simulate-spam')} className="w-full">
          Simulate Incoming Event
        </Button>
      </form>
      {last && (
        <div role="status" className="mt-4 flex items-start gap-3 rounded-lg bg-white/3 p-3 ring-1 ring-line ring-inset">
          <SpamActionBadge action={last.action} />
          <p className="min-w-0 text-xs leading-relaxed text-muted">
            <span className="font-medium text-ink">{last.callerLabel}</span> {last.fromNumber}
            <span className="block text-faint">{last.reason}</span>
          </p>
        </div>
      )}
    </Card>
  );
}
