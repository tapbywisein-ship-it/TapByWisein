import { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { Calendar, CheckCircle2, Clock, MapPin, Tag, Ticket, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EventQuestionsForm } from '@/components/EventQuestionsForm';
import { toAnswerList, unansweredRequired, wordLimitExceeded, type AnswerMap } from '@/lib/eventQuestions';
import { useAppStore } from '@/store/appStore';
import { useRegisterForEvent, useEventQuestions } from '@/hooks/useEvents';
import { getRegistrationPricing } from '@/lib/ticketPricing';
import type { Event } from '@/services/events.service';

/**
 * The "Register" popup for free events, moved out of the attendee Events page
 * so the event browser can use it on both Events pages.
 * It asks the host's custom questions (EventQuestionsForm, shared with the event page), registers,
 * then shows the QR ticket. Render it with key={event.id} so each event
 * starts fresh. It is drawn on document.body so no parent layout can clip it.
 */
export const QuickRegisterModal = ({ event, onClose }: { event: Event; onClose: () => void }) => {
  const user = useAppStore((s) => s.user);
  const registerMutation = useRegisterForEvent();
  const { data: questions } = useEventQuestions(event.id, true);
  const [step, setStep] = useState<'confirm' | 'success'>('confirm');
  const [registrationId, setRegistrationId] = useState<string | null>(null);
  const [registrationStatus, setRegistrationStatus] = useState<string>('REGISTERED');
  const [answers, setAnswers] = useState<AnswerMap>({});
  const missingRequired = unansweredRequired(questions, answers);
  const overWordLimit = wordLimitExceeded(questions, answers);

  const handleRegister = async () => {
    const answerArr = toAnswerList(answers);
    const res = await registerMutation.mutateAsync({
      eventId: event.id,
      answers: answerArr.length > 0 ? answerArr : undefined,
    });
    const reg = (res as { data?: { registration?: { id?: string; status?: string }; status?: string } })?.data;
    const regId = reg?.registration?.id ?? null;
    const status = reg?.registration?.status ?? reg?.status ?? (event.requiresApproval ? 'PENDING_APPROVAL' : 'REGISTERED');
    setRegistrationId(regId);
    setRegistrationStatus(status);
    setAnswers({});
    setStep('success');
  };

  const qrValue = registrationId
    ? `tapbywisein://registration/${registrationId}`
    : `tapbywisein://event/${event.id}/user/${user?.id}`;

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={(e) => e.target === e.currentTarget && !registerMutation.isPending && onClose()}
    >
      <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }} className="w-full max-w-md">
        <div className="relative rounded-2xl p-4 sm:p-5 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xl border border-white/80 dark:border-white/15 shadow-2xl max-h-[90dvh] overflow-y-auto">
          {!registerMutation.isPending && (
            <button onClick={onClose} aria-label="Close" className="absolute top-3 right-3 p-1.5 rounded-full text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white">
              <X className="w-5 h-5" />
            </button>
          )}

          <AnimatePresence mode="wait">
            {step === 'confirm' && (
              <motion.div key="confirm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <Ticket className="w-8 h-8 text-primary mb-3" />
                <p className="text-sm font-medium text-neutral-600 dark:text-neutral-300">Register for</p>
                <h2 className="text-xl sm:text-2xl font-bold text-neutral-900 dark:text-white mb-5 leading-snug break-words pr-6">
                  {event.title}
                </h2>
                <div className="space-y-2.5 mb-6">
                  {[
                    { icon: Calendar, text: new Date(event.startDate).toLocaleString() },
                    { icon: MapPin, text: event.locationType === 'VIRTUAL' ? 'Online' : (event.city || event.address || 'Venue TBD') },
                    { icon: Tag, text: `Price: ${getRegistrationPricing(event).topLabel}` },
                    {
                      icon: Users,
                      text: event.capacity > 0
                        ? `${event.registeredCount ?? 0} of ${event.capacity} registered`
                        : `${event.registeredCount ?? 0} registered · Unlimited capacity`,
                    },
                  ].map(({ icon: Icon, text }, i) => (
                    <div key={i} className="flex items-center gap-2.5 text-sm font-medium text-neutral-800 dark:text-neutral-200">
                      <Icon className="w-4 h-4 text-primary flex-shrink-0" />
                      <span>{text}</span>
                    </div>
                  ))}
                </div>
                <EventQuestionsForm questions={questions} answers={answers} onChange={setAnswers} className="mb-5" />
                <Button
                  className="w-full"
                  size="lg"
                  onClick={handleRegister}
                  disabled={registerMutation.isPending || missingRequired.length > 0 || overWordLimit.length > 0}
                >
                  {registerMutation.isPending ? (
                    <span className="flex items-center gap-2">
                      <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
                        className="w-4 h-4 border-2 border-primary-foreground border-t-transparent rounded-full" />
                      Processing...
                    </span>
                  ) : 'Confirm Registration'}
                </Button>
              </motion.div>
            )}

            {step === 'success' && (
              <motion.div key="success" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="text-center">
                {registrationStatus === 'PENDING_APPROVAL' ? (
                  <>
                    <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 200 }}
                      className="w-16 h-16 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto mb-4">
                      <Clock className="w-8 h-8" />
                    </motion.div>
                    <h2 className="text-2xl font-bold text-neutral-900 dark:text-white mb-1">Awaiting approval</h2>
                    <p className="text-sm text-neutral-600 dark:text-neutral-300 mb-6">
                      Your registration request has been sent to the organizer. You&apos;ll receive your entry ticket once approved.
                    </p>
                    <div className="flex gap-2">
                      <Button variant="ghost" className="flex-1" onClick={onClose}>Close</Button>
                      <Button className="flex-1" asChild>
                        <Link to={`/event/${event.id}`}>View Event</Link>
                      </Button>
                    </div>
                  </>
                ) : registrationStatus === 'WAITLISTED' ? (
                  <>
                    <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 200 }}
                      className="w-16 h-16 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto mb-4">
                      <Clock className="w-8 h-8" />
                    </motion.div>
                    <h2 className="text-2xl font-bold text-neutral-900 dark:text-white mb-1">You&apos;re on the waitlist</h2>
                    <p className="text-sm text-neutral-600 dark:text-neutral-300 mb-6">
                      We&apos;ll notify you and issue your ticket if a spot opens up.
                    </p>
                    <div className="flex gap-2">
                      <Button variant="ghost" className="flex-1" onClick={onClose}>Close</Button>
                      <Button className="flex-1" asChild>
                        <Link to={`/event/${event.id}`}>View Event</Link>
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 200 }}
                      className="w-16 h-16 rounded-full bg-primary text-primary-foreground flex items-center justify-center mx-auto mb-4">
                      <CheckCircle2 className="w-8 h-8 text-primary-foreground" />
                    </motion.div>
                    <h2 className="text-2xl font-bold text-neutral-900 dark:text-white mb-1">You&apos;re registered!</h2>
                    <p className="text-sm text-neutral-600 dark:text-neutral-300 mb-4">Show your QR code at the gate.</p>
                    <div className="bg-white p-4 rounded-2xl inline-block mb-5 border border-neutral-200">
                      <QRCodeSVG
                        value={qrValue}
                        size={140}
                        bgColor="#ffffff"
                        fgColor="#0D0D0D"
                        level="M"
                      />
                    </div>
                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400 mb-5">
                      Registration ID: {registrationId ?? 'saved'}
                    </p>
                    <div className="flex gap-2">
                      <Button variant="ghost" className="flex-1" onClick={onClose}>Close</Button>
                      <Button className="flex-1" asChild>
                        <Link to={`/event/${event.id}`}>View Ticket</Link>
                      </Button>
                    </div>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </motion.div>,
    document.body
  );
};
