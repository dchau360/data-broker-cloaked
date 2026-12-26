import { Plus, X } from 'lucide-react';
import { type InputHTMLAttributes, type KeyboardEvent, type ReactNode, useId } from 'react';
import { Button, IconButton } from './Button';
import { Input } from './Fields';

/** Editable list of short texts. The text being typed belongs to the parent, so that saving can include it. */
export function ListEditor({
  title,
  hint,
  noun,
  items,
  onRemove,
  text,
  onText,
  onAdd,
  error,
  inputProps,
  renderExtra,
}: {
  title: string;
  hint?: string;
  /** What one item is, for button names, e.g. "phone number". */
  noun: string;
  items: string[];
  onRemove(item: string): void;
  text: string;
  onText(text: string): void;
  onAdd(): void;
  error?: string;
  inputProps?: InputHTMLAttributes<HTMLInputElement>;
  /** Extra content on an item's row. */
  renderExtra?(item: string, index: number): ReactNode;
}) {
  const titleId = useId();
  const errorId = useId();
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    // Enter adds the item instead of submitting the form around it.
    event.preventDefault();
    onAdd();
  };

  return (
    <div role="group" aria-labelledby={titleId}>
      <h3 id={titleId} className="text-xs font-medium text-muted">
        {title}
      </h3>
      {hint && <p className="mt-0.5 text-[11px] text-faint">{hint}</p>}
      {items.length > 0 && (
        <ul className="mt-1.5 rounded-lg bg-white/3 ring-1 ring-line ring-inset">
          {items.map((item, index) => (
            <li key={item} className="flex min-h-9 items-center gap-2 border-t border-line py-0.5 pr-0.5 pl-3 first:border-t-0">
              <span className="min-w-0 flex-1 text-[13px] break-words select-text">{item}</span>
              {renderExtra?.(item, index)}
              <IconButton icon={X} label={`Remove ${item}`} onClick={() => onRemove(item)} />
            </li>
          ))}
        </ul>
      )}
      <div className="mt-1.5 flex gap-2">
        <Input
          spellCheck={false}
          maxLength={300}
          {...inputProps}
          value={text}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={onKeyDown}
          aria-label={`Add ${noun}`}
          aria-invalid={error !== undefined}
          aria-describedby={error ? errorId : undefined}
        />
        <Button icon={Plus} disabled={!text.trim()} onClick={onAdd} aria-label={`Add ${noun}`}>
          Add
        </Button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-[11px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
