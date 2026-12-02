import { describe, expect, it } from 'vitest';
import {
  quizFocusExamples,
  suggestedQuizCount,
  suggestedQuizFormat
} from './quizSetupSuggestions.js';
import {
  defaultQuestionMix,
  formatFromMix,
  suggestedAssessmentType,
  suggestedQuestionMix
} from './quizSetupSuggestions.js';

const step = { title: 'Food chains quiz', description: null, durationMinutes: 10 };

describe('quiz setup suggestions', () => {
  it('follows explicit true/false or essay instructions, with balanced counts for named types', () => {
    expect(
      suggestedQuestionMix({ ...step, description: 'Take a true or false quiz.' }, 5, 'mixed')
    ).toEqual({ multiple_choice: 0, true_false: 5, short_answer: 0, extended_response: 0 });
    expect(
      suggestedQuestionMix(
        { ...step, description: 'Complete short answers and extended responses.' },
        7,
        'written'
      )
    ).toEqual({ multiple_choice: 0, true_false: 0, short_answer: 4, extended_response: 3 });
    expect(
      suggestedQuestionMix({ ...step, description: 'No essays.' }, 5, 'multiple_choice')
        .extended_response
    ).toBe(0);
  });
  it('uses a test default only for a test step, and allows a longer suggested test', () => {
    expect(suggestedAssessmentType({ ...step, title: 'Chapter test' })).toBe('test');
    expect(suggestedAssessmentType({ ...step, title: 'Quiz: test your knowledge' })).toBe('quiz');
    expect(suggestedQuizCount(null, 'mixed', 'balanced', 'test')).toBe(12);
    expect(suggestedQuizCount(45, 'mixed', 'balanced', 'test')).toBe(20);
  });
  it('balances a preset mix without losing questions and understands custom choice and written types', () => {
    const mix = defaultQuestionMix(7, 'mixed');
    expect(mix.multiple_choice + mix.short_answer).toBe(7);
    expect(formatFromMix(mix)).toBe('mixed');
    expect(
      formatFromMix({ multiple_choice: 0, true_false: 4, short_answer: 0, extended_response: 0 })
    ).toBe('multiple_choice');
    expect(
      formatFromMix({ multiple_choice: 0, true_false: 0, short_answer: 2, extended_response: 3 })
    ).toBe('written');
  });
  it('connects the focus examples to the course subject and supports missing subjects', () => {
    expect(quizFocusExamples('Biology')[1]).toBe('Explain or predict what happens.');
    expect(quizFocusExamples('Mathematics')[1]).toBe('Solve a problem in a new situation.');
    expect(quizFocusExamples('Spanish')[0]).toBe('Recall vocabulary and language patterns.');
    expect(quizFocusExamples(null)[0]).toBe('Recall facts and key ideas from this step.');
  });

  it('honors a format requested in the step before suggesting one from the quiz focus', () => {
    expect(
      suggestedQuizFormat({ ...step, description: 'Take a multiple-choice quiz.' }, 'application')
    ).toBe('multiple_choice');
    expect(
      suggestedQuizFormat({ ...step, description: '<p>Use short answers.</p>' }, 'recall')
    ).toBe('written');
    expect(suggestedQuizFormat({ ...step, description: 'No multiple choice.' }, 'recall')).toBe(
      'written'
    );
    expect(suggestedQuizFormat(step, 'recall')).toBe('multiple_choice');
    expect(suggestedQuizFormat(step, 'application')).toBe('mixed');
  });

  it('suggests fewer questions for short steps, written work, and deeper thinking', () => {
    expect(suggestedQuizCount(5, 'multiple_choice', 'standard')).toBeLessThan(
      suggestedQuizCount(10, 'multiple_choice', 'standard')
    );
    expect(suggestedQuizCount(10, 'written', 'standard')).toBeLessThan(
      suggestedQuizCount(10, 'multiple_choice', 'standard')
    );
    expect(suggestedQuizCount(10, 'mixed', 'challenge')).toBeLessThan(
      suggestedQuizCount(10, 'mixed', 'standard')
    );
  });

  it('keeps time-based suggestions small and uses five when no duration is available', () => {
    expect(suggestedQuizCount(null, 'written', 'challenge')).toBe(5);
    expect(suggestedQuizCount(1, 'written', 'challenge')).toBe(2);
    expect(suggestedQuizCount(120, 'multiple_choice', 'standard')).toBe(10);
  });
});
