import type { ReactNode } from 'react';
import { REGISTRY_LICENSE } from '../../../shared/registry';

/** A Markdown link, bold text, code, or a plain address. Everything else stays as it is written. */
const INLINE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*(.+?)\*\*|`([^`]+)`|(https:\/\/[^\s<>()[\]"'`]+)/g;

/** Builds React elements only, so nothing in the third-party text can become markup. Only `https:` links open. */
function InlineText({ text, openUrl }: { text: string; openUrl(url: string): void }) {
  const link = (key: number, url: string, label: string) => (
    <button
      key={key}
      type="button"
      title={url}
      onClick={() => openUrl(url)}
      className="inline text-left wrap-anywhere text-accent-soft underline-offset-2 hover:underline"
    >
      {label}
    </button>
  );
  const parts: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, label, target, bold, code, address] = match;
    parts.push(text.slice(end, match.index));
    end = match.index + whole.length;
    if (target) {
      parts.push(target.startsWith('https:') ? link(match.index, target, label!) : `${label} (${target})`);
    } else if (bold) {
      parts.push(
        <strong key={match.index} className="font-semibold text-ink">
          {bold}
        </strong>,
      );
    } else if (code) {
      parts.push(
        <code key={match.index} className="rounded bg-white/6 px-1 font-mono text-[11px]">
          {code}
        </code>,
      );
    } else if (address) {
      const url = address.replace(/[.,;:!?*]+$/, '');
      parts.push(link(match.index, url, url), address.slice(url.length));
    }
  }
  parts.push(text.slice(end));
  return <>{parts}</>;
}

const STEP = /^\s*(\d+)[.)]\s+(.*)$/;

const linesOf = (instructions: string): string[] => instructions.split('\n').filter((line) => line.trim());

/** How many numbered steps there are. */
export const countSteps = (instructions: string): number => linesOf(instructions).filter((line) => STEP.test(line)).length;

/** The registry's opt-out steps, one line at a time. */
export function RemovalInstructions({
  instructions,
  source,
  openUrl,
}: {
  instructions: string;
  source?: string;
  openUrl(url: string): void;
}) {
  return (
    <div className="rounded-xl bg-card p-4 ring-1 ring-line ring-inset">
      <ol className="space-y-2.5 text-xs leading-relaxed text-muted select-text">
        {linesOf(instructions).map((line, index) => {
          const [, number, step] = STEP.exec(line) ?? [];
          return (
            <li key={index} className="flex gap-2.5">
              {number && (
                <span className="mt-px grid size-5 shrink-0 place-items-center rounded-full bg-accent/12 text-[11px] font-semibold text-accent-soft tabular-nums">
                  {number}
                </span>
              )}
              <span className="min-w-0 flex-1 break-words">
                <InlineText text={step ?? line.replace(/^\s*(?:[-*]|#+)\s+/, '')} openUrl={openUrl} />
              </span>
            </li>
          );
        })}
      </ol>
      {source && (
        <p className="mt-3 border-t border-line pt-2.5 text-[11px] text-faint">
          From {source}, {REGISTRY_LICENSE}. Sites change, so follow what the page itself says.
        </p>
      )}
    </div>
  );
}
