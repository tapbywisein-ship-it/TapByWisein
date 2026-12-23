import { useId } from 'react';

/** The blue "T" from the TapByWisein logo, drawn as SVG so it stays sharp at any size. */
export function BrandMark({ className = 'h-7 w-7' }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`tm-${id}`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#5AA8FF" />
          <stop offset="1" stopColor="#1981FE" />
        </linearGradient>
      </defs>
      <rect x="2.5" y="3.5" width="27" height="8.5" rx="4.25" fill={`url(#tm-${id})`} />
      <path d="M11.6 7.8h8.8l-1.7 18.4a2.75 2.75 0 0 1-5.4 0z" fill={`url(#tm-${id})`} />
    </svg>
  );
}

/** Mark + "Tap By wiseIN" lockup, matching the logo the app uses. */
export function Wordmark({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const text = tone === 'light' ? 'text-white' : 'text-[#14171F]';
  const sub = tone === 'light' ? 'text-white/85' : 'text-[#14171F]/75';
  return (
    <span className="flex items-center gap-2">
      <BrandMark className="h-7 w-7" />
      <span className={`text-[22px] font-bold tracking-[-0.04em] ${text}`}>Tap</span>
      <span className={`flex flex-col text-[9px] font-semibold leading-[1.05] ${sub}`}>
        <span>By</span>
        <span>wiseIN</span>
      </span>
    </span>
  );
}
