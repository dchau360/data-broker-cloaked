import { useId } from 'react';

/** Faceted shield with a keyhole. */
export function BrandMark({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="#a78bfa" />
          <stop offset="1" stopColor="#5b3df5" />
        </linearGradient>
      </defs>
      <path d="M16 2 28 6.5v9C28 22.8 23 27.8 16 30 9 27.8 4 22.8 4 15.5v-9L16 2Z" fill={`url(#${id})`} />
      <path d="M16 2v28C9 27.8 4 22.8 4 15.5v-9L16 2Z" fill="#fff" fillOpacity="0.14" />
      <path d="M16 9.5a4 4 0 0 1 2 7.46V21.5a2 2 0 0 1-4 0v-4.54a4 4 0 0 1 2-7.46Z" fill="#0a0b0f" />
    </svg>
  );
}
