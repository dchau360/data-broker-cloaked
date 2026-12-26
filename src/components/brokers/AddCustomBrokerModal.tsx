import { Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { TYPICAL_FIELDS } from '../../../core/exposure';
import {
  BROKER_CATEGORIES,
  type BrokerCategory,
  OPT_OUT_METHODS,
  type OptOutMethod,
  RISK_LEVELS,
  type RiskLevel,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api, errorMessage } from '../../lib/api';
import { cx } from '../../lib/cx';
import { CATEGORY_LABELS, METHOD_LABELS, RISK_STYLES } from '../../lib/format';
import { Button } from '../ui/Button';
import { Field, Input, Select, TextArea } from '../ui/Fields';
import { Modal } from '../ui/Modal';

const FIELD_OPTIONS = [...new Set(Object.values(TYPICAL_FIELDS).flat())];
const CATEGORY_OPTIONS = BROKER_CATEGORIES.map((value) => ({ value, label: CATEGORY_LABELS[value] }));
const RISK_OPTIONS = RISK_LEVELS.map((value) => ({ value, label: RISK_STYLES[value].label }));
const METHOD_OPTIONS = OPT_OUT_METHODS.map((value) => ({ value, label: METHOD_LABELS[value] }));

function CustomBrokerForm({ onClose }: { onClose(): void }) {
  const { pushToast, inspectBroker } = useApp();
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [category, setCategory] = useState<BrokerCategory>('people_search');
  const [riskLevel, setRiskLevel] = useState<RiskLevel>('medium');
  const [optOutMethod, setOptOutMethod] = useState<OptOutMethod>('ccpa_email');
  const [exposedFields, setExposedFields] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);

  const toggleField = (field: string) =>
    setExposedFields((fields) => (fields.includes(field) ? fields.filter((f) => f !== field) : [...fields, field]));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(undefined);
    try {
      const broker = await api.addCustomBroker({
        name,
        domain,
        category,
        riskLevel,
        optOutMethod,
        exposedFields: exposedFields.length ? exposedFields : undefined,
        notes: notes.trim() || undefined,
      });
      pushToast({ tone: 'success', title: `${broker.name} added`, description: 'You can request a removal now.' });
      onClose();
      inspectBroker(broker.id);
    } catch (cause) {
      setError(errorMessage(cause));
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-col">
      <div className="space-y-4 overflow-y-auto p-5">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Site name">
            <Input data-autofocus required maxLength={300} value={name} onChange={(e) => setName(e.target.value)} placeholder="Example People Search" />
          </Field>
          <Field label="Domain or listing URL">
            <Input required value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="example.com" spellCheck={false} />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Category">
            <Select value={category} options={CATEGORY_OPTIONS} onChange={setCategory} className="w-full" />
          </Field>
          <Field label="Risk level">
            <Select value={riskLevel} options={RISK_OPTIONS} onChange={setRiskLevel} className="w-full" />
          </Field>
          <Field label="Opt-out method">
            <Select value={optOutMethod} options={METHOD_OPTIONS} onChange={setOptOutMethod} className="w-full" />
          </Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-muted">Exposed data</legend>
          <div className="flex flex-wrap gap-1.5">
            {FIELD_OPTIONS.map((field) => {
              const isSelected = exposedFields.includes(field);
              return (
                <button
                  key={field}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => toggleField(field)}
                  className={cx(
                    'h-7 rounded-full px-3 text-xs font-medium ring-1 transition-colors ring-inset',
                    isSelected ? 'bg-accent/20 text-ink ring-accent/50' : 'bg-white/4 text-muted ring-line-strong hover:bg-white/8',
                  )}
                >
                  {field}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-faint">Leave empty to use what is typical for the category.</p>
        </fieldset>
        <Field label="Notes (optional)">
          <TextArea rows={2} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger ring-1 ring-danger/25 ring-inset">
            {error}
          </p>
        )}
      </div>
      <footer className="flex justify-end gap-2 border-t border-line px-5 py-3.5">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" icon={Plus} busy={isSaving}>
          Add site
        </Button>
      </footer>
    </form>
  );
}

export function AddCustomBrokerModal({ open, onClose }: { open: boolean; onClose(): void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Submit a custom site"
      description="Track a site that lists your data but is not in the directory."
      className="max-w-2xl"
    >
      <CustomBrokerForm onClose={onClose} />
    </Modal>
  );
}
