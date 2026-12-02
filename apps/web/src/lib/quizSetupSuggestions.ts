import type { AssessmentQuestionType, QuestionMix, QuizPreferences } from '@teacheros/contracts';

export const questionTypeLabels: Record<AssessmentQuestionType, string> = {
  multiple_choice: 'Multiple choice',
  true_false: 'True or false',
  short_answer: 'Short answer',
  extended_response: 'Extended response'
};
export const questionTypes = Object.keys(questionTypeLabels) as AssessmentQuestionType[];
export function defaultQuestionMix(count: number, format: QuizPreferences['format']): QuestionMix {
  return {
    multiple_choice:
      format === 'multiple_choice' ? count : format === 'mixed' ? Math.ceil(count / 2) : 0,
    true_false: 0,
    short_answer: format === 'written' ? count : format === 'mixed' ? Math.floor(count / 2) : 0,
    extended_response: 0
  };
}
export function formatFromMix(mix: QuestionMix): QuizPreferences['format'] {
  const choices = mix.multiple_choice + mix.true_false;
  const written = mix.short_answer + mix.extended_response;
  return choices && written ? 'mixed' : choices ? 'multiple_choice' : 'written';
}
export function suggestedQuestionMix(
  step: QuizStepContext,
  count: number,
  format: QuizPreferences['format']
): QuestionMix {
  const text = `${step.title} ${step.description ?? ''}`.replace(/<[^>]*>/g, ' ').toLowerCase();
  const patterns: Record<AssessmentQuestionType, RegExp> = {
    multiple_choice: /\b(?:multiple[- ]choice|mcqs?)\b/,
    true_false: /\btrue\s*(?:or|\/|-)\s*false\b/,
    short_answer: /\bshort[- ]answers?\b/,
    extended_response: /\b(?:essays?|extended[- ]responses?|long[- ]answers?)\b/
  };
  const requested = questionTypes.filter(
    (type) =>
      patterns[type].test(text) &&
      !new RegExp(
        `\\b(?:no|without|avoid)\\s+(?:${patterns[type].source.replace(/\\b/g, '')})`,
        'i'
      ).test(text)
  );
  if (!requested.length) return defaultQuestionMix(count, format);
  const result: QuestionMix = {
    multiple_choice: 0,
    true_false: 0,
    short_answer: 0,
    extended_response: 0
  };
  requested.forEach((type, index) => {
    result[type] =
      Math.floor(count / requested.length) + (index < count % requested.length ? 1 : 0);
  });
  return result;
}
export function suggestedAssessmentType(step: QuizStepContext): 'quiz' | 'test' {
  return !/\bquiz(?:zes)?\b/i.test(step.title) && /\b(?:test|exam)\b/i.test(step.title)
    ? 'test'
    : 'quiz';
}

export type QuizStepContext = {
  title: string;
  description: string | null;
  durationMinutes: number | null;
};

export function quizFocusExamples(subject: string | null | undefined) {
  if (/\b(math(?:s|ematics)?|algebra|geometry|calculus)\b/i.test(subject ?? ''))
    return ['Recall facts, formulas, and methods.', 'Solve a problem in a new situation.'];
  if (/\b(science|biology|chemistry|physics)\b/i.test(subject ?? ''))
    return ['Recall key terms and scientific ideas.', 'Explain or predict what happens.'];
  if (/\b(history|geography|social studies|humanities)\b/i.test(subject ?? ''))
    return ['Recall key people, places, and events.', 'Use evidence to explain or compare.'];
  if (/\b(language|english|spanish|french|german|literacy|esl|efl)\b/i.test(subject ?? ''))
    return ['Recall vocabulary and language patterns.', 'Use the language in a new situation.'];
  return ['Recall facts and key ideas from this step.', 'Use what they learned in a new example.'];
}

export function suggestedQuizFormat(
  step: QuizStepContext,
  focus: QuizPreferences['focus'] | null
): QuizPreferences['format'] {
  const text = `${step.title} ${step.description ?? ''}`.replace(/<[^>]*>/g, ' ');
  if (/\b(?:no|without|avoid)\s+multiple[- ]choice\b/i.test(text)) return 'written';
  if (/\b(?:multiple[- ]choice|mcqs?)\b/i.test(text)) return 'multiple_choice';
  if (/\b(?:short[- ]answers?|written answers?|in writing)\b/i.test(text)) return 'written';
  return focus === 'recall' ? 'multiple_choice' : 'mixed';
}

export function suggestedQuizCount(
  durationMinutes: number | null,
  format: QuizPreferences['format'],
  difficulty: QuizPreferences['difficulty'],
  assessmentType: 'quiz' | 'test' = 'quiz'
) {
  if (!durationMinutes || durationMinutes < 0) return assessmentType === 'test' ? 12 : 5;
  const minutesPerQuestion = format === 'multiple_choice' ? 1 : format === 'written' ? 2 : 1.5;
  const difficultyFactor =
    difficulty === 'challenge'
      ? 1.5
      : difficulty === 'support'
        ? 1.25
        : difficulty === 'balanced'
          ? 1.2
          : 1;
  return Math.max(
    2,
    Math.min(
      assessmentType === 'test' ? 20 : 10,
      Math.floor(durationMinutes / minutesPerQuestion / difficultyFactor)
    )
  );
}
