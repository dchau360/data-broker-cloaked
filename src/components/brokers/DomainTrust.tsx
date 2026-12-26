import { ShieldAlert, ShieldCheck } from 'lucide-react';
import type { DomainTrustResult } from '../../../shared/types';
import { Badge } from '../ui/Badges';

/** Whether a broker's opt-out link and address stay on its own domain. Nothing when neither is known. */
export function DomainTrustBadge({ trust }: { trust: DomainTrustResult }) {
  const { trusted, urlMismatch, urlHost, emailDomain, matchedPortal, warning } = trust;
  const checked = [urlHost, emailDomain].filter(Boolean).join(', ');
  if (!checked && trusted) return null;
  if (!trusted) {
    return (
      <span className="inline-flex" title={warning}>
        <Badge className="bg-warn/10 text-warn ring-warn/30">
          <ShieldAlert className="size-3" aria-hidden />
          Cross-Domain {urlMismatch ? 'Link' : 'Email'} — Verify First
        </Badge>
      </span>
    );
  }
  return matchedPortal ? (
    <span className="inline-flex" title={`Requests go through ${matchedPortal}, a known privacy portal`}>
      <Badge className="bg-progress/10 text-progress ring-progress/25">
        <ShieldCheck className="size-3" aria-hidden />
        Audited Portal
      </Badge>
    </span>
  ) : (
    <span className="inline-flex" title={`On the broker’s own domain: ${checked}`}>
      <Badge className="bg-protected/10 text-protected ring-protected/25">
        <ShieldCheck className="size-3" aria-hidden />
        Domain Verified
      </Badge>
    </span>
  );
}
