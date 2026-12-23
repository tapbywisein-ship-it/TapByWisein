import { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { EASE_PREMIUM } from '@/lib/motion';
import { BrandMark } from './primitives';

/** When the "tap" opens the film, in seconds after load. */
const TAP_AT = 0.9;
const REVEAL = 1.5;

export default function Hero() {
  const reduce = useReducedMotion();
  const videoRef = useRef<HTMLVideoElement>(null);

  // The film plays non-stop on a loop. play() backs up autoPlay, and the story
  // restarts from its first frame at the moment the tap opens it.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    void v.play().catch(() => {});
    if (reduce) return;
    const t = setTimeout(() => {
      v.currentTime = 0;
      void v.play().catch(() => {});
    }, TAP_AT * 1000);
    return () => clearTimeout(t);
  }, [reduce]);

  return (
    <section id="top" className="lp-hero relative bg-[#0A0E2E]">
      {/* The film carries its own words, so the page puts none over it. */}
      <h1 className="sr-only">TapByWisein: one tap to share who you are</h1>

      {/* Fills the screen on laptops and desktops; edge to edge at full 16:9 on phones */}
      <div className="lp-film relative overflow-hidden">
        <motion.div
          className="absolute inset-0"
          initial={reduce ? false : { clipPath: 'circle(0% at 50% 50%)' }}
          animate={{ clipPath: 'circle(75% at 50% 50%)' }}
          transition={{ duration: REVEAL, delay: TAP_AT, ease: [0.7, 0, 0.2, 1] }}
        >
          <video
            ref={videoRef}
            className="h-full w-full object-cover"
            poster="/landing/walk-poster.jpg"
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            aria-label="Film: two professionals meet at an event and connect by tapping a TapByWisein card on a phone"
          >
            {/* Full 1080p where the film fills a large screen; a lighter 720p copy for phones */}
            <source src="/walk.mp4" type="video/mp4" media="(min-width: 768px)" />
            <source src="/walk-720.mp4" type="video/mp4" />
          </video>
        </motion.div>

        {/* Keeps the menu readable where it sits on the film's bright top edge */}
        <div className="lp-film-scrim pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[#0A0E2E]/70 to-transparent" />

        {/* The tap: the mark pulses, then the film ripples open from it */}
        {!reduce && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.5, delay: TAP_AT + 0.25 }}
          >
            <motion.div
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: [0.6, 1, 0.86], opacity: 1 }}
              transition={{ duration: TAP_AT, times: [0, 0.6, 1], ease: EASE_PREMIUM }}
              className="relative"
            >
              <span className="absolute inset-[-40%] rounded-full bg-[#1981FE]/40 blur-2xl" />
              <BrandMark className="relative h-16 w-16 md:h-20 md:w-20" />
            </motion.div>
            {[0, 0.15, 0.3].map((d) => (
              <motion.span
                key={d}
                className="absolute h-24 w-24 rounded-full border border-[#9DCAFF]"
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 9, opacity: [0, 0.8, 0] }}
                transition={{ duration: 1.4, delay: TAP_AT - 0.1 + d, ease: [0.16, 1, 0.3, 1] }}
              />
            ))}
          </motion.div>
        )}
      </div>
    </section>
  );
}
