import { z } from 'zod';
import {
  HobieLessonAdditionSchema,
  LessonResourceSchema,
  PublicLessonResourceSchema
} from './lesson-resources.js';

export const UuidSchema = z.string().uuid();
export const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const IsoTimeSchema = z.string().regex(/^\d{2}:\d{2}$/);
export const CalendarEventTypeSchema = z.enum([
  'no_school',
  'minimum_day',
  'half_day',
  'early_release',
  'late_start',
  'testing_schedule',
  'special_schedule',
  'other_abnormal',
  // Kept so calendars saved by earlier versions remain readable.
  'testing',
  'other'
]);

export const MeetingDaySchema = z.enum([
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'A-Day',
  'B-Day'
]);

const EndTimeSchema = IsoTimeSchema.nullable().optional().default(null);

function validateMeetingRange(
  value: { time: string | null; endTime: string | null },
  context: z.RefinementCtx
) {
  if (value.time && value.endTime && value.endTime <= value.time) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endTime'],
      message: 'End time must be after start time.'
    });
  }
}

export const SectionMeetingSchema = z
  .object({
    day: MeetingDaySchema,
    // `time` remains the API-compatible start-time field. New UI always labels
    // it Start time; `endTime` is the corresponding persisted end time.
    time: IsoTimeSchema.nullable(),
    endTime: EndTimeSchema,
    room: z.string().nullable()
  })
  .superRefine(validateMeetingRange);

export const ScheduleClassSchema = z
  .object({
    name: z.string().min(1),
    period: z.string().min(1),
    days: z.array(MeetingDaySchema).min(1),
    time: IsoTimeSchema.nullable(),
    endTime: EndTimeSchema,
    room: z.string().nullable(),
    subject: z.string().min(1),
    grade: z.string().optional().default('')
  })
  .superRefine(validateMeetingRange);

export const AssignmentItemSchema = z.object({
  name: z.string().min(1),
  courseName: z.string().min(1),
  dueDate: IsoDateSchema.nullable(),
  description: z.string().nullable()
});

export const OnboardingRequestSchema = z.object({
  fullName: z.string().min(1),
  phone: z.string().nullable(),
  workEmail: z.string().trim().email(),
  schoolName: z.string().trim().default(''),
  schoolId: UuidSchema.nullable().optional(),
  schoolInviteCode: z.string().trim().min(4).max(32).nullable().optional(),
  district: z.string().nullable(),
  state: z.string().nullable(),
  role: z.enum(['teacher', 'admin']).default('teacher'),
  subjects: z.array(z.string()).default([]),
  grades: z.array(z.string()).default([])
});

export const OnboardingResponseSchema = z.object({
  userId: UuidSchema,
  schoolId: UuidSchema,
  onboarded: z.literal(true)
});

export const SchoolSearchResponseSchema = z.object({
  schools: z.array(
    z.object({
      id: UuidSchema,
      name: z.string(),
      district: z.string().nullable(),
      state: z.string().nullable(),
      memberCount: z.number().int().nonnegative(),
      claimStatus: z.enum(['unclaimed', 'claimed'])
    })
  )
});

export const ProfileResponseSchema = z.object({
  user: z.object({
    id: UuidSchema,
    email: z.string(),
    fullName: z.string().nullable()
  }),
  profile: z
    .object({
      role: z.enum(['teacher', 'admin']),
      phone: z.string().nullable(),
      workEmail: z.string().nullable(),
      subjects: z.array(z.string()),
      grades: z.array(z.string()),
      onboarded: z.boolean()
    })
    .nullable(),
  school: z
    .object({
      id: UuidSchema,
      name: z.string(),
      district: z.string().nullable(),
      state: z.string().nullable()
    })
    .nullable()
});

export const ProfileUpdateRequestSchema = OnboardingRequestSchema;
export const ProfileUpdateResponseSchema = ProfileResponseSchema;

export const AccountResetRequestSchema = z.object({
  confirmation: z.literal('RESET')
});

export const AccountResetResponseSchema = z.object({
  reset: z.literal(true)
});

// This is intentionally separate from onboarding and profile updates. It is
// only available to the local development test harness and never represents a
// production administrator grant.
export const LocalAdminTestRoleRequestSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('admin'), confirmation: z.literal('ADMINISTRATOR') }),
  z.object({ role: z.literal('teacher'), confirmation: z.literal('TEACHER') })
]);

export const LocalAdminTestRoleResponseSchema = z.object({
  role: z.enum(['teacher', 'admin']),
  schoolId: UuidSchema,
  temporary: z.literal(true),
  message: z.string()
});

export const DashboardTodayResponseSchema = z.object({
  date: IsoDateSchema,
  currentClass: z
    .object({
      sectionId: UuidSchema,
      courseName: z.string(),
      sectionName: z.string(),
      meetingTime: IsoTimeSchema.nullable(),
      endTime: IsoTimeSchema.nullable(),
      room: z.string().nullable()
    })
    .nullable(),
  nextClass: z
    .object({
      sectionId: UuidSchema,
      courseName: z.string(),
      sectionName: z.string(),
      meetingTime: IsoTimeSchema.nullable(),
      endTime: IsoTimeSchema.nullable()
    })
    .nullable(),
  todaySchedule: z.array(
    z.object({
      sectionId: UuidSchema,
      courseName: z.string(),
      sectionName: z.string(),
      meetingTime: IsoTimeSchema.nullable(),
      endTime: IsoTimeSchema.nullable(),
      room: z.string().nullable(),
      isInSession: z.boolean(),
      status: z.enum(['now', 'upcoming', 'completed', 'unscheduled'])
    })
  ),
  holiday: z
    .object({
      id: UuidSchema,
      date: IsoDateSchema,
      name: z.string()
    })
    .nullable()
});

export const GetScheduleResponseSchema = z.object({
  sections: z.array(
    z.object({
      sectionId: UuidSchema,
      courseId: UuidSchema,
      courseName: z.string(),
      sectionName: z.string(),
      originalScheduleLabel: z.string().nullable(),
      meetings: z.array(SectionMeetingSchema)
    })
  ),
  holidays: z.array(
    z.object({
      id: UuidSchema,
      date: IsoDateSchema,
      name: z.string()
    })
  )
});

export const SectionMutationRequestSchema = z.object({
  courseId: UuidSchema,
  sectionName: z.string().min(1),
  meetings: z.array(SectionMeetingSchema).default([])
});

export const SectionUpdateRequestSchema = z.object({
  // Relinking only changes the curriculum used by this teacher's local class
  // group. Its meetings, history, progress, and planning overrides remain
  // attached to the group.
  courseId: UuidSchema.optional(),
  sectionName: z.string().min(1).optional(),
  meetings: z.array(SectionMeetingSchema).optional()
});

export const ScheduleImportRequestSchema = z.object({
  text: z.string().min(1).optional(),
  imageBase64: z.string().min(1).optional(),
  fileBase64: z.string().min(1).optional(),
  fileName: z.string().min(1).optional(),
  fileMimeType: z.string().min(1).optional()
});

export const ScheduleImportResponseSchema = z.object({
  classes: z.array(ScheduleClassSchema),
  assignments: z.array(AssignmentItemSchema)
});

export const ScheduleImportCorrectionRequestSchema = z.object({
  classes: z.array(ScheduleClassSchema).min(1),
  assignments: z.array(AssignmentItemSchema),
  instruction: z.string().min(1)
});

export const ScheduleImportApplyRequestSchema = z.object({
  classes: z.array(ScheduleClassSchema).min(1)
});

export const HolidaysUpsertRequestSchema = z.object({
  holidays: z.array(
    z.object({
      date: IsoDateSchema,
      name: z.string().min(1)
    })
  )
});

export const HolidaysUpsertResponseSchema = z.object({
  count: z.number().int().nonnegative()
});

const CalendarEventSchema = z.object({
  id: UuidSchema.optional(),
  date: IsoDateSchema,
  type: CalendarEventTypeSchema,
  label: z.string().min(1),
  confidence: z.number().int().min(0).max(100).nullable().optional(),
  sourceText: z.string().nullable().optional(),
  // Legacy teacher-calendar holidays remain visible to administrators but
  // are not rewritten as new shared calendar events.
  legacy: z.boolean().optional()
});

export const InstructionalExceptionSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
  type: CalendarEventTypeSchema,
  affectsInstruction: z.literal(true),
  scheduleKnown: z.boolean().default(false),
  confidence: z.number().int().min(0).max(100).nullable().optional(),
  sourceText: z.string().nullable().optional(),
  needsReview: z.boolean().default(false)
});

export const IgnoredCalendarEventSchema = z.object({
  title: z.string().min(1),
  date: IsoDateSchema.optional(),
  reason: z.string().min(1),
  sourceText: z.string().nullable().optional()
});

export const SchoolYearSchema = z.object({
  id: UuidSchema,
  startDate: IsoDateSchema,
  endDate: IsoDateSchema
});

export const SchoolCalendarResponseSchema = z.object({
  schoolYear: SchoolYearSchema.nullable(),
  events: z.array(CalendarEventSchema.extend({ id: UuidSchema })),
  isShared: z.literal(true),
  timezone: z.string()
});

export const AdminCalendarOverrideSchema = z.object({
  id: UuidSchema,
  sectionId: UuidSchema,
  courseId: UuidSchema,
  courseName: z.string(),
  sectionName: z.string(),
  date: IsoDateSchema,
  occurrenceKey: z.string(),
  startTime: IsoTimeSchema.nullable(),
  endTime: IsoTimeSchema.nullable(),
  room: z.string().nullable(),
  cancelled: z.boolean()
});

export const AdminCalendarSectionSchema = z.object({
  id: UuidSchema,
  courseId: UuidSchema,
  courseName: z.string(),
  name: z.string(),
  meetings: z.array(SectionMeetingSchema)
});

export const AdminCalendarResponseSchema = SchoolCalendarResponseSchema.extend({
  sections: z.array(AdminCalendarSectionSchema),
  overrides: z.array(AdminCalendarOverrideSchema)
});

export const SchoolTimezoneUpdateRequestSchema = z.object({
  timezone: z.string().min(1).max(100)
});

const SchoolYearDateRangeSchema = z
  .object({ startDate: IsoDateSchema, endDate: IsoDateSchema })
  .refine((value) => value.endDate >= value.startDate, {
    path: ['endDate'],
    message: 'End date must be on or after start date.'
  });

export const SchoolYearUpsertRequestSchema = SchoolYearDateRangeSchema;

export const CalendarImportRequestSchema = ScheduleImportRequestSchema;
const CalendarOverridePreviewSchema = z.object({
  date: IsoDateSchema,
  classGroup: z.string().min(1),
  occurrenceKey: z.string().trim().min(1).max(100).default('legacy'),
  startTime: IsoTimeSchema.nullable(),
  endTime: IsoTimeSchema.nullable(),
  room: z.string().nullable(),
  cancelled: z.boolean().default(false)
});
export const CalendarImportResponseSchema = z.object({
  schoolYear: SchoolYearDateRangeSchema.and(
    z.object({ confidence: z.number().int().min(0).max(100).nullable().optional() })
  ),
  events: z.array(InstructionalExceptionSchema),
  overrides: z.array(CalendarOverridePreviewSchema).default([]),
  ignoredEvents: z.array(IgnoredCalendarEventSchema).default([]),
  notices: z.array(z.string()).default([])
});

// The AI reader uses unconstrained strings for dates so the structured-output
// schema stays readable to the model. The API validates the final response
// with CalendarImportResponseSchema before it reaches the browser.
export const CalendarImportExtractionSchema = z.object({
  schoolYear: z.object({
    startDate: z.string(),
    endDate: z.string(),
    confidence: z.number().int().min(0).max(100).default(70),
    startSourceText: z.string().nullable().default(null),
    endSourceText: z.string().nullable().default(null)
  }),
  events: z.array(
    z.object({
      title: z.string(),
      startDate: z.string(),
      endDate: z.string(),
      type: z.enum([
        'no_school',
        'minimum_day',
        'half_day',
        'early_release',
        'late_start',
        'testing_schedule',
        'special_schedule',
        'other_abnormal'
      ]),
      affectsInstruction: z.literal(true),
      scheduleKnown: z.boolean().default(false),
      confidence: z.number().int().min(0).max(100).default(70),
      sourceText: z.string().nullable().default(null),
      needsReview: z.boolean().default(false)
    })
  ),
  ignoredEvents: z
    .array(
      z.object({
        title: z.string(),
        date: z.string().nullable().default(null),
        reason: z.string(),
        sourceText: z.string().nullable().default(null)
      })
    )
    .default([]),
  overrides: z
    .array(
      z.object({
        date: z.string(),
        classGroup: z.string(),
        occurrenceKey: z.string().trim().min(1).max(100).default('legacy'),
        startTime: z.string().nullable(),
        endTime: z.string().nullable(),
        room: z.string().nullable(),
        cancelled: z.boolean().default(false)
      })
    )
    .default([]),
  notices: z.array(z.string()).default([])
});

export const MeetingInstancesQuerySchema = z
  .object({
    sectionId: UuidSchema.optional(),
    startDate: IsoDateSchema.optional(),
    endDate: IsoDateSchema.optional()
  })
  .refine((value) => !value.startDate || !value.endDate || value.startDate <= value.endDate, {
    path: ['endDate'],
    message: 'End date must be on or after start date.'
  });

export const CalendarCommitRequestSchema = z.object({
  mode: z.enum(['merge', 'replace']),
  schoolYear: SchoolYearDateRangeSchema,
  events: z.array(InstructionalExceptionSchema),
  overrides: z.array(CalendarOverridePreviewSchema).default([]),
  approvedEventKeys: z.array(z.string()).optional()
});

export const CalendarCommitResponseSchema = SchoolCalendarResponseSchema;

export const SectionMeetingOverrideRequestSchema = z
  .object({
    date: IsoDateSchema,
    // Targets a particular recurring block when a section meets twice on a
    // date. Omitted values preserve date-only legacy overrides.
    scheduledStartTime: IsoTimeSchema.nullable().optional(),
    startTime: IsoTimeSchema.nullable(),
    endTime: IsoTimeSchema.nullable(),
    room: z.string().nullable(),
    cancelled: z.boolean().default(false)
  })
  .superRefine((value, context) =>
    validateMeetingRange({ time: value.startTime, endTime: value.endTime }, context)
  );

export const MeetingInstanceSchema = z.object({
  sectionId: UuidSchema,
  courseId: UuidSchema,
  courseName: z.string(),
  sectionName: z.string(),
  date: IsoDateSchema,
  startTime: IsoTimeSchema.nullable(),
  endTime: IsoTimeSchema.nullable(),
  room: z.string().nullable(),
  isAbnormal: z.boolean(),
  calendarEvent: CalendarEventSchema.nullable()
});

export const MeetingInstancesResponseSchema = z.object({
  meetings: z.array(MeetingInstanceSchema),
  schoolYear: SchoolYearSchema.nullable()
});

const WeekDateSchema = IsoDateSchema.refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Invalid date');

export const TeacherPreferencesSchema = z.object({
  walkthroughDismissed: z.boolean(),
  setupStep: z.enum(['schedule', 'calendar', 'courses', 'year_plan', 'complete']),
  returnPath: z.string().nullable(),
  yearPlanWeeks: z
    .object({
      schoolYearId: UuidSchema,
      firstWeekDate: WeekDateSchema,
      termStartDates: z.array(WeekDateSchema).max(20)
    })
    .nullable()
    .optional()
});
export const TeacherPreferencesUpdateRequestSchema = TeacherPreferencesSchema.partial();

export const FeedbackSubmitRequestSchema = z.object({
  type: z.enum(['Confusing', 'Broken', 'Missing feature', 'Nice to have']),
  page: z.string().min(1),
  message: z.string().min(1),
  userAgent: z.string().nullable().optional()
});

export const FeedbackSubmitResponseSchema = z.object({
  feedbackId: UuidSchema,
  saved: z.literal(true)
});

export const LessonProgressStatusSchema = z.enum([
  'not_started',
  'in_progress',
  'stopped_at_segment',
  'completed',
  'carried_over',
  'skipped',
  'needs_reteach'
]);

export const LessonProgressUpsertRequestSchema = z.object({
  sectionId: UuidSchema,
  lessonId: UuidSchema,
  status: LessonProgressStatusSchema,
  currentSegmentId: UuidSchema.nullable(),
  stoppedAtSegmentId: UuidSchema.nullable(),
  completedSegmentIds: z.array(UuidSchema),
  carryOverNote: z.string().nullable(),
  lastTaughtDate: IsoDateSchema.nullable()
});

export const LessonProgressUpsertResponseSchema = z.object({
  stateId: UuidSchema,
  updatedAt: z.string()
});

export const ClassNotesUpsertRequestSchema = z.object({
  sectionId: UuidSchema,
  date: IsoDateSchema,
  noteType: z.enum(['raw', 'cleaned']).default('raw'),
  content: z.string().min(1)
});

export const ClassNotesUpsertResponseSchema = z.object({
  noteId: UuidSchema,
  updatedAt: z.string()
});

export const ClassMeetingUpsertRequestSchema = z.object({
  sectionId: UuidSchema,
  lessonId: UuidSchema,
  meetingDate: IsoDateSchema,
  scheduledStartTime: z.string().nullable(),
  scheduledEndTime: z.string().nullable(),
  origin: z.enum(['scheduled', 'manual']).default('scheduled'),
  completedStepIds: z.array(UuidSchema),
  rawNote: z.string().nullable(),
  endClass: z.boolean().default(false),
  // Null means the client observed no occurrence. Existing occurrences must
  // use the revision returned by a read or prior save.
  expectedRevision: z.number().int().positive().nullable().optional()
});
export const ClassMeetingStepSnapshotSchema = z.object({
  id: UuidSchema,
  title: z.string(),
  order: z.number().int().nonnegative(),
  completed: z.boolean()
});
export const ClassMeetingResponseSchema = z.object({
  id: UuidSchema,
  status: z.enum(['in_progress', 'ended']),
  completedStepIds: z.array(UuidSchema),
  stoppedAfterStepId: UuidSchema.nullable(),
  rawNote: z.string().nullable(),
  meetingDate: IsoDateSchema,
  scheduledStartTime: IsoTimeSchema.nullable(),
  scheduledEndTime: IsoTimeSchema.nullable(),
  occurrenceKey: z.string(),
  origin: z.enum(['scheduled', 'manual']),
  revision: z.number().int().positive(),
  stepSnapshot: z.array(ClassMeetingStepSnapshotSchema).nullable(),
  stoppingPointStepId: UuidSchema.nullable(),
  endedAt: z.string().nullable(),
  cumulativeCompletedStepIds: z.array(UuidSchema),
  lessonCompleted: z.boolean()
});

export const ClassMeetingLookupQuerySchema = z.object({
  lessonId: UuidSchema,
  meetingDate: IsoDateSchema,
  scheduledStartTime: IsoTimeSchema.nullable().optional(),
  origin: z.enum(['scheduled', 'manual']).default('scheduled')
});
export const ClassMeetingLookupResponseSchema = z.object({
  meeting: ClassMeetingResponseSchema.nullable(),
  historicalCompletedStepIds: z.array(UuidSchema)
});

export const SectionLessonPlanShiftRequestSchema = z.union([
  z.object({
    lessonId: UuidSchema,
    meetingDelta: z
      .number()
      .int()
      .refine((value) => value !== 0, 'meetingDelta cannot be zero')
  }),
  z.object({
    lessonId: UuidSchema,
    plannedStartMeeting: z.number().int().nonnegative().max(10000),
    plannedMeetingCount: z.number().int().positive().max(10000),
    expectedLastOperationId: UuidSchema.nullable().optional()
  })
]);
export const SectionLessonPlanResponseSchema = z.object({
  previousOperationId: UuidSchema.nullable().optional(),
  operationId: UuidSchema.nullable(),
  plans: z.array(
    z.object({
      lessonId: UuidSchema,
      plannedStartMeeting: z.number().int().nonnegative().nullable(),
      plannedMeetingCount: z.number().int().positive().nullable(),
      revision: z.number().int().positive()
    })
  )
});
export const SectionPlanningContextQuerySchema = z.object({
  meetingIndex: z.coerce.number().int().nonnegative()
});
export const SectionPlanningContextResponseSchema = z.object({
  planned: z
    .object({
      lessonId: UuidSchema,
      title: z.string(),
      plannedStartMeeting: z.number().int().nonnegative().nullable(),
      plannedMeetingCount: z.number().int().positive().nullable(),
      source: z.enum(['section', 'course'])
    })
    .nullable(),
  actual: z
    .object({
      lessonId: UuidSchema,
      status: LessonProgressStatusSchema,
      completedStepIds: z.array(UuidSchema),
      stoppedAtStepId: UuidSchema.nullable()
    })
    .nullable()
});

export const ParseScheduleRequestSchema = z.object({
  text: z.string().min(1).optional(),
  imageBase64: z.string().min(1).optional(),
  fileBase64: z.string().min(1).optional(),
  fileName: z.string().min(1).optional(),
  fileMimeType: z.string().min(1).optional()
});

export const ParseScheduleResponseSchema = ScheduleImportResponseSchema;

export const GenerateSegmentsRequestSchema = z.object({
  lessonTitle: z.string().min(1),
  objective: z.string().nullable(),
  durationMinutes: z.number().int().positive().default(45)
});

export const GenerateSegmentsResponseSchema = z.object({
  segments: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      durationMinutes: z.number().int().positive()
    })
  )
});

export const GenerateUnitDraftRequestSchema = z
  .object({
    courseName: z.string().min(1),
    gradeLevel: z.string().nullable(),
    prompt: z.string().min(8),
    meetingCount: z.number().int().min(2).max(30).default(6),
    meetingDurationsMinutes: z
      .array(z.number().int().positive().max(1440))
      .min(2)
      .max(30)
      .optional()
  })
  .superRefine((value, context) => {
    if (
      value.meetingDurationsMinutes &&
      value.meetingDurationsMinutes.length !== value.meetingCount
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['meetingDurationsMinutes'],
        message: 'Provide one duration for each class period.'
      });
    }
  });

export const GenerateUnitDraftResponseSchema = z.object({
  unit: z.object({
    title: z.string(),
    description: z.string(),
    meetingCount: z.number().int().positive(),
    lessons: z.array(
      z.object({
        title: z.string(),
        description: z.string(),
        estimatedDurationMinutes: z.number().int().positive(),
        objective: z.string().nullable().optional(),
        materials: z.string().nullable().optional(),
        steps: z
          .array(
            z.object({
              title: z.string(),
              description: z.string(),
              durationMinutes: z.number().int().positive(),
              stepType: z.string().nullable().optional()
            })
          )
          .default([])
      })
    )
  })
});

export const HobieLessonDraftRequestSchema = z.object({
  instruction: z.string().trim().min(3).max(3000),
  mode: z.enum(['add', 'plan']).optional(),
  answer: z.string().trim().max(300).optional()
});
export const HobieLessonDraftResponseSchema = z.object({
  addition: HobieLessonAdditionSchema.nullable().default(null),
  question: z
    .object({
      prompt: z.string().min(1),
      options: z.array(z.string().min(1).max(300)).min(2).max(4)
    })
    .nullable(),
  draft: z
    .object({
      title: z.string().min(1),
      description: z.string(),
      objective: z.string(),
      studentDirections: z.string(),
      teacherNotes: z.string(),
      materials: z.string(),
      durationMinutes: z.number().int().positive(),
      steps: z
        .array(
          z.object({
            title: z.string().min(1),
            description: z.string(),
            durationMinutes: z.number().int().positive()
          })
        )
        .max(12)
    })
    .nullable()
});
export type HobieLessonDraftResponse = z.infer<typeof HobieLessonDraftResponseSchema>;

export const GenerateContinuityRequestSchema = z.object({
  lessonTitle: z.string().min(1),
  lastSegmentTitle: z.string().nullable(),
  lastNote: z.string().nullable(),
  previousLessonSummary: z.string().nullable()
});

export const GenerateContinuityResponseSchema = z.object({
  recap: z.string(),
  nextStep: z.string(),
  adjustment: z.string().nullable()
});

export const AiJobTypeSchema = z.enum([
  'parse_schedule',
  'parse_school_calendar',
  'generate_segments',
  'generate_continuity',
  'generate_unit_draft'
]);

export const AiJobStatusSchema = z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']);
export const AiJobControlActionSchema = z.enum(['cancelled', 'requeued']);

export const AiJobEnqueueResponseSchema = z.object({
  jobId: UuidSchema,
  status: AiJobStatusSchema
});

export const AiJobStatusResponseSchema = z.object({
  jobId: UuidSchema,
  type: AiJobTypeSchema,
  status: AiJobStatusSchema,
  output: z.record(z.any()).nullable(),
  error: z.string().nullable(),
  cancelRequested: z.boolean(),
  attemptsMade: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  progressPercent: z.number().int().min(0).max(100),
  canCancel: z.boolean(),
  canRetry: z.boolean()
});

export const AiJobControlResponseSchema = z.object({
  jobId: UuidSchema,
  status: AiJobStatusSchema,
  action: AiJobControlActionSchema
});

export const CourseSummarySchema = z.object({
  id: UuidSchema,
  curriculumId: UuidSchema,
  curriculumName: z.string(),
  relationshipType: z.enum(['shared', 'independent']),
  name: z.string(),
  subject: z.string().nullable(),
  gradeLevel: z.string().nullable(),
  sortIndex: z.number().int(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  accessRole: z.enum(['owner', 'editor']),
  lifecycle: z.enum(['active', 'unlinked', 'ended']),
  linkedClassGroupCount: z.number().int().nonnegative()
});

export const CourseListResponseSchema = z.object({
  courses: z.array(CourseSummarySchema)
});

export const CourseCreateRequestSchema = z.object({
  name: z.string().min(1),
  subject: z.string().nullable(),
  gradeLevel: z.string().nullable(),
  sourceCourseId: UuidSchema.optional()
});

export const CourseDuplicateRequestSchema = z.object({ name: z.string().min(1) });
export const CourseCurriculumCopyRequestSchema = z.object({ sourceCourseId: UuidSchema });
export const CourseDeleteRequestSchema = z.object({ confirmation: z.literal('DELETE') });
export const CourseShareUpdateRequestSchema = z
  .object({
    enabled: z.boolean().optional(),
    schoolVisible: z.boolean().optional()
  })
  .refine((value) => value.enabled !== undefined || value.schoolVisible !== undefined, {
    message: 'Choose a sharing setting to update.'
  });
export const CourseShareResponseSchema = z.object({
  enabled: z.boolean(),
  schoolVisible: z.boolean(),
  token: z.string().uuid().nullable()
});

export const CourseCollaboratorSchema = z.object({
  userId: UuidSchema,
  email: z.string().email(),
  fullName: z.string().nullable(),
  role: z.enum(['owner', 'editor']),
  status: z.enum(['invited', 'accepted', 'copied', 'declined', 'canceled']),
  invitationMode: z.enum(['join_or_copy', 'copy_only']).optional(),
  invitedByUserId: UuidSchema.nullable(),
  joinedAt: z.string().nullable()
});

export const CourseCollaboratorInviteRequestSchema = z.object({
  email: z.string().email(),
  invitationMode: z.enum(['join_or_copy', 'copy_only']).optional()
});

export const CourseOwnershipTransferRequestSchema = z.object({
  email: z.string().email()
});

export const CourseCollaboratorsResponseSchema = z.object({
  collaborators: z.array(CourseCollaboratorSchema)
});

export const CourseInvitationSchema = z.object({
  invitationMode: z.enum(['join_or_copy', 'copy_only']).optional(),
  course: CourseSummarySchema,
  invitedBy: z.object({
    userId: UuidSchema,
    fullName: z.string().nullable(),
    email: z.string().email()
  })
});

export const CourseInvitationsResponseSchema = z.object({
  invitations: z.array(CourseInvitationSchema)
});

export const CourseInvitationAcceptRequestSchema = z.object({
  mode: z.enum(['collaborate', 'copy']),
  name: z.string().min(1)
});

export const CourseActivitySchema = z.object({
  id: UuidSchema,
  action: z.string(),
  summary: z.string(),
  subjectType: z.enum(['course', 'unit', 'lesson']),
  subjectId: UuidSchema.nullable(),
  actor: z
    .object({
      userId: UuidSchema,
      fullName: z.string().nullable(),
      email: z.string().email()
    })
    .nullable(),
  createdAt: z.string()
});

export const CourseActivityResponseSchema = z.object({
  activity: z.array(CourseActivitySchema)
});

export const NotificationSchema = z.object({
  id: UuidSchema,
  type: z.string(),
  title: z.string(),
  message: z.string(),
  actionUrl: z.string().nullable(),
  status: z.enum(['unread', 'read']),
  actor: z
    .object({
      userId: UuidSchema,
      fullName: z.string().nullable(),
      email: z.string().email()
    })
    .nullable(),
  createdAt: z.string(),
  readAt: z.string().nullable()
});

export const NotificationListResponseSchema = z.object({
  notifications: z.array(NotificationSchema),
  unreadCount: z.number().int().nonnegative()
});

export const SchoolOverviewResponseSchema = z.object({
  school: z.object({
    id: UuidSchema,
    name: z.string(),
    district: z.string().nullable(),
    state: z.string().nullable(),
    timezone: z.string(),
    inviteCode: z.string(),
    memberCount: z.number().int().nonnegative()
  }),
  currentUserId: UuidSchema,
  members: z.array(
    z.object({
      userId: UuidSchema,
      email: z.string().email(),
      fullName: z.string().nullable(),
      role: z.enum(['teacher', 'admin']),
      subjects: z.array(z.string()),
      grades: z.array(z.string()),
      joinedAt: z.string(),
      isCurrentUser: z.boolean()
    })
  ),
  curriculumLibrary: z.array(
    z.object({
      courseId: UuidSchema,
      name: z.string(),
      subject: z.string().nullable(),
      gradeLevel: z.string().nullable(),
      unitCount: z.number().int().nonnegative(),
      lessonCount: z.number().int().nonnegative(),
      token: UuidSchema,
      alreadyAdded: z.boolean(),
      owner: z.object({
        userId: UuidSchema,
        fullName: z.string().nullable(),
        email: z.string().email()
      })
    })
  )
});

const AdminMembershipRoleSchema = z.enum(['teacher', 'admin']);
const AdminInvitePolicySchema = z.enum(['admin_only', 'members', 'code']);
const AdminClaimStatusSchema = z.enum(['unclaimed', 'claimed']);

const AdminTeacherSummarySchema = z.object({
  userId: UuidSchema,
  fullName: z.string().nullable(),
  email: z.string().email(),
  role: AdminMembershipRoleSchema,
  membershipStatus: z.enum(['active', 'inactive']),
  courseCount: z.number().int().nonnegative(),
  sectionCount: z.number().int().nonnegative(),
  scheduledSectionCount: z.number().int().nonnegative(),
  curriculumCount: z.number().int().nonnegative()
});

export const AdminOverviewResponseSchema = z.object({
  school: z.object({
    id: UuidSchema,
    name: z.string(),
    district: z.string().nullable(),
    state: z.string().nullable(),
    timezone: z.string(),
    claimStatus: AdminClaimStatusSchema,
    invitePolicy: AdminInvitePolicySchema
  }),
  counts: z.object({
    teachers: z.number().int().nonnegative(),
    courses: z.number().int().nonnegative(),
    sections: z.number().int().nonnegative(),
    coursesWithCurriculum: z.number().int().nonnegative(),
    teachersWithSchedule: z.number().int().nonnegative(),
    schoolSharedCurricula: z.number().int().nonnegative()
  }),
  calendar: z.object({
    configured: z.boolean(),
    schoolYear: SchoolYearSchema.nullable()
  })
});

export const AdminTeacherListResponseSchema = z.object({
  teachers: z.array(AdminTeacherSummarySchema)
});

export const AdminTeacherDetailResponseSchema = z.object({
  teacher: AdminTeacherSummarySchema.extend({
    subjects: z.array(z.string()),
    grades: z.array(z.string()),
    joinedAt: z.string(),
    courses: z.array(
      z.object({
        id: UuidSchema,
        name: z.string(),
        subject: z.string().nullable(),
        gradeLevel: z.string().nullable(),
        archivedAt: z.string().nullable()
      })
    ),
    sections: z.array(
      z.object({
        id: UuidSchema,
        courseId: UuidSchema,
        courseName: z.string(),
        name: z.string(),
        meetings: z.array(SectionMeetingSchema)
      })
    )
  })
});

export const AdminScheduleQuerySchema = z.object({
  day: MeetingDaySchema.optional(),
  teacherId: UuidSchema.optional(),
  courseId: UuidSchema.optional(),
  startDate: IsoDateSchema.optional(),
  endDate: IsoDateSchema.optional()
});

export const AdminScheduleResponseSchema = z.object({
  entries: z.array(
    z.object({
      sectionId: UuidSchema,
      courseId: UuidSchema,
      teacherId: UuidSchema,
      date: IsoDateSchema.nullable(),
      effective: z.boolean(),
      teacherName: z.string().nullable(),
      teacherEmail: z.string().email(),
      courseName: z.string(),
      sectionName: z.string(),
      day: MeetingDaySchema,
      startTime: IsoTimeSchema.nullable(),
      endTime: IsoTimeSchema.nullable(),
      room: z.string().nullable()
    })
  )
});

const AdminCourseSummarySchema = z.object({
  id: UuidSchema,
  name: z.string(),
  subject: z.string().nullable(),
  gradeLevel: z.string().nullable(),
  archivedAt: z.string().nullable(),
  teacherCount: z.number().int().nonnegative(),
  sectionCount: z.number().int().nonnegative(),
  unitCount: z.number().int().nonnegative(),
  lessonCount: z.number().int().nonnegative(),
  shared: z.boolean(),
  teachers: z.array(
    z.object({
      userId: UuidSchema,
      fullName: z.string().nullable(),
      email: z.string().email()
    })
  )
});

export const AdminCourseListResponseSchema = z.object({
  courses: z.array(AdminCourseSummarySchema)
});

export const AdminCourseDetailResponseSchema = z.object({
  course: AdminCourseSummarySchema.extend({
    units: z.array(
      z.object({
        id: UuidSchema,
        title: z.string(),
        orderIndex: z.number().int(),
        plannedStartMeeting: z.number().int().nullable(),
        plannedMeetingCount: z.number().int().nullable(),
        projectedStartDate: IsoDateSchema.nullable(),
        projectedEndDate: IsoDateSchema.nullable(),
        lessonCount: z.number().int().nonnegative()
      })
    ),
    sections: z.array(
      z.object({
        id: UuidSchema,
        teacherId: UuidSchema,
        teacherName: z.string().nullable(),
        name: z.string(),
        meetings: z.array(SectionMeetingSchema)
      })
    )
  })
});

export const AdminCurriculumResponseSchema = z.object({
  curricula: z.array(
    z.object({
      courseId: UuidSchema,
      name: z.string(),
      subject: z.string().nullable(),
      gradeLevel: z.string().nullable(),
      owner: z.object({
        userId: UuidSchema,
        fullName: z.string().nullable(),
        email: z.string().email()
      }),
      unitCount: z.number().int().nonnegative(),
      lessonCount: z.number().int().nonnegative(),
      adoptedByCount: z.number().int().nonnegative(),
      source: z.enum(['teacher-shared', 'school-owned'])
    })
  )
});

export const AdminSchoolInvitationSchema = z.object({
  id: UuidSchema,
  inviteeEmail: z.string().email(),
  status: z.enum(['pending', 'accepted', 'revoked']),
  createdAt: z.string(),
  expiresAt: z.string()
});

export const AdminSchoolInvitationRevokeResponseSchema = z.object({
  revoked: z.literal(true)
});

export const AdminSchoolResponseSchema = z.object({
  school: z.object({
    id: UuidSchema,
    name: z.string(),
    inviteCode: z.string(),
    district: z.string().nullable(),
    state: z.string().nullable(),
    timezone: z.string(),
    claimStatus: AdminClaimStatusSchema,
    invitePolicy: AdminInvitePolicySchema,
    claimedAt: z.string().nullable(),
    claimedByUserId: UuidSchema.nullable()
  }),
  administrators: z.array(
    z.object({
      userId: UuidSchema,
      fullName: z.string().nullable(),
      email: z.string().email(),
      status: z.enum(['active', 'inactive'])
    })
  ),
  invitations: z.array(AdminSchoolInvitationSchema),
  pendingClaims: z.array(
    z.object({
      id: UuidSchema,
      requesterUserId: UuidSchema,
      requesterName: z.string().nullable(),
      schoolEmail: z.string().email(),
      position: z.string(),
      verificationNotes: z.string().nullable(),
      status: z.enum(['pending', 'approved', 'rejected']),
      createdAt: z.string(),
      reviewedAt: z.string().nullable()
    })
  )
});

export const AdminInvitePolicyUpdateRequestSchema = z.object({
  policy: AdminInvitePolicySchema
});

export const AdminTeacherInviteRequestSchema = z.object({
  email: z.string().trim().email()
});

export const AdminTeacherInviteResponseSchema = z.object({
  invitationId: UuidSchema,
  schoolId: UuidSchema,
  inviteeEmail: z.string().email(),
  status: z.enum(['pending', 'accepted', 'revoked'])
});

export const AdminMembershipStatusUpdateRequestSchema = z.object({
  status: z.enum(['active', 'inactive'])
});

export const AdminMembershipStatusUpdateResponseSchema = z.object({
  userId: UuidSchema,
  schoolId: UuidSchema,
  status: z.enum(['active', 'inactive'])
});

export const AdminClaimRequestCreateSchema = z.object({
  schoolId: UuidSchema,
  schoolEmail: z.string().trim().email(),
  position: z.string().trim().min(2).max(120),
  verificationNotes: z.string().trim().max(2_000).nullable().optional()
});

export const AdminClaimRequestResponseSchema = z.object({
  id: UuidSchema,
  schoolId: UuidSchema,
  status: z.enum(['pending', 'approved', 'rejected']),
  createdAt: z.string()
});

export const AdminClaimReviewRequestSchema = z.object({
  status: z.enum(['approved', 'rejected']),
  reviewNotes: z.string().trim().max(2_000).nullable().optional()
});

export const AdminClaimReviewResponseSchema = AdminClaimRequestResponseSchema.extend({
  reviewedAt: z.string().nullable()
});

export const SchoolInvitationAcceptResponseSchema = z.object({
  accepted: z.literal(true),
  schoolId: UuidSchema,
  schoolName: z.string()
});

export const SchoolJoinRequestSchema = z.object({
  inviteCode: z.string().trim().min(4).max(32)
});

export const LessonCommentSchema = z.object({
  id: UuidSchema,
  courseId: UuidSchema,
  lessonId: UuidSchema,
  body: z.string(),
  author: z
    .object({
      userId: UuidSchema,
      fullName: z.string().nullable(),
      email: z.string().email()
    })
    .nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
});

export const LessonCommentsResponseSchema = z.object({
  comments: z.array(LessonCommentSchema)
});

export const LessonCommentCreateRequestSchema = z.object({
  body: z.string().trim().min(1).max(10_000)
});

export const CoursePacingSharingUpdateRequestSchema = z.object({ enabled: z.boolean() });

export const CoursePacingResponseSchema = z.object({
  sharingEnabled: z.boolean(),
  participants: z.array(
    z.object({
      userId: UuidSchema,
      fullName: z.string().nullable(),
      email: z.string().email(),
      isCurrentUser: z.boolean(),
      classGroups: z.array(
        z.object({
          sectionId: UuidSchema,
          sectionName: z.string(),
          lessonId: UuidSchema.nullable(),
          lessonTitle: z.string().nullable(),
          lessonOrderIndex: z.number().int().nullable(),
          status: LessonProgressStatusSchema.nullable(),
          lastTaughtDate: IsoDateSchema.nullable()
        })
      )
    })
  )
});

export const CourseUpdateRequestSchema = z.object({
  name: z.string().min(1).optional(),
  subject: z.string().nullable().optional(),
  gradeLevel: z.string().nullable().optional(),
  sortIndex: z.number().int().nonnegative().optional()
});

export const CourseOrderUpdateRequestSchema = z.object({
  courseIds: z
    .array(UuidSchema)
    .min(1)
    .refine((courseIds) => new Set(courseIds).size === courseIds.length, {
      message: 'Each course may appear only once.'
    })
});

export const SegmentSchema = z.object({
  id: UuidSchema,
  title: z.string(),
  description: z.string().nullable(),
  durationMinutes: z.number().int().nullable(),
  stepType: z.string().nullable().optional(),
  orderIndex: z.number().int()
});

export const LessonPlanSchema = z.object({
  objective: z.string().nullable(),
  teacherNotes: z.string().nullable(),
  studentDirections: z.string().nullable(),
  materials: z.string().nullable(),
  links: z.array(
    z.object({
      title: z.string().min(1),
      url: z.string().url()
    })
  )
});

export const GoogleSlidesUrlSchema = z
  .string()
  .url()
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        ['docs.google.com', 'slides.google.com'].includes(url.hostname.toLowerCase()) &&
        /\/presentation\/(?:d|u\/\d+\/d)\//.test(url.pathname)
      );
    } catch {
      return false;
    }
  }, 'Use a Google Slides presentation link.');

export const UnitSlidesSchema = z.object({
  url: GoogleSlidesUrlSchema,
  startSlide: z.number().int().positive()
});

export const LessonSlidesSchema = UnitSlidesSchema;

export const LessonSchema = z.object({
  editRevision: z.number().int().nonnegative().optional(),
  id: UuidSchema,
  title: z.string(),
  description: z.string().nullable(),
  lessonPlan: LessonPlanSchema,
  googleSlidesUrl: GoogleSlidesUrlSchema.nullable(),
  googleSlidesStartSlide: z.number().int().positive(),
  orderIndex: z.number().int(),
  estimatedDurationMinutes: z.number().int().nullable(),
  plannedStartMeeting: z.number().int().nonnegative().nullable(),
  plannedMeetingCount: z.number().int().positive().nullable(),
  segments: z.array(SegmentSchema)
});

export const UnitSchema = z.object({
  id: UuidSchema,
  title: z.string(),
  description: z.string().nullable(),
  orderIndex: z.number().int(),
  plannedStartMeeting: z.number().int().nonnegative().nullable(),
  plannedMeetingCount: z.number().int().positive().nullable(),
  googleSlidesUrl: GoogleSlidesUrlSchema.nullable(),
  googleSlidesStartSlide: z.number().int().positive(),
  lessons: z.array(LessonSchema)
});

export const CourseDetailResponseSchema = z.object({
  savedLessonRevision: z.number().int().nonnegative().optional(),
  course: CourseSummarySchema.extend({
    units: z.array(UnitSchema)
  })
});

export const UnitCreateRequestSchema = z.object({
  title: z.string().min(1),
  description: z.string().nullable(),
  orderIndex: z.number().int().nonnegative().optional(),
  plannedStartMeeting: z.number().int().nonnegative().nullable().optional(),
  plannedMeetingCount: z.number().int().positive().nullable().optional(),
  googleSlidesUrl: GoogleSlidesUrlSchema.nullable().optional(),
  googleSlidesStartSlide: z.number().int().positive().optional()
});

export const UnitUpdateRequestSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  orderIndex: z.number().int().nonnegative().optional(),
  plannedStartMeeting: z.number().int().nonnegative().nullable().optional(),
  plannedMeetingCount: z.number().int().positive().nullable().optional(),
  googleSlidesUrl: GoogleSlidesUrlSchema.nullable().optional(),
  googleSlidesStartSlide: z.number().int().positive().optional()
});

export const LessonCreateRequestSchema = z.object({
  title: z.string().min(1),
  description: z.string().nullable(),
  lessonPlan: LessonPlanSchema.optional(),
  googleSlidesUrl: GoogleSlidesUrlSchema.nullable().optional(),
  googleSlidesStartSlide: z.number().int().positive().optional(),
  estimatedDurationMinutes: z.number().int().positive().nullable(),
  orderIndex: z.number().int().nonnegative().optional(),
  plannedStartMeeting: z.number().int().nonnegative().nullable().optional(),
  plannedMeetingCount: z.number().int().positive().nullable().optional()
});

export const LessonUpdateRequestSchema = z.object({
  expectedRevision: z.number().int().nonnegative().optional(),
  steps: z
    .array(
      z.object({
        id: UuidSchema,
        title: z.string().min(1),
        description: z.string().nullable(),
        durationMinutes: z.number().int().positive().nullable(),
        stepType: z.string().nullable().optional()
      })
    )
    .max(500)
    .optional(),
  title: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  lessonPlan: LessonPlanSchema.optional(),
  googleSlidesUrl: GoogleSlidesUrlSchema.nullable().optional(),
  googleSlidesStartSlide: z.number().int().positive().optional(),
  estimatedDurationMinutes: z.number().int().positive().nullable().optional(),
  orderIndex: z.number().int().nonnegative().optional(),
  unitId: UuidSchema.optional(),
  plannedStartMeeting: z.number().int().nonnegative().nullable().optional(),
  plannedMeetingCount: z.number().int().positive().nullable().optional()
});

// A confirmed Year Plan range is always expressed in effective meeting
// indices, never in calendar days. This keeps course curriculum shared while
// letting the selected section supply the date mapping in the UI.
export const CurriculumRangeCreateRequestSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('unit'),
    title: z.string().min(1),
    description: z.string().nullable().optional(),
    plannedStartMeeting: z.number().int().nonnegative(),
    plannedMeetingCount: z.number().int().positive(),
    lessonTitles: z.array(z.string().min(1)).max(30).default([])
  }),
  z.object({
    kind: z.literal('lessons'),
    unitId: UuidSchema,
    plannedStartMeeting: z.number().int().nonnegative(),
    plannedMeetingCount: z.number().int().positive(),
    lessonTitles: z.array(z.string().min(1)).min(1).max(30)
  })
]);

export const SegmentCreateRequestSchema = z.object({
  title: z.string().min(1),
  description: z.string().nullable(),
  durationMinutes: z.number().int().positive().nullable(),
  stepType: z.string().max(40).nullable().optional(),
  orderIndex: z.number().int().nonnegative().optional()
});

export const SegmentUpdateRequestSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  durationMinutes: z.number().int().positive().nullable().optional(),
  stepType: z.string().max(40).nullable().optional(),
  orderIndex: z.number().int().nonnegative().optional()
});

// Reordering is deliberately an all-or-nothing operation. A pair of independent
// order-index updates can leave a lesson in an ambiguous order if the second
// request fails.
export const SegmentReorderRequestSchema = z.object({
  segmentIds: z.array(UuidSchema).min(1)
});

export const LessonShareUpdateRequestSchema = z.object({ enabled: z.boolean() });
export const LessonShareResponseSchema = z.object({
  enabled: z.boolean(),
  token: z.string().uuid().nullable()
});
export const LessonWorkspaceResponseSchema = z.object({
  resources: z.array(LessonResourceSchema).default([]),
  importedFromCourseName: z.string().optional(),
  course: z.object({
    id: UuidSchema,
    name: z.string(),
    gradeLevel: z.string().nullable().optional(),
    subject: z.string().nullable().optional()
  }),
  unit: z.object({
    id: UuidSchema,
    title: z.string(),
    googleSlidesUrl: GoogleSlidesUrlSchema.nullable(),
    googleSlidesStartSlide: z.number().int().positive()
  }),
  lesson: LessonSchema,
  sections: z.array(
    z.object({
      id: UuidSchema,
      name: z.string(),
      status: LessonProgressStatusSchema.nullable(),
      lastTaughtDate: IsoDateSchema.nullable()
    })
  ),
  share: LessonShareResponseSchema
});
export const PublicLessonResponseSchema = z.object({
  resources: z.array(PublicLessonResourceSchema).default([]),
  courseName: z.string(),
  unitTitle: z.string(),
  unitSlides: UnitSlidesSchema.nullable(),
  lessonSlides: LessonSlidesSchema.nullable(),
  lesson: z.object({
    title: z.string(),
    description: z.string().nullable(),
    objective: z.string().nullable(),
    materials: z.string().nullable(),
    links: LessonPlanSchema.shape.links,
    estimatedDurationMinutes: z.number().int().positive().nullable(),
    steps: z.array(
      z.object({
        id: UuidSchema.optional(),
        title: z.string(),
        description: z.string().nullable(),
        durationMinutes: z.number().int().positive().nullable(),
        stepType: z.string().nullable()
      })
    )
  })
});

export const PublicCurriculumResponseSchema = z.object({
  course: z.object({
    name: z.string(),
    subject: z.string().nullable(),
    gradeLevel: z.string().nullable(),
    units: z.array(
      z.object({
        title: z.string(),
        description: z.string().nullable(),
        unitSlides: UnitSlidesSchema.nullable(),
        lessons: z.array(
          z.object({
            resources: z.array(PublicLessonResourceSchema).default([]),
            title: z.string(),
            description: z.string().nullable(),
            objective: z.string().nullable(),
            materials: z.string().nullable(),
            studentDirections: z.string().nullable(),
            lessonSlides: LessonSlidesSchema.nullable(),
            estimatedDurationMinutes: z.number().int().positive().nullable(),
            steps: z.array(
              z.object({
                title: z.string(),
                description: z.string().nullable(),
                durationMinutes: z.number().int().positive().nullable(),
                stepType: z.string().nullable()
              })
            )
          })
        )
      })
    )
  })
});

export const PublicCurriculumImportRequestSchema = z
  .object({
    mode: z.enum(['new_copy', 'copy_into']),
    name: z.string().trim().min(1).optional(),
    targetCourseId: UuidSchema.optional()
  })
  .superRefine((value, context) => {
    if (value.mode === 'new_copy' && !value.name) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['name'],
        message: 'Name your new course.'
      });
    }
    if (value.mode === 'copy_into' && !value.targetCourseId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetCourseId'],
        message: 'Choose an empty course.'
      });
    }
  });

export const ClassroomResumeResponseSchema = z.object({
  section: z.object({
    sectionId: UuidSchema,
    courseId: UuidSchema,
    courseName: z.string(),
    sectionName: z.string()
  }),
  lesson: LessonSchema.nullable(),
  state: z
    .object({
      stateId: UuidSchema,
      lessonId: UuidSchema,
      status: LessonProgressStatusSchema,
      currentSegmentId: UuidSchema.nullable(),
      stoppedAtSegmentId: UuidSchema.nullable(),
      completedSegmentIds: z.array(UuidSchema),
      carryOverNote: z.string().nullable(),
      lastTaughtDate: IsoDateSchema.nullable(),
      updatedAt: z.string()
    })
    .nullable(),
  progress: z.array(z.object({ lessonId: UuidSchema, status: LessonProgressStatusSchema })),
  lastNote: z
    .object({
      noteId: UuidSchema,
      date: IsoDateSchema,
      content: z.string(),
      updatedAt: z.string()
    })
    .nullable()
});

export const UnitSlidesProgressUpsertRequestSchema = z.object({
  currentSlide: z.number().int().positive()
});

export const UnitSlidesProgressResponseSchema = z.object({
  currentSlide: z.number().int().positive(),
  updatedAt: z.string().nullable()
});

export const LessonSlidesProgressUpsertRequestSchema = UnitSlidesProgressUpsertRequestSchema;
export const LessonSlidesProgressResponseSchema = UnitSlidesProgressResponseSchema;

export const DeleteEntityResponseSchema = z.object({
  deleted: z.literal(true)
});

export const CreateUploadUrlRequestSchema = z.object({
  fileName: z.string().min(1),
  contentType: z.string().min(1)
});

export const CreateUploadUrlResponseSchema = z.object({
  objectKey: z.string(),
  uploadUrl: z.string().url()
});

export const ApiErrorSchema = z.object({
  error: z.string(),
  requestId: z.string().optional()
});

export type OnboardingRequest = z.infer<typeof OnboardingRequestSchema>;
export type OnboardingResponse = z.infer<typeof OnboardingResponseSchema>;
export type ProfileResponse = z.infer<typeof ProfileResponseSchema>;
export type AccountResetRequest = z.infer<typeof AccountResetRequestSchema>;
export type AccountResetResponse = z.infer<typeof AccountResetResponseSchema>;
export type ProfileUpdateRequest = z.infer<typeof ProfileUpdateRequestSchema>;
export type ProfileUpdateResponse = z.infer<typeof ProfileUpdateResponseSchema>;
export type DashboardTodayResponse = z.infer<typeof DashboardTodayResponseSchema>;
export type LocalAdminTestRoleRequest = z.infer<typeof LocalAdminTestRoleRequestSchema>;
export type LocalAdminTestRoleResponse = z.infer<typeof LocalAdminTestRoleResponseSchema>;
export type GetScheduleResponse = z.infer<typeof GetScheduleResponseSchema>;
export type SectionMutationRequest = z.infer<typeof SectionMutationRequestSchema>;
export type SectionUpdateRequest = z.infer<typeof SectionUpdateRequestSchema>;
export type ScheduleImportRequest = z.infer<typeof ScheduleImportRequestSchema>;
export type ScheduleImportResponse = z.infer<typeof ScheduleImportResponseSchema>;
export type ScheduleImportCorrectionRequest = z.infer<typeof ScheduleImportCorrectionRequestSchema>;
export type ScheduleImportApplyRequest = z.infer<typeof ScheduleImportApplyRequestSchema>;
export type HolidaysUpsertRequest = z.infer<typeof HolidaysUpsertRequestSchema>;
export type HolidaysUpsertResponse = z.infer<typeof HolidaysUpsertResponseSchema>;
export type SchoolCalendarResponse = z.infer<typeof SchoolCalendarResponseSchema>;
export type AdminCalendarResponse = z.infer<typeof AdminCalendarResponseSchema>;
export type SchoolYearUpsertRequest = z.infer<typeof SchoolYearUpsertRequestSchema>;
export type CalendarImportRequest = z.infer<typeof CalendarImportRequestSchema>;
export type CalendarImportResponse = z.infer<typeof CalendarImportResponseSchema>;
export type CalendarCommitRequest = z.infer<typeof CalendarCommitRequestSchema>;
export type CalendarCommitResponse = z.infer<typeof CalendarCommitResponseSchema>;
export type SectionMeetingOverrideRequest = z.infer<typeof SectionMeetingOverrideRequestSchema>;
export type MeetingInstancesResponse = z.infer<typeof MeetingInstancesResponseSchema>;
export type MeetingInstancesQuery = z.infer<typeof MeetingInstancesQuerySchema>;
export type TeacherPreferences = z.infer<typeof TeacherPreferencesSchema>;
export type TeacherPreferencesUpdateRequest = z.infer<typeof TeacherPreferencesUpdateRequestSchema>;
export type FeedbackSubmitRequest = z.infer<typeof FeedbackSubmitRequestSchema>;
export type FeedbackSubmitResponse = z.infer<typeof FeedbackSubmitResponseSchema>;
export type LessonProgressUpsertRequest = z.infer<typeof LessonProgressUpsertRequestSchema>;
export type LessonProgressUpsertResponse = z.infer<typeof LessonProgressUpsertResponseSchema>;
export type ClassNotesUpsertRequest = z.infer<typeof ClassNotesUpsertRequestSchema>;
export type ClassNotesUpsertResponse = z.infer<typeof ClassNotesUpsertResponseSchema>;
export type ParseScheduleRequest = z.infer<typeof ParseScheduleRequestSchema>;
export type ParseScheduleResponse = z.infer<typeof ParseScheduleResponseSchema>;
export type GenerateSegmentsRequest = z.infer<typeof GenerateSegmentsRequestSchema>;
export type GenerateSegmentsResponse = z.infer<typeof GenerateSegmentsResponseSchema>;
export type GenerateUnitDraftRequest = z.infer<typeof GenerateUnitDraftRequestSchema>;
export type GenerateUnitDraftResponse = z.infer<typeof GenerateUnitDraftResponseSchema>;
export type GenerateContinuityRequest = z.infer<typeof GenerateContinuityRequestSchema>;
export type GenerateContinuityResponse = z.infer<typeof GenerateContinuityResponseSchema>;
export type CreateUploadUrlRequest = z.infer<typeof CreateUploadUrlRequestSchema>;
export type CreateUploadUrlResponse = z.infer<typeof CreateUploadUrlResponseSchema>;
export type AiJobEnqueueResponse = z.infer<typeof AiJobEnqueueResponseSchema>;
export type AiJobStatusResponse = z.infer<typeof AiJobStatusResponseSchema>;
export type AiJobControlResponse = z.infer<typeof AiJobControlResponseSchema>;
export type CourseListResponse = z.infer<typeof CourseListResponseSchema>;
export type CourseDetailResponse = z.infer<typeof CourseDetailResponseSchema>;
export type CourseCreateRequest = z.infer<typeof CourseCreateRequestSchema>;
export type CourseDuplicateRequest = z.infer<typeof CourseDuplicateRequestSchema>;
export type CourseCurriculumCopyRequest = z.infer<typeof CourseCurriculumCopyRequestSchema>;
export type CourseDeleteRequest = z.infer<typeof CourseDeleteRequestSchema>;
export type CourseShareUpdateRequest = z.infer<typeof CourseShareUpdateRequestSchema>;
export type CourseShareResponse = z.infer<typeof CourseShareResponseSchema>;
export type CourseCollaboratorInviteRequest = z.infer<typeof CourseCollaboratorInviteRequestSchema>;
export type CourseOwnershipTransferRequest = z.infer<typeof CourseOwnershipTransferRequestSchema>;
export type CourseCollaboratorsResponse = z.infer<typeof CourseCollaboratorsResponseSchema>;
export type CourseInvitationsResponse = z.infer<typeof CourseInvitationsResponseSchema>;
export type CourseInvitationAcceptRequest = z.infer<typeof CourseInvitationAcceptRequestSchema>;
export type CourseActivityResponse = z.infer<typeof CourseActivityResponseSchema>;
export type NotificationListResponse = z.infer<typeof NotificationListResponseSchema>;
export type SchoolOverviewResponse = z.infer<typeof SchoolOverviewResponseSchema>;
export type SchoolJoinRequest = z.infer<typeof SchoolJoinRequestSchema>;
export type AdminOverviewResponse = z.infer<typeof AdminOverviewResponseSchema>;
export type AdminTeacherListResponse = z.infer<typeof AdminTeacherListResponseSchema>;
export type AdminTeacherDetailResponse = z.infer<typeof AdminTeacherDetailResponseSchema>;
export type AdminScheduleQuery = z.infer<typeof AdminScheduleQuerySchema>;
export type AdminScheduleResponse = z.infer<typeof AdminScheduleResponseSchema>;
export type AdminCourseListResponse = z.infer<typeof AdminCourseListResponseSchema>;
export type AdminCourseDetailResponse = z.infer<typeof AdminCourseDetailResponseSchema>;
export type AdminCurriculumResponse = z.infer<typeof AdminCurriculumResponseSchema>;
export type AdminSchoolResponse = z.infer<typeof AdminSchoolResponseSchema>;
export type AdminInvitePolicyUpdateRequest = z.infer<typeof AdminInvitePolicyUpdateRequestSchema>;
export type AdminTeacherInviteRequest = z.infer<typeof AdminTeacherInviteRequestSchema>;
export type AdminTeacherInviteResponse = z.infer<typeof AdminTeacherInviteResponseSchema>;
export type AdminSchoolInvitation = z.infer<typeof AdminSchoolInvitationSchema>;
export type AdminSchoolInvitationRevokeResponse = z.infer<
  typeof AdminSchoolInvitationRevokeResponseSchema
>;
export type AdminMembershipStatusUpdateRequest = z.infer<
  typeof AdminMembershipStatusUpdateRequestSchema
>;
export type AdminMembershipStatusUpdateResponse = z.infer<
  typeof AdminMembershipStatusUpdateResponseSchema
>;
export type AdminClaimRequestCreate = z.infer<typeof AdminClaimRequestCreateSchema>;
export type AdminClaimRequestResponse = z.infer<typeof AdminClaimRequestResponseSchema>;
export type AdminClaimReviewRequest = z.infer<typeof AdminClaimReviewRequestSchema>;
export type AdminClaimReviewResponse = z.infer<typeof AdminClaimReviewResponseSchema>;
export type SchoolInvitationAcceptResponse = z.infer<typeof SchoolInvitationAcceptResponseSchema>;
export type SchoolSearchResponse = z.infer<typeof SchoolSearchResponseSchema>;
export type LessonCommentsResponse = z.infer<typeof LessonCommentsResponseSchema>;
export type LessonCommentCreateRequest = z.infer<typeof LessonCommentCreateRequestSchema>;
export type CoursePacingResponse = z.infer<typeof CoursePacingResponseSchema>;
export type CoursePacingSharingUpdateRequest = z.infer<
  typeof CoursePacingSharingUpdateRequestSchema
>;
export type CourseUpdateRequest = z.infer<typeof CourseUpdateRequestSchema>;
export type CourseOrderUpdateRequest = z.infer<typeof CourseOrderUpdateRequestSchema>;
export type UnitCreateRequest = z.infer<typeof UnitCreateRequestSchema>;
export type UnitUpdateRequest = z.infer<typeof UnitUpdateRequestSchema>;
export type UnitSlides = z.infer<typeof UnitSlidesSchema>;
export type LessonSlides = z.infer<typeof LessonSlidesSchema>;
export type UnitSlidesProgressUpsertRequest = z.infer<typeof UnitSlidesProgressUpsertRequestSchema>;
export type UnitSlidesProgressResponse = z.infer<typeof UnitSlidesProgressResponseSchema>;
export type LessonSlidesProgressUpsertRequest = z.infer<
  typeof LessonSlidesProgressUpsertRequestSchema
>;
export type LessonSlidesProgressResponse = z.infer<typeof LessonSlidesProgressResponseSchema>;
export type LessonCreateRequest = z.infer<typeof LessonCreateRequestSchema>;
export type LessonUpdateRequest = z.infer<typeof LessonUpdateRequestSchema>;
export type CurriculumRangeCreateRequest = z.infer<typeof CurriculumRangeCreateRequestSchema>;
export type LessonWorkspaceResponse = z.infer<typeof LessonWorkspaceResponseSchema>;
export type LessonShareResponse = z.infer<typeof LessonShareResponseSchema>;
export type PublicLessonResponse = z.infer<typeof PublicLessonResponseSchema>;
export type PublicCurriculumResponse = z.infer<typeof PublicCurriculumResponseSchema>;
export type PublicCurriculumImportRequest = z.infer<typeof PublicCurriculumImportRequestSchema>;
export type SegmentCreateRequest = z.infer<typeof SegmentCreateRequestSchema>;
export type SegmentUpdateRequest = z.infer<typeof SegmentUpdateRequestSchema>;
export type SegmentReorderRequest = z.infer<typeof SegmentReorderRequestSchema>;
export type ClassroomResumeResponse = z.infer<typeof ClassroomResumeResponseSchema>;
export type ClassMeetingUpsertRequest = z.infer<typeof ClassMeetingUpsertRequestSchema>;
export type ClassMeetingResponse = z.infer<typeof ClassMeetingResponseSchema>;
export type ClassMeetingLookupQuery = z.infer<typeof ClassMeetingLookupQuerySchema>;
export type ClassMeetingLookupResponse = z.infer<typeof ClassMeetingLookupResponseSchema>;
export type SectionLessonPlanShiftRequest = z.infer<typeof SectionLessonPlanShiftRequestSchema>;
export type SectionLessonPlanResponse = z.infer<typeof SectionLessonPlanResponseSchema>;
export type SectionPlanningContextQuery = z.infer<typeof SectionPlanningContextQuerySchema>;
export type SectionPlanningContextResponse = z.infer<typeof SectionPlanningContextResponseSchema>;
export type DeleteEntityResponse = z.infer<typeof DeleteEntityResponseSchema>;

export { positionCurriculumUnits, reflowLessonRanges } from './curriculum-pacing.js';
export * from './lesson-resources.js';
