import { AppWindow, Ban, ExternalLink, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { BrokerDetailResponse } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { BUSY, useActions } from '../../context/useActions';
import { cx } from '../../lib/cx';
import { Button } from '../ui/Button';
import { ExposedDetailsChecklist } from './ExposedDetailsChecklist';

/** How the last check ended and, while the broker still needs a look, the buttons to record what the user found. */
export function LastCheck({ detail: { broker } }: { detail: BrokerDetailResponse }) {
  const { isBusy, profile } = useApp();
  const { recordVerdict } = useActions();
  const [isChecklistOpen, setIsChecklistOpen] = useState(false);
  const needsCheck = broker.status === 'manual_check';
  if (!broker.lastCheckNote && !needsCheck) return null;
  const busy = isBusy(BUSY.broker(broker.id));

  return (
    <div
      className={cx(
        'space-y-2.5 rounded-lg px-3 py-2.5 text-xs leading-relaxed ring-1 ring-inset',
        needsCheck ? 'bg-accent/8 ring-accent/30' : 'bg-white/5 ring-line',
      )}
    >
      <p className="text-muted select-text">
        <span className="font-semibold text-ink">{needsCheck ? 'Needs your check' : 'Last check'}</span> —{' '}
        {broker.lastCheckNote ?? 'This site could not be checked automatically.'}
      </p>
      {broker.checkedUrl && (
        <p className="font-mono text-[11px] break-all text-faint select-text">
          <span className="sr-only">Checked address: </span>
          {broker.checkedUrl}
        </p>
      )}
      {needsCheck && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="What did you find?">
          <span className="mr-1 text-muted">What did you find?</span>
          <Button
            size="sm"
            icon={Eye}
            disabled={busy || !profile}
            aria-expanded={isChecklistOpen}
            className={cx('text-danger! ring-danger/30!', isChecklistOpen && 'bg-danger/15!')}
            onClick={() => setIsChecklistOpen(!isChecklistOpen)}
          >
            Mark Exposed
          </Button>
          <Button size="sm" icon={ShieldCheck} disabled={busy} className="text-protected! ring-protected/30!" onClick={() => void recordVerdict(broker, 'clear')}>
            Mark Clear
          </Button>
          <Button size="sm" icon={EyeOff} disabled={busy} onClick={() => void recordVerdict(broker, 'skipped')}>
            Skip
          </Button>
          <Button
            size="sm"
            icon={Ban}
            disabled={busy}
            title="The site is gone, parked or for sale"
            onClick={() => void recordVerdict(broker, 'defunct')}
          >
            Mark Defunct
          </Button>
        </div>
      )}
      {needsCheck && isChecklistOpen && profile && (
        <ExposedDetailsChecklist
          profile={profile}
          listing={broker}
          busy={busy}
          onSave={(details) => void recordVerdict(broker, 'exposed', details)}
          secondary={{ label: 'Quick Mark Exposed', onClick: () => void recordVerdict(broker, 'exposed') }}
          className="border-t border-line pt-3"
        />
      )}
    </div>
  );
}

/** Ways to open the broker's site: in the guided browser, or in the default one. */
export function SiteButtons({ detail: { broker, lookupUrl, optOutUrl, registryOptOutUrl } }: { detail: BrokerDetailResponse }) {
  const { isBusy, safety } = useApp();
  const { openGuided, openUrl } = useActions();
  const busy = isBusy(BUSY.guided);
  const isHomepageFirst = safety?.openHomepageFirst ?? false;
  const external = (label: string, url: string) => (
    <button
      type="button"
      title={url}
      onClick={() => void openUrl(url)}
      className="inline-flex items-center gap-1 text-muted underline-offset-2 hover:text-ink hover:underline"
    >
      {label}
      <ExternalLink className="size-3" aria-hidden />
    </button>
  );

  return (
    <div>
      <Button icon={AppWindow} disabled={busy} title={optOutUrl} className="w-full" onClick={() => void openGuided(broker)}>
        Guided Opt-Out
      </Button>
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
        <span className="text-faint">Open in Default Browser:</span>
        {external('Listing search', lookupUrl)}
        {external(isHomepageFirst ? 'Home page' : 'Opt-out page', optOutUrl)}
      </p>
      {isHomepageFirst && (
        <p className="mt-1 text-[11px] leading-relaxed text-faint">
          Guided Opt-Out starts at the broker’s home page. Follow the privacy or “Do Not Sell” link in the site’s own footer.
          {registryOptOutUrl && (
            <>
              {' '}
              Link on record, for reference:{' '}
              <span className="font-mono break-all text-muted select-text">{registryOptOutUrl}</span>
            </>
          )}
        </p>
      )}
      <p className="mt-1 text-[11px] text-faint">
        The listing link can include the name or detail being looked up. You submit every form yourself.
      </p>
    </div>
  );
}
