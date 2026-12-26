import type { ReactNode } from 'react';

/** Page padding and maximum width shared by all views. */
export const View = ({ children }: { children: ReactNode }) => (
  <div className="mx-auto max-w-[1400px] space-y-4 p-6">{children}</div>
);
