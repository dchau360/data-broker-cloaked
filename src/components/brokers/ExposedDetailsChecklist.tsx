import { Save } from 'lucide-react';
import { useState } from 'react';
import {
  type ChecklistProfile,
  type ExposedDetails,
  type ExposedListing,
  buildChecklist,
  toExposedDetails,
} from '../../../shared/exposed-details';
import { cx } from '../../lib/cx';
import { Button } from '../ui/Button';

/** Lets the user tick exactly what a broker shows about them. What is on record is ticked to begin with. */
export function ExposedDetailsChecklist({
  profile,
  listing,
  isEditing = false,
  busy,
  onSave,
  secondary,
  id,
  className,
}: {
  profile: ChecklistProfile;
  listing: ExposedListing;
  /** True for a listing already on record, where nothing ticked is an answer as well. */
  isEditing?: boolean;
  busy: boolean;
  onSave(details: ExposedDetails): void;
  secondary: { label: string; onClick(): void };
  id?: string;
  /** With a maximum height, the items scroll and the buttons stay in view. */
  className?: string;
}) {
  // Live updates must not change what is on screen while the user is ticking.
  const [checklist] = useState(() => buildChecklist(profile, listing));
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(() => new Set(checklist.checkedIds));
  const { profileItems, otherItems } = checklist;

  const toggle = (itemId: string) =>
    setCheckedIds((current) => {
      const next = new Set(current);
      if (!next.delete(itemId)) next.add(itemId);
      return next;
    });

  return (
    <section id={id} aria-label="Exposed details checklist" className={cx('flex flex-col gap-3 text-xs', className)}>
      <div className="min-h-0 space-y-3 overflow-y-auto p-0.5">
        {profileItems.length > 0 && (
          <fieldset>
            <legend className="mb-1.5 font-medium text-muted">Your Profile Details</legend>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(205px,1fr))] gap-1.5">
              {profileItems.map((item) => {
                const isChecked = checkedIds.has(item.id);
                return (
                  <label
                    key={item.id}
                    title={item.value}
                    className={cx(
                      'flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 ring-1 transition-colors ring-inset',
                      isChecked ? 'bg-danger/10 ring-danger/35' : 'bg-white/3 ring-line hover:bg-white/6',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggle(item.id)}
                      className="size-3.5 shrink-0 accent-danger"
                    />
                    <span className="min-w-0">
                      <span className="block text-[10px] leading-tight text-faint">{item.label}</span>
                      <span className="block truncate leading-snug text-ink">{item.value}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
        {otherItems.length > 0 && (
          <fieldset>
            <legend className="mb-1.5 font-medium text-muted">Other Common Broker Listings</legend>
            <div className="flex flex-wrap gap-1.5">
              {otherItems.map((item) => {
                const isChecked = checkedIds.has(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={isChecked}
                    onClick={() => toggle(item.id)}
                    className={cx(
                      'min-h-6 max-w-full rounded-full px-2.5 py-0.5 text-left text-[11px] font-medium break-words ring-1 transition-colors ring-inset',
                      isChecked ? 'bg-danger/15 text-ink ring-danger/40' : 'bg-white/4 text-muted ring-line-strong hover:bg-white/8',
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant="primary"
          icon={Save}
          busy={busy}
          disabled={!isEditing && !checkedIds.size}
          title={!isEditing && !checkedIds.size ? 'Tick what you saw first' : undefined}
          onClick={() => onSave(toExposedDetails(checklist, checkedIds))}
        >
          Save Exposed Details
        </Button>
        <Button size="sm" disabled={busy} onClick={secondary.onClick}>
          {secondary.label}
        </Button>
        <span className="ml-1 text-[11px] text-faint tabular-nums">{checkedIds.size} selected</span>
      </div>
    </section>
  );
}
