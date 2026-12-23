import { Link } from 'react-router-dom';
import { Wordmark } from './primitives';

const COLUMNS: { title: string; links: { label: string; to: string; external?: boolean }[] }[] = [
  {
    title: 'Product',
    links: [
      { label: 'Tap Card', to: '/tapbywisein/product' },
      { label: 'Events', to: '/events' },
      { label: 'Ambassadors', to: '/ambassadors' },
      { label: 'WiseIN', to: 'https://www.wisein.in/', external: true },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Privacy', to: '/privacy' },
      { label: 'Terms', to: '/terms' },
      { label: 'Refund policy', to: '/refund-policy' },
    ],
  },
];

export default function Footer() {
  return (
    <footer className="relative overflow-hidden bg-white px-4 pt-12 sm:px-5 md:pt-20">
      <div className="mx-auto max-w-[1180px]">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-[2fr_1fr_1fr] md:gap-12">
          <div className="col-span-2 md:col-span-1">
            <Wordmark tone="dark" />
          </div>
          {COLUMNS.map((c) => (
            <div key={c.title}>
              <div className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[#14171F]/70">{c.title}</div>
              <ul className="mt-3 space-y-2.5 sm:mt-4 sm:space-y-3">
                {c.links.map((l) => (
                  <li key={l.label}>
                    {l.external ? (
                      <a href={l.to} target="_blank" rel="noopener noreferrer" className="text-[14.5px] text-[#14171F] transition-colors hover:text-[#1981FE]">
                        {l.label}
                      </a>
                    ) : (
                      <Link to={l.to} className="text-[14.5px] text-[#14171F] transition-colors hover:text-[#1981FE]">
                        {l.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-10 flex flex-col justify-between gap-2 border-t border-[#14171F]/[0.07] py-5 text-[13px] text-[#14171F]/70 sm:mt-16 sm:flex-row sm:py-6">
          <span>© {new Date().getFullYear()} TapByWisein. All rights reserved.</span>
        </div>
      </div>

      <div aria-hidden="true" className="lp-wordmark -mb-[0.12em] whitespace-nowrap text-center text-[clamp(2.5rem,15.2vw,16rem)]">
        TapByWisein
      </div>
    </footer>
  );
}
