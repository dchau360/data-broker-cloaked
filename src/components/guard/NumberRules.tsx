import { ListFilter, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import type { NumberRule, NumberRuleType } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate, plural } from '../../lib/format';
import { Badge } from '../ui/Badges';
import { Button, IconButton } from '../ui/Button';
import { EmptyState } from '../ui/Card';
import { Field, Input, SegmentedControl } from '../ui/Fields';

const TYPE_OPTIONS = [
  { value: 'block' as const, label: 'Block' },
  { value: 'allow' as const, label: 'Allow' },
];

function AddRuleForm() {
  const { isBusy, runAction, pushToast } = useApp();
  const [pattern, setPattern] = useState('');
  const [type, setType] = useState<NumberRuleType>('block');
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string>();

  const add = (event: FormEvent) => {
    event.preventDefault();
    void runAction('add-rule', async () => {
      try {
        const rule = await api.addNumberRule({ pattern, type, label: label.trim() || undefined });
        pushToast({ tone: 'success', title: `${rule.type === 'block' ? 'Block' : 'Allow'} rule added`, description: rule.pattern });
        setPattern('');
        setLabel('');
        setError(undefined);
      } catch (cause) {
        setError(errorMessage(cause));
      }
    });
  };

  return (
    <form onSubmit={add} className="border-b border-line px-5 pb-4">
      <div className="flex items-end gap-3">
        <div className="flex-1">
          <Field label="Number or pattern">
            <Input
              required
              maxLength={32}
              value={pattern}
              onChange={(event) => setPattern(event.target.value)}
              placeholder="+1 888 555 *"
              spellCheck={false}
              className="tabular-nums"
            />
          </Field>
        </div>
        <div className="flex-1">
          <Field label="Label (optional)">
            <Input
              maxLength={300}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="Toll-free robocallers"
            />
          </Field>
        </div>
        <div className="pb-0.5">
          <SegmentedControl label="Rule type" value={type} options={TYPE_OPTIONS} onChange={setType} />
        </div>
        <Button type="submit" variant="primary" icon={Plus} busy={isBusy('add-rule')}>
          Add Rule
        </Button>
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      ) : (
        <p className="mt-2 text-xs text-faint">
          Use * for any digits. Rules win over every other setting, and allow rules win over block rules.
        </p>
      )}
    </form>
  );
}

export function NumberRules({ rules }: { rules: NumberRule[] }) {
  const { isBusy, runAction, pushToast } = useApp();
  const remove = (rule: NumberRule) =>
    void runAction(`rule:${rule.id}`, async () => {
      await api.removeNumberRule(rule.id);
      pushToast({ tone: 'success', title: 'Rule removed', description: `${rule.label} · ${rule.pattern}` });
    });

  return (
    <>
      <AddRuleForm />
      {rules.length ? (
        <ul>
          {rules.map((rule) => (
            <li key={rule.id} className="flex items-center gap-3 border-t border-line px-5 py-2.5 first:border-t-0">
              <span className="w-16 shrink-0">
                <Badge
                  className={
                    rule.type === 'block'
                      ? 'bg-danger/10 text-danger ring-danger/30'
                      : 'bg-protected/10 text-protected ring-protected/25'
                  }
                >
                  {rule.type === 'block' ? 'Block' : 'Allow'}
                </Badge>
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{rule.label}</p>
                <p className="truncate text-xs text-faint tabular-nums">{rule.pattern}</p>
              </div>
              <span className="text-xs text-faint tabular-nums">Added {formatDate(rule.createdAt)}</span>
              <span className="w-18 text-right text-xs text-muted tabular-nums">{plural(rule.hitCount, 'match', 'matches')}</span>
              <IconButton
                icon={Trash2}
                label={`Remove rule ${rule.label}`}
                disabled={isBusy(`rule:${rule.id}`)}
                onClick={() => remove(rule)}
                className="hover:text-danger"
              />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={ListFilter} title="No rules yet">
          Add a number you always want to block or always want to let through.
        </EmptyState>
      )}
    </>
  );
}
