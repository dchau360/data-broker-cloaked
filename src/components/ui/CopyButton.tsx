import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Button, IconButton } from './Button';

export function CopyButton({
  text,
  label = 'Copy',
  iconOnly = false,
}: {
  text: string;
  /** Visible text, or the accessible name of an icon-only button. */
  label?: string;
  iconOnly?: boolean;
}) {
  const { runAction } = useApp();
  const [isCopied, setIsCopied] = useState(false);
  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setIsCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [isCopied]);

  const copy = () =>
    void runAction('copy', async () => {
      await navigator.clipboard.writeText(text);
      setIsCopied(true);
    });

  const icon = isCopied ? Check : Copy;
  const className = isCopied ? 'text-protected' : undefined;
  if (iconOnly) {
    return <IconButton icon={icon} label={isCopied ? 'Copied' : label} onClick={copy} className={className} />;
  }
  return (
    <Button size="sm" icon={icon} className={className} onClick={copy}>
      <span aria-live="polite">{isCopied ? 'Copied' : label}</span>
    </Button>
  );
}
