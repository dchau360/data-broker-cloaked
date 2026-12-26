import { ExternalLink, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { DataBroker } from '../../shared/types';
import { VerificationForm, VerificationSteps } from '../components/brokers/VerificationForm';
import { CategoryBadge, RiskBadge } from '../components/ui/Badges';
import { Button } from '../components/ui/Button';
import { Card, EmptyState, LoadState } from '../components/ui/Card';
import { Monogram } from '../components/ui/Monogram';
import { View } from '../components/ui/View';
import { useApp, useLiveQuery } from '../context/AppContext';
import { api } from '../lib/api';
import { formatDate } from '../lib/format';

function VerificationCard({ broker }: { broker: DataBroker }) {
  const { inspectBroker } = useApp();
  return (
    <Card className="flex flex-col">
      <header className="flex items-start gap-3">
        <Monogram name={broker.name} className="size-10 text-sm" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold">{broker.name}</h2>
          <a
            href={`https://${broker.domain}`}
            target="_blank"
            rel="noreferrer"
            title="Open in your browser"
            className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"
          >
            {broker.domain}
            <ExternalLink className="size-3" aria-hidden />
          </a>
        </div>
        <div className="flex flex-wrap justify-end gap-1.5">
          <RiskBadge risk={broker.riskLevel} suffix="risk" />
          <CategoryBadge category={broker.category} />
        </div>
      </header>
      <p className="mt-4 leading-relaxed text-muted">{broker.actionRequiredReason}</p>
      <div className="mt-3 -mx-2 flex-1">
        <VerificationSteps steps={broker.actionRequiredSteps ?? []} />
      </div>
      <div className="mt-4 border-t border-line pt-4">
        <VerificationForm
          broker={broker}
          secondaryAction={
            <Button variant="ghost" onClick={() => inspectBroker(broker.id)}>
              Inspect Details
            </Button>
          }
        />
      </div>
      <p className="mt-3 text-[11px] text-faint tabular-nums">Request sent {formatDate(broker.requestSentAt)}</p>
    </Card>
  );
}

export function ActionRequiredView() {
  const { navigate } = useApp();
  const { data: brokers, error, retry } = useLiveQuery(() => api.listBrokers({ status: 'action_required' }));

  if (!brokers) {
    return (
      <View>
        <LoadState error={error} onRetry={retry} />
      </View>
    );
  }
  if (!brokers.length) {
    return (
      <View>
        <Card className="py-16">
          <EmptyState
            icon={ShieldCheck}
            title="All clear. No manual actions needed"
            action={<Button onClick={() => navigate('brokers')}>View data brokers</Button>}
          >
            A broker appears here when it asks you to verify a removal yourself.
          </EmptyState>
        </Card>
      </View>
    );
  }
  return (
    <View>
      <div className="flex items-start gap-3 rounded-xl bg-warn/8 px-4 py-3.5 ring-1 ring-warn/25 ring-inset">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
        <p className="leading-relaxed text-muted">
          <span className="font-semibold text-ink">
            Most opt-outs run automatically, but these brokers require manual verification.
          </span>{' '}
          Follow the steps, then mark each one complete to put its removal back in progress.
        </p>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {brokers.map((broker) => (
          <VerificationCard key={broker.id} broker={broker} />
        ))}
      </div>
    </View>
  );
}
