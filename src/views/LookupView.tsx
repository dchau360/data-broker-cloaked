import { FlaskConical } from 'lucide-react';
import { useState } from 'react';
import type { LookupKind, QuickLookupResult } from '../../shared/types';
import { IdentifierForm } from '../components/lookup/IdentifierForm';
import { LookupResults } from '../components/lookup/LookupResults';
import { Card, CardHeader } from '../components/ui/Card';
import { View } from '../components/ui/View';
import { useApp } from '../context/AppContext';
import { useActions } from '../context/useActions';
import { api } from '../lib/api';

/** Mount with a new key to show another result, such as that of the setup screen. */
export function LookupView({ initialResult }: { initialResult?: QuickLookupResult }) {
  const { overview, isBusy, runAction, navigate } = useApp();
  const { startFresh } = useActions();
  const [result, setResult] = useState(initialResult);
  const [saveToProfile, setSaveToProfile] = useState(false);
  const isReplacingDemo = saveToProfile && (overview?.isDemoMode ?? false);

  const search = async (kind: LookupKind, value: string) => {
    const lookUp = () => runAction('quick-lookup', () => api.quickLookup({ kind, value, saveToProfile }));
    if (!isReplacingDemo) {
      const next = await lookUp();
      if (next) setResult(next);
      return;
    }
    // Own details must not mix with the sample's. Clearing it unmounts this view, so the result goes to a new one.
    if (!(await startFresh())) return;
    const next = await lookUp();
    if (next) navigate('lookup', { lookup: next });
  };

  return (
    <View>
      <Card>
        <CardHeader
          title="Search by one piece of information"
          subtitle="See which brokers index it, and what each one asks for before it removes you"
        />
        <IdentifierForm
          initial={initialResult}
          submitLabel={isReplacingDemo ? 'Start Fresh & Search' : 'Search'}
          busy={isBusy('quick-lookup')}
          onSubmit={(kind, value) => void search(kind, value)}
        >
          <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={saveToProfile}
              onChange={(event) => setSaveToProfile(event.target.checked)}
              className="size-3.5 accent-accent"
            />
            Also add to my Protected Profile
          </label>
          {isReplacingDemo && (
            <p role="status" className="mt-2.5 flex items-start gap-2 rounded-lg bg-accent/10 px-3 py-2 text-xs leading-relaxed text-muted ring-1 ring-accent/25 ring-inset">
              <FlaskConical className="mt-px size-3.5 shrink-0 text-accent-soft" aria-hidden />
              Demo data is loaded. Searching with this option erases the sample profile, aliases and breaches first, so
              that they do not mix with your own.
            </p>
          )}
        </IdentifierForm>
      </Card>
      {/* A new search starts with both groups collapsed again. */}
      {result && <LookupResults key={`${result.kind}:${result.value}`} result={result} />}
    </View>
  );
}
