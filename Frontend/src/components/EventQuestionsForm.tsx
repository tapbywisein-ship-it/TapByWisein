import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select as UiSelect,
  SelectContent as UiSelectContent,
  SelectItem as UiSelectItem,
  SelectTrigger as UiSelectTrigger,
  SelectValue as UiSelectValue,
} from '@/components/ui/select';
import type { EventQuestion } from '@/services/events.service';
import {
  countWords,
  getQuestionWordLimit,
  LONG_ANSWER_MAX_WORDS,
  SHORT_ANSWER_MAX_WORDS,
  type AnswerMap,
} from '@/lib/eventQuestions';

/**
 * The host's custom registration questions. Shared by the quick-register
 * popup and the event page, so both ask them the same way.
 */
export const EventQuestionsForm = ({
  questions,
  answers,
  onChange,
  className = '',
}: {
  questions: EventQuestion[] | undefined;
  answers: AnswerMap;
  onChange: (next: AnswerMap) => void;
  className?: string;
}) => {
  if (!questions || questions.length === 0) return null;
  const set = (id: string, value: string) => onChange({ ...answers, [id]: value });

  return (
    <div className={`space-y-3 rounded-card border border-border bg-card/40 p-3 ${className}`}>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        A few questions from the host
      </p>
      {questions.map((q) => {
        const val = answers[q.id] ?? '';
        const wordLimit = getQuestionWordLimit(q.type);
        const words = wordLimit ? countWords(val) : 0;
        const overLimit = wordLimit !== null && words > wordLimit;

        return (
          <div key={q.id} className="space-y-1">
            <label htmlFor={`eq-${q.id}`} className="text-xs font-medium text-foreground">
              {q.prompt}
              {q.required && <span className="ml-0.5 text-rose-500">*</span>}
            </label>
            {q.type === 'TEXTAREA' ? (
              <div className="space-y-1">
                <Textarea
                  id={`eq-${q.id}`}
                  rows={4}
                  placeholder={`Write a detailed response (up to ${LONG_ANSWER_MAX_WORDS} words)…`}
                  value={val}
                  onChange={(e) => set(q.id, e.target.value)}
                  required={q.required}
                  className={overLimit ? 'border-rose-500 focus-visible:ring-rose-500' : ''}
                />
                <div className="flex items-center justify-between text-[11px]">
                  <span className={overLimit ? 'text-rose-500 font-medium' : 'text-muted-foreground'}>
                    {overLimit ? `Exceeds ${LONG_ANSWER_MAX_WORDS}-word limit` : 'Long answer'}
                  </span>
                  <span className={overLimit ? 'text-rose-500 font-semibold' : 'text-muted-foreground'}>
                    {words} / {LONG_ANSWER_MAX_WORDS} words
                  </span>
                </div>
              </div>
            ) : q.type === 'YES_NO' ? (
              <div className="flex gap-2 pt-0.5" role="radiogroup" aria-labelledby={`eq-${q.id}`}>
                {(['Yes', 'No'] as const).map((opt) => {
                  const selected = val === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => set(q.id, opt)}
                      className={`flex-1 h-9 rounded-md border text-xs font-medium transition-colors ${
                        selected
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-background text-foreground hover:bg-muted/50'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            ) : q.type === 'MULTIPLE_CHOICE' && (q.options?.length ?? 0) > 0 ? (
              <div className="space-y-1.5 pt-0.5" role="radiogroup" aria-labelledby={`eq-${q.id}`}>
                {(q.options ?? []).map((opt) => {
                  const selected = val === opt;
                  return (
                    <label
                      key={opt}
                      className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs cursor-pointer transition-colors ${
                        selected
                          ? 'border-primary bg-primary/10 text-foreground font-medium'
                          : 'border-border bg-background text-foreground hover:bg-muted/40'
                      }`}
                    >
                      <input
                        type="radio"
                        name={`eq-${q.id}`}
                        value={opt}
                        checked={selected}
                        onChange={() => set(q.id, opt)}
                        className="accent-primary"
                      />
                      <span>{opt}</span>
                    </label>
                  );
                })}
              </div>
            ) : q.type === 'SELECT' && (q.options?.length ?? 0) > 0 ? (
              <UiSelect value={val} onValueChange={(v) => set(q.id, v)}>
                <UiSelectTrigger id={`eq-${q.id}`}>
                  <UiSelectValue placeholder="Choose…" />
                </UiSelectTrigger>
                <UiSelectContent>
                  {(q.options ?? []).map((opt) => (
                    <UiSelectItem key={opt} value={opt}>
                      {opt}
                    </UiSelectItem>
                  ))}
                </UiSelectContent>
              </UiSelect>
            ) : (
              <div className="space-y-1">
                <Input
                  id={`eq-${q.id}`}
                  placeholder={`Brief answer (up to ${SHORT_ANSWER_MAX_WORDS} words)…`}
                  value={val}
                  onChange={(e) => set(q.id, e.target.value)}
                  required={q.required}
                  className={overLimit ? 'border-rose-500 focus-visible:ring-rose-500' : ''}
                />
                <div className="flex items-center justify-between text-[11px]">
                  <span className={overLimit ? 'text-rose-500 font-medium' : 'text-muted-foreground'}>
                    {overLimit ? `Exceeds ${SHORT_ANSWER_MAX_WORDS}-word limit` : 'Short answer'}
                  </span>
                  <span className={overLimit ? 'text-rose-500 font-semibold' : 'text-muted-foreground'}>
                    {words} / {SHORT_ANSWER_MAX_WORDS} words
                  </span>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
