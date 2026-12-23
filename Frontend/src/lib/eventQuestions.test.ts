import { describe, it, expect } from 'vitest';
import {
  countWords,
  getQuestionWordLimit,
  LONG_ANSWER_MAX_WORDS,
  SHORT_ANSWER_MAX_WORDS,
  wordLimitExceeded,
} from './eventQuestions';
import type { EventQuestion } from '@/services/events.service';

const makeQuestion = (id: string, type: EventQuestion['type']): EventQuestion => ({
  id,
  eventId: 'evt-1',
  prompt: `Question ${id}`,
  type,
  options: null,
  required: false,
  position: 0,
});

describe('eventQuestions word limit helpers', () => {
  it('distinguishes short answer (50 words) and long answer (300 words) limits', () => {
    expect(SHORT_ANSWER_MAX_WORDS).toBe(50);
    expect(LONG_ANSWER_MAX_WORDS).toBe(300);
    expect(getQuestionWordLimit('TEXT')).toBe(50);
    expect(getQuestionWordLimit('TEXTAREA')).toBe(300);
    expect(getQuestionWordLimit('YES_NO')).toBeNull();
    expect(getQuestionWordLimit('MULTIPLE_CHOICE')).toBeNull();
    expect(getQuestionWordLimit('SELECT')).toBeNull();
  });

  it('flags answers exceeding their word limits and ignores choice types', () => {
    const questions: EventQuestion[] = [
      makeQuestion('short', 'TEXT'),
      makeQuestion('long', 'TEXTAREA'),
      makeQuestion('yn', 'YES_NO'),
    ];

    const okAnswers = {
      short: Array.from({ length: 50 }, (_, i) => `w${i}`).join(' '),
      long: Array.from({ length: 300 }, (_, i) => `w${i}`).join(' '),
      yn: 'Yes',
    };
    expect(wordLimitExceeded(questions, okAnswers)).toEqual([]);

    const badShort = {
      short: Array.from({ length: 51 }, (_, i) => `w${i}`).join(' '),
      long: 'concise summary',
    };
    expect(wordLimitExceeded(questions, badShort).map((q) => q.id)).toEqual(['short']);

    const badLong = {
      short: 'brief',
      long: Array.from({ length: 301 }, (_, i) => `w${i}`).join(' '),
    };
    expect(wordLimitExceeded(questions, badLong).map((q) => q.id)).toEqual(['long']);
    expect(countWords('   hello   world  ')).toBe(2);
    expect(countWords('   ')).toBe(0);
  });
});
