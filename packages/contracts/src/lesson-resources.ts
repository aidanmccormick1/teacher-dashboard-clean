import { z } from 'zod';

export const LessonResourceKindSchema = z.enum(['quiz', 'worksheet', 'video']);
export const AssessmentQuestionTypeSchema = z.enum([
  'multiple_choice',
  'true_false',
  'short_answer',
  'extended_response'
]);
export type AssessmentQuestionType = z.infer<typeof AssessmentQuestionTypeSchema>;
export const QuestionMixSchema = z.object({
  multiple_choice: z.number().int().min(0).max(40),
  true_false: z.number().int().min(0).max(40),
  short_answer: z.number().int().min(0).max(40),
  extended_response: z.number().int().min(0).max(40)
});
export type QuestionMix = z.infer<typeof QuestionMixSchema>;
export const QuizPreferencesSchema = z
  .object({
    focus: z.enum(['recall', 'application', 'mixed']),
    format: z.enum(['multiple_choice', 'written', 'mixed']),
    questionCount: z.number().int().min(2).max(40),
    difficulty: z.enum(['support', 'standard', 'challenge', 'balanced']).default('standard'),
    assessmentType: z.enum(['quiz', 'test']).default('quiz'),
    coverage: z.enum(['step', 'lesson']).default('step'),
    questionMix: QuestionMixSchema.nullable().default(null),
    choiceCount: z.number().int().min(3).max(5).default(4),
    timeLimitMinutes: z.number().int().min(1).max(180).nullable().default(null),
    pointsMode: z.enum(['equal', 'weighted']).default('weighted')
  })
  .superRefine((value, context) => {
    if (value.assessmentType === 'quiz' && value.questionCount > 20)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'A quiz can have up to 20 questions.'
      });
    if (!value.questionMix) return;
    const mix = value.questionMix;
    const choices = mix.multiple_choice + mix.true_false;
    const written = mix.short_answer + mix.extended_response;
    if (choices + written !== value.questionCount)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Question mix must match the total.'
      });
    const format = choices && written ? 'mixed' : choices ? 'multiple_choice' : 'written';
    if (format !== value.format)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Question mix must match the answer format.'
      });
  });
export type QuizPreferences = z.infer<typeof QuizPreferencesSchema>;
export const LessonResourceQuestionSchema = z.object({
  questionType: AssessmentQuestionTypeSchema.nullable().optional(),
  prompt: z.string().trim().min(1).max(2400),
  options: z.array(z.string().trim().min(1).max(600)).max(6),
  answer: z.string().max(2400),
  explanation: z.string().max(2400),
  points: z.number().int().min(0).max(100),
  answerLines: z.number().int().min(0).max(12)
});
export const LessonResourceDocumentSchema = z.object({
  assessmentType: z.enum(['quiz', 'test']).nullable().optional(),
  timeLimitMinutes: z.number().int().min(1).max(180).nullable().optional(),
  title: z.string().trim().min(1).max(240),
  instructions: z.string().max(3000),
  questions: z.array(LessonResourceQuestionSchema).min(1).max(40)
});
export const HobieLessonAdditionFieldsSchema = z.object({
  title: z.string().trim().min(1).max(240),
  description: z.string().max(3000),
  durationMinutes: z.number().int().min(1).max(120),
  resourceKind: z.enum(['quiz', 'worksheet']).nullable(),
  document: LessonResourceDocumentSchema.nullable()
});
export const HobieLessonAdditionSchema = HobieLessonAdditionFieldsSchema.refine(
  (value) => Boolean(value.resourceKind) === Boolean(value.document),
  'A quiz or worksheet needs its document.'
);
export const HobieLessonAdditionApplySchema = z.object({
  requestId: z.string().uuid(),
  expectedRevision: z.number().int().nonnegative(),
  addition: HobieLessonAdditionSchema
});
export type HobieLessonAddition = z.infer<typeof HobieLessonAdditionSchema>;
export const LessonResourceVideoSchema = z.object({
  title: z.string().min(1).max(300),
  url: z.string().url().max(2000),
  source: z.string().max(200),
  description: z.string().max(1500)
});
export const LessonResourceSchema = z.object({
  id: z.string().uuid(),
  lessonId: z.string().uuid(),
  segmentId: z.string().uuid(),
  kind: LessonResourceKindSchema,
  status: z.enum(['generating', 'ready', 'failed']),
  revision: z.number().int().nonnegative(),
  document: LessonResourceDocumentSchema.nullable(),
  video: LessonResourceVideoSchema.nullable(),
  error: z.string().nullable(),
  updatedAt: z.string()
});
export const PublicResourceDocumentSchema = LessonResourceDocumentSchema.extend({
  questions: z.array(LessonResourceQuestionSchema.omit({ answer: true, explanation: true }))
});
export const PublicLessonResourceSchema = LessonResourceSchema.omit({
  document: true,
  error: true
}).extend({
  document: PublicResourceDocumentSchema.nullable()
});
export const LessonResourceGenerateSchema = z.object({
  segmentId: z.string().uuid(),
  kind: LessonResourceKindSchema,
  instruction: z.string().trim().max(1000).default(''),
  quizPreferences: QuizPreferencesSchema.optional()
});
export const LessonResourceUpdateSchema = z.object({
  expectedRevision: z.number().int().nonnegative(),
  document: LessonResourceDocumentSchema
});
export const LessonResourceReviseSchema = z.object({
  expectedRevision: z.number().int().nonnegative(),
  questionIndex: z.number().int().min(0).max(39),
  instruction: z.string().trim().min(3).max(1000)
});
export type LessonResource = z.infer<typeof LessonResourceSchema>;
export type LessonResourceKind = z.infer<typeof LessonResourceKindSchema>;
export type LessonResourceDocument = z.infer<typeof LessonResourceDocumentSchema>;
export type LessonResourceQuestion = z.infer<typeof LessonResourceQuestionSchema>;
export type PublicLessonResource = z.infer<typeof PublicLessonResourceSchema>;
