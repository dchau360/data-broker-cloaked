import { Info } from 'lucide-react';
import { useId } from 'react';

/** Info icon that explains the label beside it on hover or focus. */
export function InfoTip({ label, text }: { label: string; text: string }) {
  const id = useId();
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-label={`About ${label}`}
        aria-describedby={id}
        className="rounded-full p-0.5 text-faint hover:text-ink"
      >
        <Info className="size-3" aria-hidden />
      </button>
      <span
        id={id}
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-10 mb-1.5 w-56 -translate-x-1/2 rounded-lg border border-line-strong bg-hover px-3 py-2 text-xs leading-relaxed font-normal text-muted opacity-0 shadow-xl transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}
