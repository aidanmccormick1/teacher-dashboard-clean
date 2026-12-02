import { useEffect, useId, useRef, useState } from 'react';
import type { AssessmentQuestionType, QuestionMix, QuizPreferences } from '@teacheros/contracts';
import {
  defaultQuestionMix,
  formatFromMix,
  questionTypeLabels,
  questionTypes,
  quizFocusExamples,
  suggestedAssessmentType,
  suggestedQuizCount,
  suggestedQuizFormat,
  suggestedQuestionMix,
  type QuizStepContext
} from '../lib/quizSetupSuggestions.js';
import './QuizSetup.css';

const difficultyDescriptions = {
  support: 'Direct questions, familiar examples, and helpful cues.',
  standard: 'Matches what students learned in this lesson.',
  challenge: 'New examples and deeper thinking at the same grade level.',
  balanced: 'Start with the basics and build to a few challenging questions.'
};
type RawMix = Record<AssessmentQuestionType, string>;
const rawMix = (mix: QuestionMix): RawMix =>
  Object.fromEntries(questionTypes.map((type) => [type, String(mix[type])])) as RawMix;

export function QuizSetup({
  step,
  subject,
  lessonDurationMinutes,
  initialInstruction = '',
  onCreate,
  onDismiss
}: {
  step: QuizStepContext;
  subject?: string | null;
  lessonDurationMinutes?: number | null;
  initialInstruction?: string;
  onCreate: (preferences: QuizPreferences, instruction: string) => void;
  onDismiss: (restoreFocus?: boolean) => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const id = useId();
  const [stage, setStage] = useState<1 | 2>(1);
  const [assessmentType, setAssessmentType] = useState(suggestedAssessmentType(step));
  const [chosenCoverage, setCoverage] = useState<QuizPreferences['coverage'] | null>(null);
  const coverage = chosenCoverage ?? (assessmentType === 'test' ? 'lesson' : 'step');
  const [focus, setFocus] = useState<QuizPreferences['focus'] | null>(null);
  const [chosenFormat, setChosenFormat] = useState<QuizPreferences['format'] | null>(null);
  const [chosenDifficulty, setDifficulty] = useState<QuizPreferences['difficulty'] | null>(null);
  const difficulty = chosenDifficulty ?? (assessmentType === 'test' ? 'balanced' : 'standard');
  const [chosenCount, setChosenCount] = useState<string | null>(null);
  const [customMix, setCustomMix] = useState<RawMix | null>(null);
  const [choiceCount, setChoiceCount] = useState(4);
  const [timeLimit, setTimeLimit] = useState('');
  const [pointsMode, setPointsMode] = useState<QuizPreferences['pointsMode']>('weighted');
  const [notes, setNotes] = useState(initialInstruction);
  const presetFormat = chosenFormat ?? suggestedQuizFormat(step, focus);
  const duration = coverage === 'lesson' ? (lessonDurationMinutes ?? null) : step.durationMinutes;
  const countValue =
    chosenCount ?? String(suggestedQuizCount(duration, presetFormat, difficulty, assessmentType));
  const mix: QuestionMix = customMix
    ? (Object.fromEntries(
        questionTypes.map((type) => [type, Number(customMix[type])])
      ) as QuestionMix)
    : chosenFormat === null
      ? suggestedQuestionMix(step, Number(countValue), presetFormat)
      : defaultQuestionMix(Number(countValue), presetFormat);
  const stepTypes =
    customMix === null &&
    chosenFormat === null &&
    (mix.true_false > 0 || mix.extended_response > 0);
  const count = customMix ? Object.values(mix).reduce((sum, n) => sum + n, 0) : Number(countValue);
  const maxCount = assessmentType === 'test' ? 40 : 20;
  const validMix =
    !customMix ||
    questionTypes.every(
      (type) =>
        customMix[type] !== '' &&
        Number.isInteger(mix[type]) &&
        mix[type] >= 0 &&
        mix[type] <= maxCount
    );
  const validCount =
    (customMix !== null || countValue !== '') &&
    validMix &&
    Number.isInteger(count) &&
    count >= 2 &&
    count <= maxCount;
  const validTime =
    !timeLimit ||
    (Number.isInteger(Number(timeLimit)) && Number(timeLimit) >= 1 && Number(timeLimit) <= 180);
  const [recallExample, applicationExample] = quizFocusExamples(subject);
  const label = assessmentType === 'test' ? 'Test' : 'Quiz';
  useEffect(() => {
    const element = panel.current!;
    const onToggle = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') dismiss.current(false);
    };
    element.addEventListener('toggle', onToggle);
    element.showPopover();
    heading.current?.focus();
    return () => {
      element.removeEventListener('toggle', onToggle);
      if (element.isConnected && element.matches(':popover-open')) element.hidePopover();
    };
  }, []);
  useEffect(() => {
    heading.current?.focus();
  }, [stage]);
  return (
    <section
      {...{ popover: 'auto' }}
      ref={panel}
      className="lesson-quiz-setup"
      role="dialog"
      aria-labelledby={`${id}-title`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onDismiss(true);
        }
      }}
    >
      <header>
        <strong id={`${id}-title`}>{label}</strong>
        <span>{stage} of 2</span>
        <button type="button" className="secondary" onClick={() => onDismiss(true)}>
          Close
        </button>
      </header>
      <p className="quiz-setup-context" title={step.title}>
        {step.title}
      </p>
      <div className="quiz-setup-question" key={stage}>
        {stage === 1 ? (
          <>
            <div className="quiz-setup-assessment" role="group" aria-label="Assessment type">
              {(['quiz', 'test'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  className="secondary"
                  aria-pressed={assessmentType === type}
                  onClick={() => setAssessmentType(type)}
                >
                  {type === 'quiz' ? 'Quiz' : 'Test'}
                </button>
              ))}
            </div>
            <div className="quiz-setup-difficulty">
              <label htmlFor={`${id}-coverage`}>Cover</label>
              <select
                id={`${id}-coverage`}
                value={coverage}
                onChange={(event) => setCoverage(event.target.value as QuizPreferences['coverage'])}
              >
                <option value="step">This step</option>
                <option value="lesson">Whole lesson</option>
              </select>
            </div>
          </>
        ) : null}
        <h3 ref={heading} tabIndex={-1}>
          {stage === 1
            ? assessmentType === 'test'
              ? 'What should this test assess?'
              : 'What should the quiz test?'
            : 'How should students answer?'}
        </h3>
        {stage === 1 ? (
          <div className="quiz-setup-choices" role="group" aria-label="Assessment focus">
            {(
              [
                ['recall', 'Remember the basics', recallExample],
                ['application', 'Use what they learned', applicationExample],
                ['mixed', 'Both', 'Start with the basics, then apply them.']
              ] as const
            ).map(([value, title, description]) => (
              <button
                type="button"
                key={value}
                className="quiz-setup-choice"
                aria-pressed={focus === value}
                onClick={() => {
                  setFocus(value);
                  setStage(2);
                }}
              >
                <strong>{title}</strong>
                <span>{description}</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="quiz-setup-choices" role="group" aria-label="Answer format">
              {(
                [
                  ['multiple_choice', 'Multiple choice', 'Pick an answer from a list.'],
                  ['written', 'Short written answers', 'Write a few words or sentences.'],
                  ['mixed', 'A mix of both', 'Some choices, some written answers.']
                ] as const
              ).map(([value, title, description]) => (
                <button
                  type="button"
                  key={value}
                  className="quiz-setup-choice"
                  aria-pressed={customMix === null && !stepTypes && presetFormat === value}
                  onClick={() => {
                    setChosenFormat(value);
                    setCustomMix(null);
                  }}
                >
                  <strong>{title}</strong>
                  <span>{description}</span>
                </button>
              ))}
            </div>
            {stepTypes ? (
              <p className="quiz-setup-help">
                From this step:{' '}
                {questionTypes
                  .filter((type) => mix[type] > 0)
                  .map((type) => questionTypeLabels[type])
                  .join(', ')}
                .
              </p>
            ) : null}
            <div className="quiz-setup-count">
              <label htmlFor={`${id}-count`}>Number of questions</label>
              <div className="quiz-setup-number">
                <button
                  type="button"
                  className="secondary"
                  aria-label="Fewer questions"
                  disabled={customMix !== null || !validCount || count <= 2}
                  onClick={() => setChosenCount(String(count - 1))}
                >
                  −
                </button>
                <input
                  id={`${id}-count`}
                  type="number"
                  inputMode="numeric"
                  min={2}
                  max={maxCount}
                  step={1}
                  value={customMix ? count : countValue}
                  readOnly={customMix !== null}
                  aria-invalid={!validCount}
                  aria-describedby={`${id}-count-help`}
                  onChange={(event) => setChosenCount(event.target.value)}
                />
                <button
                  type="button"
                  className="secondary"
                  aria-label="More questions"
                  disabled={customMix !== null || !validCount || count >= maxCount}
                  onClick={() => setChosenCount(String(count + 1))}
                >
                  +
                </button>
              </div>
            </div>
            <p
              id={`${id}-count-help`}
              className="quiz-setup-help"
              role={!validCount ? 'alert' : undefined}
            >
              {!validCount
                ? `Use whole numbers and a total of 2 to ${maxCount}.`
                : customMix
                  ? 'Total of your question mix below.'
                  : chosenCount === null && duration && duration > 0
                    ? `Suggested for ${duration} minutes.`
                    : `Choose 2 to ${maxCount} questions.`}
            </p>
            <div className="quiz-setup-difficulty">
              <label htmlFor={`${id}-difficulty`}>Difficulty for students</label>
              <select
                id={`${id}-difficulty`}
                value={difficulty}
                aria-describedby={`${id}-difficulty-help`}
                onChange={(event) =>
                  setDifficulty(event.target.value as QuizPreferences['difficulty'])
                }
              >
                <option value="support">Extra support</option>
                <option value="standard">At lesson level</option>
                <option value="challenge">More challenge</option>
                <option value="balanced">Build in difficulty</option>
              </select>
            </div>
            <p id={`${id}-difficulty-help`} className="quiz-setup-help">
              {difficultyDescriptions[difficulty]}
            </p>
            <details className="quiz-setup-more">
              <summary>More options</summary>
              <label className="quiz-setup-check">
                <input
                  type="checkbox"
                  checked={customMix !== null}
                  onChange={(event) => {
                    if (event.target.checked)
                      setCustomMix(rawMix(validCount ? mix : defaultQuestionMix(5, presetFormat)));
                    else {
                      if (validCount) setChosenCount(String(count));
                      setCustomMix(null);
                    }
                  }}
                />
                Custom question mix
              </label>
              {customMix ? (
                <fieldset className="quiz-setup-mix">
                  <legend>Questions of each type</legend>
                  {questionTypes.map((type) => (
                    <label key={type}>
                      <span>{questionTypeLabels[type]}</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={maxCount}
                        step={1}
                        value={customMix[type]}
                        aria-invalid={
                          customMix[type] === '' ||
                          !Number.isInteger(mix[type]) ||
                          mix[type] < 0 ||
                          mix[type] > maxCount
                        }
                        onChange={(event) =>
                          setCustomMix({ ...customMix, [type]: event.target.value })
                        }
                      />
                    </label>
                  ))}
                </fieldset>
              ) : null}
              {mix.multiple_choice > 0 ? (
                <label className="quiz-setup-option">
                  <span>Choices per question</span>
                  <select
                    aria-label="Choices per question"
                    value={choiceCount}
                    onChange={(event) => setChoiceCount(Number(event.target.value))}
                  >
                    {[3, 4, 5].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className="quiz-setup-option">
                <span>Time limit (minutes)</span>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={timeLimit}
                  placeholder="No limit"
                  aria-invalid={!validTime}
                  aria-describedby={!validTime ? `${id}-time-help` : undefined}
                  onChange={(event) => setTimeLimit(event.target.value)}
                />
              </label>
              {!validTime ? (
                <p id={`${id}-time-help`} className="quiz-setup-help" role="alert">
                  Use 1 to 180 whole minutes, or leave blank.
                </p>
              ) : null}
              <label className="quiz-setup-option">
                <span>Points</span>
                <select
                  aria-label="Points"
                  value={pointsMode}
                  onChange={(event) =>
                    setPointsMode(event.target.value as QuizPreferences['pointsMode'])
                  }
                >
                  <option value="weighted">By question type</option>
                  <option value="equal">One point each</option>
                </select>
              </label>
              <p className="quiz-setup-help">
                {pointsMode === 'equal'
                  ? 'Every question is worth one point.'
                  : 'Choice: 1 · Short answer: 2 · Extended response: 4'}
              </p>
              <label className="quiz-setup-notes">
                <span>Include or avoid</span>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Focus on the main objective. Avoid trick questions."
                />
              </label>
            </details>
          </>
        )}
      </div>
      {stage === 2 ? (
        <footer>
          <button type="button" className="secondary" onClick={() => setStage(1)}>
            Back
          </button>
          <button
            type="button"
            className="lesson-resource-primary"
            disabled={!focus || !validCount || !validTime}
            onClick={() => {
              if (focus && validCount && validTime)
                onCreate(
                  {
                    focus,
                    format: formatFromMix(mix),
                    questionCount: count,
                    difficulty,
                    assessmentType,
                    coverage,
                    questionMix: mix,
                    choiceCount,
                    timeLimitMinutes: timeLimit ? Number(timeLimit) : null,
                    pointsMode
                  },
                  notes
                );
            }}
          >
            Create {assessmentType}
          </button>
        </footer>
      ) : null}
    </section>
  );
}
