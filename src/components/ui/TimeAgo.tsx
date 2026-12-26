import { useEffect, useState } from 'react';
import { formatDateTime, formatRelative } from '../../lib/format';

/** Relative time that keeps itself current; the exact time is in its tooltip. */
export function TimeAgo({ iso, className }: { iso: string; className?: string }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time dateTime={iso} title={formatDateTime(iso)} className={className}>
      {formatRelative(iso)}
    </time>
  );
}
