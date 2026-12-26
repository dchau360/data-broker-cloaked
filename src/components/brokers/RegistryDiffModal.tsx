import { ArrowRight, CheckCheck, CircleCheck, type LucideIcon, TriangleAlert } from 'lucide-react';
import { type ComponentProps, type ReactNode, useState } from 'react';
import type { RegistrySyncPreview } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { BUSY, useActions } from '../../context/useActions';
import { cx } from '../../lib/cx';
import { CATEGORY_LABELS, plural } from '../../lib/format';
import { Badge, TierBadge } from '../ui/Badges';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/Card';
import { FilterTab } from '../ui/FilterTab';
import { Modal } from '../ui/Modal';
import { DatasetBadges, datasetCoverage } from './RegistryDetails';

type Tab = 'flags' | 'changes' | 'added';

function Kpi({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-lg bg-app/50 px-3 py-2.5 ring-1 ring-line ring-inset">
      <dt className="text-[11px] text-faint">{label}</dt>
      <dd className={cx('mt-0.5 text-xl font-semibold tabular-nums', tone)}>{value.toLocaleString('en-US')}</dd>
    </div>
  );
}

function BrokerName({ name, domain }: { name: string; domain: string }) {
  return (
    <p className="min-w-0 truncate">
      <span className="font-medium">{name}</span> <span className="text-xs text-faint">{domain}</span>
    </p>
  );
}

/** Links are shown as text: nothing here has been approved yet. */
function Address({ value, className }: { value: string | null; className?: string }) {
  return (
    <span className={cx('font-mono text-[11px] break-all select-text', value ? className : 'text-faint italic')}>
      {value ?? 'none'}
    </span>
  );
}

function List({ children, icon, empty }: { children: ReactNode[]; icon: LucideIcon; empty: string }) {
  return children.length ? <ul className="divide-y divide-line">{children}</ul> : <EmptyState icon={icon} title={empty} />;
}

const Warning = ({ children }: { children: string }) => (
  <p className="mt-1.5 flex items-start gap-1.5 text-xs leading-relaxed text-warn">
    <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
    {children}
  </p>
);

function DiffContent({ preview, onClose }: { preview: RegistrySyncPreview; onClose(): void }) {
  const { isBusy } = useApp();
  const { syncRegistry } = useActions();
  const { crossDomainFlags, urlChanges, emailChanges, sampleAdded, addedCount, updatedCount, unchangedCount } = preview;
  const [tab, setTab] = useState<Tab>(crossDomainFlags.length ? 'flags' : urlChanges.length + emailChanges.length ? 'changes' : 'added');
  const busy = isBusy(BUSY.registry);
  const changes = [
    ...urlChanges.map(({ oldUrl, newUrl, ...change }) => ({ ...change, kind: 'Opt-out link', before: oldUrl, after: newUrl })),
    ...emailChanges.map(({ oldEmail, newEmail, ...change }) => ({ ...change, kind: 'Privacy email', before: oldEmail, after: newEmail })),
  ];

  const apply = async () => {
    if (await syncRegistry({ expectedFingerprint: preview.fingerprint })) onClose();
  };

  return (
    <>
      <div className="space-y-4 px-5 pt-4">
        {preview.usedFallback && (
          <p role="status" className="rounded-lg bg-warn/10 px-3 py-2.5 text-xs leading-relaxed text-warn ring-1 ring-warn/30 ring-inset">
            GitHub could not be used, so this compares the copy that ships with the app.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <DatasetBadges dataset={preview} />
          <span className="text-xs text-faint tabular-nums">{datasetCoverage(preview)}</span>
        </div>
        <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Kpi label="New brokers" value={addedCount} />
          <Kpi label="Updated brokers" value={updatedCount} />
          <Kpi label="Changed URLs / emails" value={changes.length} />
          <Kpi
            label="Cross-domain warnings"
            value={crossDomainFlags.length}
            tone={crossDomainFlags.length ? 'text-warn' : 'text-protected'}
          />
        </dl>
        <div role="group" aria-label="Changes" className="flex flex-wrap gap-1">
          <FilterTab label="Cross-Domain Warnings" count={crossDomainFlags.length} selected={tab === 'flags'} onSelect={() => setTab('flags')} />
          <FilterTab label="URL & Email Changes" count={changes.length} selected={tab === 'changes'} onSelect={() => setTab('changes')} />
          <FilterTab label="New Brokers Sample" count={sampleAdded.length} selected={tab === 'added'} onSelect={() => setTab('added')} />
        </div>
      </div>

      <div key={tab} tabIndex={0} className="mt-3 h-80 min-h-0 overflow-y-auto border-y border-line px-5 text-[13px]">
        {tab === 'flags' && (
          <>
            {crossDomainFlags.length > 0 && (
              <p className="pt-3 text-xs leading-relaxed text-faint">
                Many of these are companies that use a parent’s or a provider’s site. They stay marked “Verify First” after
                the sync, and emails to them need your confirmation while Strict Domain-Match Check is on.
              </p>
            )}
            <List icon={CircleCheck} empty="Every new link and address stays on the broker’s own domain">
              {crossDomainFlags.map(({ domain, name, optOutUrl, privacyEmail, warning, isNew }) => (
                <li key={domain} className="py-3">
                  <div className="flex items-center justify-between gap-3">
                    <BrokerName name={name} domain={domain} />
                    <Badge className={isNew ? 'bg-warn/10 text-warn ring-warn/30' : 'bg-danger/10 text-danger ring-danger/30'}>
                      {isNew ? 'New broker' : 'Changes a tracked broker'}
                    </Badge>
                  </div>
                  {[optOutUrl, privacyEmail].map((value) => value && <Address key={value} value={value} className="mt-1 block text-ink" />)}
                  <Warning>{warning}</Warning>
                </li>
              ))}
            </List>
          </>
        )}
        {tab === 'changes' && (
          <List icon={CircleCheck} empty="No opt-out link or privacy email changes">
            {changes.map(({ domain, name, kind, before, after, crossDomainWarning }) => (
              <li key={`${kind}:${domain}`} className="py-3">
                <div className="flex items-center justify-between gap-3">
                  <BrokerName name={name} domain={domain} />
                  <span className="shrink-0 text-[11px] text-faint">{kind}</span>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="sr-only">From</span>
                  <Address value={before} className="text-muted" />
                  <ArrowRight className="size-3 shrink-0 text-faint" aria-hidden />
                  <span className="sr-only">to</span>
                  <Address value={after} className={crossDomainWarning ? 'text-warn' : 'text-protected'} />
                </p>
                {crossDomainWarning && <Warning>{crossDomainWarning}</Warning>}
              </li>
            ))}
          </List>
        )}
        {tab === 'added' && (
          <>
            <List icon={CircleCheck} empty="No new brokers">
              {sampleAdded.map(({ domain, name, category, removalTier }) => (
                <li key={domain} className="flex items-center justify-between gap-3 py-2.5">
                  <BrokerName name={name} domain={domain} />
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="text-xs text-faint">{CATEGORY_LABELS[category]}</span>
                    <TierBadge tier={removalTier} short />
                  </span>
                </li>
              ))}
            </List>
            {addedCount > sampleAdded.length && (
              <p className="border-t border-line py-3 text-xs text-faint">
                And {plural(addedCount - sampleAdded.length, 'more broker')}, all added as not scanned.
              </p>
            )}
          </>
        )}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <p className="min-w-48 flex-1 text-xs text-faint">
          {unchangedCount > 0 && `${plural(unchangedCount, 'broker')} unchanged. `}
          Your statuses, notes and removal history stay as they are.
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button variant="primary" icon={CheckCheck} busy={busy} onClick={() => void apply()}>
            Approve & Apply Sync
          </Button>
        </div>
      </footer>
    </>
  );
}

export function RegistryDiffModal({
  open,
  preview,
  onClose,
}: {
  open: boolean;
  /** Keep it while the modal closes, so that its content stays on screen. */
  preview: RegistrySyncPreview | undefined;
  onClose(): void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Review Registry Changes"
      description={preview && `${plural(preview.totalInRegistry, 'broker')} in ${preview.sourceRepo}. Nothing has been saved yet.`}
      className="max-w-3xl"
    >
      {preview && <DiffContent key={preview.fingerprint} preview={preview} onClose={onClose} />}
    </Modal>
  );
}

/** Syncs right away, or shows the changes for approval first while the user wants that. */
export function RegistrySyncButton(props: Omit<ComponentProps<typeof Button>, 'busy' | 'onClick'>) {
  const { isBusy, safety } = useApp();
  const { syncRegistry, previewRegistry } = useActions();
  const [preview, setPreview] = useState<RegistrySyncPreview>();
  const [isOpen, setIsOpen] = useState(false);

  const start = async () => {
    // Until the settings have loaded, the default applies: on.
    if (safety?.previewRegistryDiff === false) {
      await syncRegistry();
      return;
    }
    const next = await previewRegistry();
    if (!next) return;
    setPreview(next);
    setIsOpen(true);
  };
  return (
    <>
      <Button {...props} busy={isBusy(BUSY.registry)} onClick={() => void start()} />
      <RegistryDiffModal open={isOpen} preview={preview} onClose={() => setIsOpen(false)} />
    </>
  );
}
