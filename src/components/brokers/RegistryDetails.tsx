import { BadgeCheck, CircleDollarSign, FileCheck, IdCard, type LucideIcon, Phone, ScanFace } from 'lucide-react';
import type { DataBroker, RegistryDataset } from '../../../shared/types';
import { useActions } from '../../context/useActions';
import { formatDate } from '../../lib/format';
import { Badge } from '../ui/Badges';

const WARN = 'bg-warn/10 text-warn ring-warn/25';
const NEUTRAL = 'bg-white/5 text-muted ring-white/10';

const REQUIREMENTS: { key: keyof DataBroker; label: string; icon: LucideIcon; className: string }[] = [
  { key: 'requiresCaptcha', label: 'CAPTCHA', icon: ScanFace, className: NEUTRAL },
  { key: 'requiresId', label: 'ID Required', icon: IdCard, className: WARN },
  { key: 'requiresPhone', label: 'Phone Verification', icon: Phone, className: WARN },
  { key: 'chargesFee', label: 'Charges Fee', icon: CircleDollarSign, className: WARN },
];

/** `sha256:a6efd216…be13`: enough to compare by eye. */
const shortHash = (hash: string) => hash.replace(/^(\w+:)(\w{8})\w+(\w{4})$/, '$1$2…$3');

/** Which edition of the registry this is, and that its data matches the published hash. Nothing when unknown. */
export function DatasetBadges({ dataset }: { dataset: RegistryDataset }) {
  const { datasetVersion, contentHash, hashVerified } = dataset;
  return (
    <>
      {datasetVersion && <Badge className="bg-white/5 text-muted ring-white/10 tabular-nums">v{datasetVersion}</Badge>}
      {hashVerified && contentHash && (
        <span className="inline-flex" title={`The data matches the hash in the registry’s manifest:\n${contentHash}`}>
          <Badge className="bg-protected/10 text-protected ring-protected/25">
            <FileCheck className="size-3" aria-hidden />
            SHA-256 Verified
            <span className="font-mono text-[10px] opacity-75">{shortHash(contentHash)}</span>
          </Badge>
        </span>
      )}
    </>
  );
}

/** "596 authored · 97 backlog · 36 human-verified", or nothing when unknown. */
export function datasetCoverage({ authoredCount, backlogCount, unverifiedCount }: RegistryDataset): string | undefined {
  if (!authoredCount) return undefined;
  const counts = [
    [authoredCount, 'authored'],
    [backlogCount, 'backlog'],
    [Math.max(0, authoredCount - unverifiedCount), 'human-verified'],
  ] as const;
  return counts.map(([count, label]) => `${count.toLocaleString('en-US')} ${label}`).join(' · ');
}

/** What stands between the user and a removal, and how far the registry vouches for it. Nothing for other brokers. */
export function RequirementPills({ broker }: { broker: DataBroker }) {
  const { openUrl } = useActions();
  const { registrySource, lastVerifiedAt } = broker;
  const requirements = REQUIREMENTS.filter(({ key }) => broker[key]);
  if (!requirements.length && !registrySource) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {requirements.map(({ key, label, icon: Icon, className }) => (
        <Badge key={key} className={className}>
          <Icon className="size-3" aria-hidden />
          {label}
        </Badge>
      ))}
      {registrySource &&
        (lastVerifiedAt ? (
          <Badge className="bg-protected/10 text-protected ring-protected/25">
            <BadgeCheck className="size-3" aria-hidden />
            Verified {formatDate(lastVerifiedAt)}
          </Badge>
        ) : (
          <span title="The registry has not confirmed this entry on the live site">
            <Badge className={NEUTRAL}>Not verified yet</Badge>
          </span>
        ))}
      {registrySource && (
        <button
          type="button"
          onClick={() => void openUrl(`https://github.com/${registrySource}`)}
          className="text-[11px] text-faint underline-offset-2 hover:text-ink hover:underline"
        >
          Source: {registrySource}
        </button>
      )}
    </div>
  );
}
