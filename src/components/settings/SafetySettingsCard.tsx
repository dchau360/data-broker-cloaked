import { ArrowRight, ChevronDown, Fingerprint, Info } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import type { SafetySettings, SafetySettingsUpdate } from '../../../shared/types';
import { useApp, useLiveQuery } from '../../context/AppContext';
import { api } from '../../lib/api';
import { cx } from '../../lib/cx';
import { CardHeader } from '../ui/Card';
import { Select } from '../ui/Fields';
import { ToggleSwitch } from '../ui/ToggleSwitch';

/** The id to pass to `navigate('settings', { entityId })`. */
export const SAFETY_CARD_ID = 'safety-settings';

const SETTINGS_KEY = 'safety-settings';
const FIRST_ACTIVE = '';

interface Option {
  key: Exclude<keyof SafetySettings, 'optOutAliasId'>;
  title: string;
  subtitle: string;
  threat: string;
  effect: string;
}

const OPTIONS: Option[] = [
  {
    key: 'strictDomainMatch',
    title: 'Strict Domain-Match Check',
    subtitle: 'Hold opt-out emails that would go to a domain other than the broker’s own',
    threat:
      'A planted or outdated registry entry can pair a real broker’s name with somebody else’s address. You would then send your name, address and email straight to a data harvester, in a letter that confirms they are current.',
    effect:
      'The address is compared with the broker’s own domain and a short list of audited privacy portals, such as OneTrust and PeopleConnect. Anything else is refused until you tick that you have verified it. Opt-out links that lead elsewhere are marked “Verify First”.',
  },
  {
    key: 'confirmedListingsOnly',
    title: 'Confirmed Listings Only',
    subtitle: 'Send opt-outs only to brokers that are known to list you',
    threat:
      'Some sites pose as brokers to collect opt-out requests. A request to a site that never had your data gives it a fresh, verified record of you, which is worth more than an old listing.',
    effect:
      'Removal requests and opt-out emails are refused while a broker is Not Scanned, Clear or Needs Check. Run a scan, or look at the site and select Mark Exposed, to unlock them.',
  },
  {
    key: 'openHomepageFirst',
    title: 'Open Broker Homepage First',
    subtitle: 'Start at the broker’s home page instead of the opt-out link on record',
    threat:
      'A deep link can lead to a look-alike form, or to an expired page that somebody else has taken over. It looks official because you came from a trusted list.',
    effect:
      'Opt-out buttons open https:// and the broker’s domain, and you follow the privacy link in its own footer. The link on record stays visible for comparison. It takes a few more clicks.',
  },
  {
    key: 'useAliasForOptOuts',
    title: 'Use Cloaked Alias Email for Opt-Outs',
    subtitle: 'Give an alias as the contact address in letters and mail drafts',
    threat:
      'An opt-out letter tells the broker which inbox you read. Dishonest ones add it to your profile or sell it, and you cannot tell who did. An alias shows you who leaked it, and can be burned.',
    effect:
      'Letters mention only the alias, never your own email, so the broker has to find you by name or address. Your mail account still appears as the sender. Generated aliases are local records that receive no mail: to get replies, create an alias with an address you can read, such as one from a mail forwarding service.',
  },
  {
    key: 'previewRegistryDiff',
    title: 'Preview Diff Before Applying GitHub Sync',
    subtitle: 'See new brokers and changed links before a registry sync is saved',
    threat:
      'The registry is a public file that many people edit. One bad change could add fake brokers, or quietly swap the opt-out link of a real one, on your computer too.',
    effect:
      'A sync first shows what it would add and change, with everything that leads to a foreign domain on top. Nothing is saved until you approve it, and only the version you saw is applied.',
  },
  {
    key: 'autoFillOnGuidedLoad',
    title: 'Auto-Fill Basic Info on Page Load',
    subtitle: 'Fill in opt-out forms as soon as they open in Guided Opt-Out',
    threat:
      'A broker’s link can lead to a parked page or somebody else’s form. Details that are filled in there can be read by the page before you submit anything, so this runs only on pages that pass the checks.',
    effect:
      'Automatically fills empty basic fields (name, email, phone, address, country, state) and picks “Delete” or “Do Not Sell” as the type of request when a trusted HTTPS opt-out page finishes loading in Guided Opt-Out. Skips parked/for-sale pages and untrusted cross-domain redirects, and never fills SSN, DOB, or clicks submit.',
  },
];

function OptionRow({
  option: { title, subtitle, threat, effect },
  checked,
  disabled,
  onChange,
  children,
}: {
  option: Option;
  checked: boolean;
  disabled: boolean;
  onChange(checked: boolean): void;
  children?: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const detailId = useId();
  return (
    <li className="border-t border-line py-3.5 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0">
          <p className="font-medium">{title}</p>
          <p className="mt-0.5 text-xs text-faint">{subtitle}</p>
          <button
            type="button"
            aria-expanded={isOpen}
            aria-controls={detailId}
            aria-label={`Why this matters: ${title}`}
            onClick={() => setIsOpen(!isOpen)}
            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-accent-soft hover:text-ink"
          >
            <Info className="size-3" aria-hidden />
            Why this matters
            <ChevronDown className={cx('size-3 transition-transform', isOpen && 'rotate-180')} aria-hidden />
          </button>
        </div>
        <ToggleSwitch label={title} checked={checked} disabled={disabled} onChange={onChange} />
      </div>
      <dl
        id={detailId}
        hidden={!isOpen}
        className="mt-2.5 grid gap-x-6 gap-y-3 rounded-lg bg-app/60 px-3.5 py-3 text-xs leading-relaxed text-muted ring-1 ring-line ring-inset lg:grid-cols-2"
      >
        <div>
          <dt className="mb-0.5 font-semibold text-ink">The threat</dt>
          <dd>{threat}</dd>
        </div>
        <div>
          <dt className="mb-0.5 font-semibold text-ink">What this does</dt>
          <dd>{effect}</dd>
        </div>
      </dl>
      {children}
    </li>
  );
}

/** Chooses the alias, or says how to get one. */
function AliasPicker({
  aliasId,
  disabled,
  onChange,
}: {
  aliasId: string | null;
  disabled: boolean;
  onChange(aliasId: string | null): void;
}) {
  const { navigate } = useApp();
  const { data: aliases } = useLiveQuery(() => api.listAliases({ status: 'active' }));
  if (!aliases) return null;
  const openAliases = (
    <button
      type="button"
      onClick={() => navigate('aliases')}
      className="inline-flex shrink-0 items-center gap-1 text-xs text-accent-soft hover:underline"
    >
      {aliases.length ? 'Manage aliases' : 'Create one in Cloaked Aliases'}
      <ArrowRight className="size-3" aria-hidden />
    </button>
  );
  const [first] = aliases;
  if (!first) {
    return (
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg bg-warn/8 px-3.5 py-2.5 text-xs text-muted ring-1 ring-warn/25 ring-inset">
        <p className="min-w-56 flex-1">
          <span className="font-semibold text-ink">You have no active alias yet.</span> Until you do, letters use your
          profile email.
        </p>
        {openAliases}
      </div>
    );
  }
  // An alias that was muted or burned since is no longer used, so it is not shown as the choice either.
  const selected = aliases.some((alias) => alias.id === aliasId) ? aliasId! : FIRST_ACTIVE;
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-accent/8 px-3.5 py-2.5 ring-1 ring-accent/25 ring-inset">
      <Fingerprint className="size-3.5 shrink-0 text-accent-soft" aria-hidden />
      <Select
        aria-label="Alias for opt-outs"
        value={selected}
        disabled={disabled}
        options={[
          { value: FIRST_ACTIVE, label: `First active alias (${first.email})` },
          ...aliases.map(({ id, label, email }) => ({ value: id, label: `${label} — ${email}` })),
        ]}
        onChange={(id) => onChange(id === FIRST_ACTIVE ? null : id)}
        className="min-w-56 flex-1"
      />
      {openAliases}
    </div>
  );
}

/** Options that keep opt-outs from reaching fake brokers and planted links. */
export function SafetySettingsCard({ settings }: { settings: SafetySettings }) {
  const { isBusy, runAction } = useApp();
  const busy = isBusy(SETTINGS_KEY);
  const update = (input: SafetySettingsUpdate) => void runAction(SETTINGS_KEY, () => api.updateSafetySettings(input));
  return (
    <section id={SAFETY_CARD_ID} className="rounded-xl border border-accent/30 bg-card p-5">
      <CardHeader
        title="Anti-Honeypot & Opt-Out Safety"
        subtitle="An opt-out contains real details about you. These options keep it from reaching sites that only pose as brokers."
      />
      <ul>
        {OPTIONS.map((option) => (
          <OptionRow
            key={option.key}
            option={option}
            checked={settings[option.key]}
            disabled={busy}
            onChange={(checked) => update({ [option.key]: checked })}
          >
            {option.key === 'useAliasForOptOuts' && settings.useAliasForOptOuts && (
              <AliasPicker
                aliasId={settings.optOutAliasId}
                disabled={busy}
                onChange={(optOutAliasId) => update({ optOutAliasId })}
              />
            )}
          </OptionRow>
        ))}
      </ul>
    </section>
  );
}
