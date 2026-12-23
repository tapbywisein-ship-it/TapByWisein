import type { EventQuestion, EventQuestionType } from '@/services/events.service';

export const SHORT_ANSWER_MAX_WORDS = 30;
export const LONG_ANSWER_MAX_WORDS = 300;

/** Answers as typed in the form, keyed by question id. */
export type AnswerMap = Record<string, string>;

/** Count whitespace-delimited words in a response. */
export const countWords = (text: string): number => {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
};

/** Word limit for open-ended question types (null for choice types). */
export const getQuestionWordLimit = (type: EventQuestionType): number | null => {
  if (type === 'TEXT') return SHORT_ANSWER_MAX_WORDS;
  if (type === 'TEXTAREA') return LONG_ANSWER_MAX_WORDS;
  return null;
};

/** The answers to send with a registration: non-empty ones only. */
export const toAnswerList = (answers: AnswerMap) =>
  Object.entries(answers)
    .filter(([, v]) => v.trim())
    .map(([questionId, answer]) => ({ questionId, answer }));

/** Required questions that don't have an answer yet. */
export const unansweredRequired = (questions: EventQuestion[] | undefined, answers: AnswerMap) =>
  (questions ?? []).filter((q) => q.required && !(answers[q.id] ?? '').trim());

/** Open-ended questions whose current answer exceeds the word limit. */
export const wordLimitExceeded = (questions: EventQuestion[] | undefined, answers: AnswerMap) =>
  (questions ?? []).filter((q) => {
    const limit = getQuestionWordLimit(q.type);
    if (!limit) return false;
    return countWords(answers[q.id] ?? '') > limit;
  });
