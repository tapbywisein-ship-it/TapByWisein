import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { EASE_PREMIUM } from '@/lib/motion';
import { Wordmark } from './primitives';

const LINKS = [
  { to: '/tapbywisein/product', label: 'Tap Card' },
  { to: '/events', label: 'Events' },
  { to: 'https://www.wisein.in/', label: 'WiseIN', external: true },
];

function NavLink({ link, className, onClick }: { link: (typeof LINKS)[number]; className: string; onClick?: () => void }) {
  return link.external ? (
    <a href={link.to} target="_blank" rel="noopener noreferrer" className={className} onClick={onClick}>
      {link.label}
    </a>
  ) : (
    <Link to={link.to} className={className} onClick={onClick}>
      {link.label}
    </Link>
  );
}

export default function Nav() {
  const [open, setOpen] = useState(false);

  return (
    // Scrolls away with the page rather than staying fixed, so it never sits over the film.
    <header className="absolute inset-x-0 top-0 z-50 px-4 pt-3 sm:px-6 sm:pt-4 lg:px-10">
      <nav aria-label="Main" className="flex h-14 items-center justify-between">
        <a href="#top" aria-label="TapByWisein, back to top" onClick={() => setOpen(false)}>
          <Wordmark tone="light" />
        </a>

        <div className="flex items-center gap-1.5 lg:gap-4">
          <ul className="hidden items-center gap-1 lg:flex">
            {LINKS.map((l) => (
              <li key={l.to}>
                <NavLink link={l} className="rounded-full px-3.5 py-2 text-[14.5px] font-medium text-white transition-colors hover:bg-white/[0.07] hover:text-white" />
              </li>
            ))}
          </ul>

          {/* Signed-in visitors never see this: LandingPage sends them to their dashboard */}
          <Link
            to="/login"
            onClick={() => setOpen(false)}
            className="inline-flex h-9 items-center rounded-full bg-[#1981FE] px-4 text-[14px] font-semibold text-white shadow-[0_8px_24px_-8px_rgba(25,129,254,0.75)] transition-colors hover:bg-[#0F6FE6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:h-10 sm:px-5 sm:text-[14.5px]"
          >
            Sign in
          </Link>

          <button
            type="button"
            className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-white hover:bg-white/10 lg:hidden"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {open ? (
                <>
                  <line x1="6" y1="6" x2="18" y2="18" />
                  <line x1="18" y1="6" x2="6" y2="18" />
                </>
              ) : (
                <>
                  <line x1="4" y1="8" x2="20" y2="8" />
                  <line x1="4" y1="16" x2="20" y2="16" />
                </>
              )}
            </svg>
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.3, ease: EASE_PREMIUM }}
            className="lp-glass-dark mt-2 rounded-3xl p-3 shadow-[0_12px_40px_-12px_rgba(6,8,25,0.6)] lg:hidden"
          >
            <ul className="flex flex-col">
              {LINKS.map((l) => (
                <li key={l.to}>
                  <NavLink link={l} onClick={() => setOpen(false)} className="block rounded-2xl px-4 py-3 text-[15px] font-medium text-white hover:bg-white/[0.07]" />
                </li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
