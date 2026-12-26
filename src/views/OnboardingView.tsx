import { ChevronRight, FlaskConical, Radar, ScanSearch, UserRound } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import type { LookupKind, ProtectedProfile } from '../../shared/types';
import { IdentifierForm } from '../components/lookup/IdentifierForm';
import { LocalOnlyBadge, PrivateInfoFields, ProfileFields } from '../components/profile/ProfileFields';
import { useProfileForm } from '../components/profile/useProfileForm';
import { TierBadge } from '../components/ui/Badges';
import { BrandMark } from '../components/ui/BrandMark';
import { Button } from '../components/ui/Button';
import { useApp } from '../context/AppContext';
import { BUSY, useActions } from '../context/useActions';
import { api } from '../lib/api';
import { cx } from '../lib/cx';

type Tab = 'lookup' | 'profile';
const TABS = [
  { id: 'lookup', label: 'Quick Lookup', hint: 'Start with 1 info item', icon: ScanSearch },
  { id: 'profile', label: 'Full Personal Profile', hint: 'The most thorough scan', icon: UserRound },
] as const satisfies readonly { id: Tab; label: string; hint: string; icon: unknown }[];

function QuickLookupPanel() {
  const { isBusy, runAction, navigate } = useApp();
  const search = async (kind: LookupKind, value: string) => {
    // Saving replaces this screen with the app, so have the right view ready behind it.
    navigate('lookup');
    const result = await runAction('quick-lookup', () => api.quickLookup({ kind, value, saveToProfile: true }));
    if (result) navigate('lookup', { lookup: result });
  };
  return (
    <>
      <p className="mb-4 leading-relaxed text-muted">
        Pick whichever one you like. It is saved to your local profile, and you can add more later.
      </p>
      <IdentifierForm
        submitLabel="Search Matching Brokers"
        busy={isBusy('quick-lookup')}
        onSubmit={(kind, value) => void search(kind, value)}
      />
      <div className="mt-5 grid grid-cols-2 gap-4 border-t border-line pt-4 text-xs leading-relaxed text-muted">
        <div>
          <TierBadge tier="basic" />
          <p className="mt-2">Remove these right away. Public details and an inbox are enough.</p>
        </div>
        <div>
          <TierBadge tier="sensitive" />
          <p className="mt-2">See what each one asks for, then decide whether to share it or skip.</p>
        </div>
      </div>
    </>
  );
}

function FullProfilePanel({ profile }: { profile: ProtectedProfile }) {
  const { navigate, startScan } = useApp();
  const form = useProfileForm(profile);
  const [isPrivateOpen, setIsPrivateOpen] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    navigate('dashboard');
    if (await form.save()) startScan();
  };
  return (
    <form ref={form.formRef} onSubmit={(event) => void submit(event)}>
      <p className="mb-4 leading-relaxed text-muted">Every field is optional, as long as you fill in at least one.</p>
      <ProfileFields form={form} />
      <div className="mt-5 rounded-xl bg-white/2 ring-1 ring-line ring-inset">
        <button
          type="button"
          aria-expanded={isPrivateOpen}
          onClick={() => setIsPrivateOpen((open) => !open)}
          className="flex w-full items-center gap-2 px-4 py-3 text-left font-medium"
        >
          <ChevronRight className={cx('size-4 text-faint transition-transform', isPrivateOpen && 'rotate-90')} aria-hidden />
          <span className="flex-1">Private info (SSN & driver’s license)</span>
          <LocalOnlyBadge />
        </button>
        {isPrivateOpen && (
          <div className="px-4 pb-4">
            <PrivateInfoFields form={form} />
          </div>
        )}
      </div>
      <div className="mt-5 flex justify-end">
        <Button type="submit" variant="primary" icon={Radar} busy={form.busy} className="h-10 px-4">
          Save Profile & Run First Scan
        </Button>
      </div>
    </form>
  );
}

/** Fills the window until there is a profile: on first launch and after a reset. */
export function OnboardingView() {
  const { profile, isBusy } = useApp();
  const { loadDemo } = useActions();
  const [tab, setTab] = useState<Tab>('lookup');

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[760px] px-6 pt-10 pb-8">
        <header className="flex flex-col items-center text-center">
          <BrandMark className="size-12" />
          <h2 className="mt-4 text-2xl font-semibold tracking-tight">Find out who is listing you</h2>
          <p className="mt-2 max-w-lg leading-relaxed text-muted">
            Start with a single piece of information, or a full profile. Your data is stored on this device. A
            scan searches the live broker sites for it, so those sites see the detail being looked up.
          </p>
        </header>

        <div role="tablist" aria-label="How to start" className="mt-7 grid grid-cols-2 gap-1 rounded-xl bg-chrome p-1 ring-1 ring-line ring-inset">
          {TABS.map(({ id, label, hint, icon: Icon }) => (
            <button
              key={id}
              id={`tab-${id}`}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls="setup-panel"
              onClick={() => setTab(id)}
              className={cx(
                'flex items-center gap-3 rounded-lg px-4 py-2.5 text-left transition-colors',
                tab === id ? 'bg-white/9 text-ink' : 'text-muted hover:bg-hover hover:text-ink',
              )}
            >
              <Icon className={cx('size-4.5 shrink-0', tab === id && 'text-accent-soft')} aria-hidden />
              <span>
                <span className="block font-semibold">{label}</span>
                <span className="block text-xs text-faint">{hint}</span>
              </span>
            </button>
          ))}
        </div>

        <section
          id="setup-panel"
          role="tabpanel"
          aria-labelledby={`tab-${tab}`}
          className="mt-3 rounded-xl border border-line bg-card p-5"
        >
          {tab === 'lookup' ? <QuickLookupPanel /> : profile && <FullProfilePanel profile={profile} />}
        </section>

        <footer className="mt-6 flex flex-col items-center gap-1.5 text-center">
          <Button variant="ghost" icon={FlaskConical} busy={isBusy(BUSY.workspace)} onClick={() => void loadDemo()}>
            Explore with Sample Demo Data
          </Button>
          <p className="text-[11px] text-faint">Loads a fictional person, Alex Mercer. You can clear it in one click.</p>
        </footer>
      </div>
    </main>
  );
}
