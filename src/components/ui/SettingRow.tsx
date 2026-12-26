import type { ReactNode } from 'react';

/** A list item with a title and description on the left and a control on the right. */
export function SettingRow({ title, description, control }: { title: string; description: string; control: ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-6 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-0.5 text-xs text-faint">{description}</p>
      </div>
      {control}
    </li>
  );
}
