import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import type {
  CallToolResult,
  StandardSchemaWithJSON,
  ToolAnnotations
} from '@modelcontextprotocol/server';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod4';

import type { AppConfig } from '../config.js';
import { getMcpAuthChallenge, getMcpTokenPrincipal, touchMcpAccessToken } from './mcp-oauth.js';

const readScope = 'teacheros:read';
const writeScope = 'teacheros:write';
const aiScope = 'teacheros:ai';
const uuid = z.string().uuid();
const maybeText = z.string().nullable();
const noArgs = z.object({});

type JsonInputSchema = z.ZodObject<z.ZodRawShape> & StandardSchemaWithJSON<unknown, unknown>;
type ToolCommand = {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: Record<string, unknown>;
};
type ApiCallResult = CallToolResult & {
  structuredContent?: { result: unknown; status: number };
};

function requestToken(request: Request | undefined): string | null {
  const value = request?.headers.get('authorization');
  return value?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? null;
}

function annotations(
  readOnlyHint: boolean,
  destructiveHint = false,
  openWorldHint = false,
  idempotentHint = false
): ToolAnnotations {
  return { readOnlyHint, destructiveHint, openWorldHint, idempotentHint };
}

function security(scope: string) {
  return {
    securitySchemes: [
      {
        type: 'oauth2',
        scopes:
          scope === writeScope
            ? [readScope, writeScope]
            : scope === aiScope
              ? [readScope, aiScope]
              : [readScope]
      }
    ]
  };
}

function authFailure(
  config: AppConfig,
  scope: string,
  message: string,
  error: 'invalid_token' | 'insufficient_scope' = 'invalid_token'
): ApiCallResult {
  const challenge = getMcpAuthChallenge(config, scope, error);
  const withDescription = `${challenge}, error_description="${message.replaceAll('"', '')}"`;
  return {
    content: [{ type: 'text' as const, text: message }],
    isError: true as const,
    _meta: { 'mcp/www_authenticate': withDescription }
  };
}

async function callTeacherApi(
  app: FastifyInstance,
  config: AppConfig,
  token: string | null,
  requiredScope: string,
  command: ToolCommand
): Promise<ApiCallResult> {
  if (!token) {
    return authFailure(
      config,
      requiredScope,
      'Connect a TeacherOS account to read your workspace or make this change.'
    );
  }

  const response = await app.inject({
    method: command.method,
    url: command.path,
    headers: { authorization: `Bearer ${token}` },
    ...(command.body === undefined ? {} : { payload: command.body })
  });
  const result = response.body ? response.json<unknown>() : null;
  if (response.statusCode === 401 || response.headers['www-authenticate']) {
    const message =
      response.statusCode === 401
        ? 'This TeacherOS connection has expired or was revoked. Reconnect your account to continue.'
        : 'This connection needs additional TeacherOS permissions.';
    return authFailure(
      config,
      requiredScope,
      message,
      response.statusCode === 403 ? 'insufficient_scope' : 'invalid_token'
    );
  }

  const resultContent = {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(result)
      }
    ],
    structuredContent: { result, status: response.statusCode }
  };
  return response.statusCode >= 400
    ? { ...resultContent, isError: true as const }
    : { ...resultContent, isError: false as const };
}

function addApiTool<TSchema extends JsonInputSchema>(
  server: McpServer,
  app: FastifyInstance,
  config: AppConfig,
  token: string | null,
  input: {
    name: string;
    title: string;
    description: string;
    schema: TSchema;
    scope: typeof readScope | typeof writeScope | typeof aiScope;
    annotations: ToolAnnotations;
    command: (args: z.output<TSchema>) => ToolCommand;
  }
) {
  server.registerTool(
    input.name,
    {
      title: input.title,
      description: input.description,
      inputSchema: input.schema as StandardSchemaWithJSON<unknown, unknown>,
      annotations: input.annotations,
      _meta: security(input.scope)
    },
    async (args: unknown): Promise<CallToolResult> =>
      callTeacherApi(app, config, token, input.scope, input.command(args as z.output<TSchema>))
  );
}

function createTeacherOsMcpServer(
  app: FastifyInstance,
  config: AppConfig,
  request: Request | undefined
) {
  const token = requestToken(request);
  const server = new McpServer({ name: 'TeacherOS', version: '2.0.0' });

  server.registerResource(
    'capabilities',
    'teacheros://capabilities',
    {
      title: 'TeacherOS MCP capabilities',
      description: 'A quick map of the TeacherOS teaching, planning, and classroom tools.',
      mimeType: 'application/json'
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify({
            product: 'TeacherOS',
            domains: [
              'teacher profile and school context',
              'today, class schedule, and school calendar',
              'courses, sections, units, lessons, and lesson steps',
              'lesson progress, class notes, and collaboration',
              'AI-assisted schedule parsing and lesson planning'
            ],
            writePolicy:
              'Write tools change only the authenticated teacher’s workspace and continue to use TeacherOS permissions. The server does not expose account reset or credential-management operations.'
          })
        }
      ]
    })
  );

  server.registerPrompt(
    'plan-a-unit',
    {
      title: 'Plan a unit in TeacherOS',
      description:
        'Gather the course context, draft a unit, and save it after the teacher approves.',
      argsSchema: z.object({
        courseId: uuid,
        focus: z.string().min(3).max(500),
        meetingCount: z.number().int().min(2).max(30).default(6)
      })
    },
    ({ courseId, focus, meetingCount }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Plan a ${meetingCount}-meeting unit for course ${courseId}. Focus: ${focus}. First read the course and its existing units. Draft with teacheros_generate_unit_draft, show the proposed title, sequence, and objectives, then create the unit and lessons only after the teacher approves the draft.`
          }
        }
      ]
    })
  );

  const courseIdInput = z.object({ courseId: uuid });
  const lessonIdInput = z.object({ lessonId: uuid });
  const sectionIdInput = z.object({ sectionId: uuid });
  const unitIdInput = z.object({ unitId: uuid });

  server.registerTool(
    'teacheros_get_profile',
    {
      title: 'Get TeacherOS profile',
      description:
        'Return the signed-in teacher’s stable profile ID, name, email, and school label.',
      inputSchema: noArgs,
      outputSchema: z.object({
        id: z.string().min(1),
        name: z.string().optional(),
        email: z.string().email().optional(),
        nickname: z.string().optional()
      }),
      annotations: annotations(true, false, false, true),
      _meta: { ...security(readScope), 'openai/profile': true }
    },
    async () => {
      const result = await callTeacherApi(app, config, token, readScope, {
        method: 'GET',
        path: '/v1/profile'
      });
      if ('isError' in result && result.isError) return result;
      const response = result.structuredContent?.result as {
        user?: { id?: string; fullName?: string | null; email?: string };
        school?: { name?: string } | null;
      };
      const profile = {
        id: response.user?.id ?? '',
        ...(response.user?.fullName ? { name: response.user.fullName } : {}),
        ...(response.user?.email ? { email: response.user.email } : {}),
        ...(response.school?.name ? { nickname: response.school.name } : {})
      };
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(profile) }],
        structuredContent: profile
      };
    }
  );

  const profileUpdateSchema = z
    .object({
      fullName: z.string().min(1).max(160).optional(),
      workEmail: z.string().email().optional(),
      phone: z.string().max(80).nullable().optional(),
      subjects: z.array(z.string().min(1).max(80)).max(20).optional(),
      grades: z.array(z.string().min(1).max(80)).max(20).optional()
    })
    .refine((value) => Object.values(value).some((item) => item !== undefined));
  server.registerTool(
    'teacheros_update_profile',
    {
      title: 'Update teacher profile',
      description:
        'Update the signed-in teacher’s name, work email, phone, subjects, or grade levels. School membership and role are preserved.',
      inputSchema: profileUpdateSchema,
      annotations: annotations(false, false, false, true),
      _meta: security(writeScope)
    },
    async (input) => {
      const current = await callTeacherApi(app, config, token, readScope, {
        method: 'GET',
        path: '/v1/profile'
      });
      if ('isError' in current && current.isError) return current;

      const profileResponse = current.structuredContent?.result as {
        user?: { fullName?: string | null; email: string };
        profile?: {
          role: 'teacher' | 'admin';
          phone: string | null;
          workEmail: string | null;
          subjects: string[];
          grades: string[];
        } | null;
        school?: {
          id: string;
          name: string;
          district: string | null;
          state: string | null;
        } | null;
      };
      if (!profileResponse.user?.fullName || !profileResponse.profile || !profileResponse.school) {
        return {
          content: [
            {
              type: 'text' as const,
              text: 'Complete TeacherOS onboarding before updating the teacher profile.'
            }
          ],
          isError: true
        };
      }

      return callTeacherApi(app, config, token, writeScope, {
        method: 'PATCH',
        path: '/v1/profile',
        body: {
          fullName: input.fullName ?? profileResponse.user.fullName,
          workEmail:
            input.workEmail ?? profileResponse.profile.workEmail ?? profileResponse.user.email,
          phone: input.phone === undefined ? profileResponse.profile.phone : input.phone,
          subjects: input.subjects ?? profileResponse.profile.subjects,
          grades: input.grades ?? profileResponse.profile.grades,
          role: profileResponse.profile.role,
          schoolId: profileResponse.school.id,
          schoolName: profileResponse.school.name,
          district: profileResponse.school.district,
          state: profileResponse.school.state
        }
      });
    }
  );

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_today',
    title: 'Get today’s teaching dashboard',
    description: 'Read today’s classes, current and next class, and any school holiday.',
    schema: noArgs,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: () => ({ method: 'GET', path: '/v1/dashboard/today' })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_schedule',
    title: 'Get class schedule',
    description: 'Read class sections, meeting days, times, rooms, and saved holidays.',
    schema: noArgs,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: () => ({ method: 'GET', path: '/v1/schedule' })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_school_calendar',
    title: 'Get school calendar',
    description:
      'Read the active school year, instructional dates, holidays, and special schedule days.',
    schema: noArgs,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: () => ({ method: 'GET', path: '/v1/school-calendar' })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_list_courses',
    title: 'List courses',
    description: 'List the teacher’s available and shared courses with their units and sections.',
    schema: z.object({
      status: z.enum(['active', 'archived', 'all']).optional().default('active')
    }),
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ status }) => ({
      method: 'GET',
      path: `/v1/courses?status=${status}`
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_course',
    title: 'Read a course',
    description: 'Read a course’s curriculum, units, lessons, and class sections.',
    schema: courseIdInput,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ courseId }) => ({ method: 'GET', path: `/v1/courses/${courseId}` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_lesson_workspace',
    title: 'Read a lesson workspace',
    description:
      'Read the lesson plan, ordered steps, resources, current revision, and sharing context.',
    schema: lessonIdInput,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ lessonId }) => ({ method: 'GET', path: `/v1/lessons/${lessonId}/workspace` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_section_plan',
    title: 'Read a class section’s lesson plan',
    description: 'Read the dated lesson plan and pacing for a class section.',
    schema: sectionIdInput,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ sectionId }) => ({ method: 'GET', path: `/v1/sections/${sectionId}/lesson-plans` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_section_planning_context',
    title: 'Read section planning context',
    description:
      'Read the section schedule, school calendar, lesson history, and planning constraints at a meeting index.',
    schema: z.object({ sectionId: uuid, meetingIndex: z.number().int().nonnegative() }),
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ sectionId, meetingIndex }) => ({
      method: 'GET',
      path: `/v1/sections/${sectionId}/planning-context?meetingIndex=${meetingIndex}`
    })
  });

  const courseCreateSchema = z.object({
    name: z.string().min(1).max(160),
    subject: maybeText,
    gradeLevel: maybeText,
    sourceCourseId: uuid.optional()
  });
  addApiTool(server, app, config, token, {
    name: 'teacheros_create_course',
    title: 'Create a course',
    description: 'Add a course to the teacher’s TeacherOS workspace.',
    schema: courseCreateSchema,
    scope: writeScope,
    annotations: annotations(false, false, false, false),
    command: (body) => ({ method: 'POST', path: '/v1/courses', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_update_course',
    title: 'Update a course',
    description: 'Change a course name, subject, grade level, or course order.',
    schema: z.object({
      courseId: uuid,
      name: z.string().min(1).optional(),
      subject: maybeText.optional(),
      gradeLevel: maybeText.optional(),
      sortIndex: z.number().int().nonnegative().optional()
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ courseId, ...body }) => ({
      method: 'PATCH',
      path: `/v1/courses/${courseId}`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_duplicate_course',
    title: 'Duplicate a course',
    description: 'Create a copy of a course and its curriculum under a new name.',
    schema: z.object({ courseId: uuid, name: z.string().min(1).max(160) }),
    scope: writeScope,
    annotations: annotations(false, false, false, false),
    command: ({ courseId, name }) => ({
      method: 'POST',
      path: `/v1/courses/${courseId}/duplicate`,
      body: { name }
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_archive_course',
    title: 'Archive a course',
    description:
      'Hide a course from the active workspace while keeping its curriculum and history.',
    schema: courseIdInput,
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ courseId }) => ({ method: 'PATCH', path: `/v1/courses/${courseId}/archive` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_restore_course',
    title: 'Restore an archived course',
    description: 'Return an archived course to the active workspace.',
    schema: courseIdInput,
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ courseId }) => ({ method: 'PATCH', path: `/v1/courses/${courseId}/restore` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_delete_course',
    title: 'Delete a course',
    description: 'Permanently delete a course after the teacher confirms the exact course name.',
    schema: z.object({ courseId: uuid, confirmation: z.literal('DELETE') }),
    scope: writeScope,
    annotations: annotations(false, true, false, false),
    command: ({ courseId, confirmation }) => ({
      method: 'DELETE',
      path: `/v1/courses/${courseId}`,
      body: { confirmation }
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_create_section',
    title: 'Add a class section',
    description: 'Add a class section to a course, including its meeting days, times, and room.',
    schema: z.object({
      courseId: uuid,
      sectionName: z.string().min(1).max(160),
      meetings: z.array(
        z.object({
          day: z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'A-Day', 'B-Day']),
          time: z
            .string()
            .regex(/^\d{2}:\d{2}$/)
            .nullable(),
          endTime: z
            .string()
            .regex(/^\d{2}:\d{2}$/)
            .nullable()
            .optional(),
          room: maybeText
        })
      )
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, false),
    command: (body) => ({ method: 'POST', path: '/v1/sections', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_update_section',
    title: 'Update a class section',
    description: 'Change a section name, linked course, or class meeting schedule.',
    schema: z.object({
      sectionId: uuid,
      courseId: uuid.optional(),
      sectionName: z.string().min(1).max(160).optional(),
      meetings: z
        .array(
          z.object({
            day: z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'A-Day', 'B-Day']),
            time: z
              .string()
              .regex(/^\d{2}:\d{2}$/)
              .nullable(),
            endTime: z
              .string()
              .regex(/^\d{2}:\d{2}$/)
              .nullable()
              .optional(),
            room: maybeText
          })
        )
        .optional()
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ sectionId, ...body }) => ({
      method: 'PATCH',
      path: `/v1/sections/${sectionId}`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_delete_section',
    title: 'Delete a class section',
    description:
      'Permanently delete a class section and its section-specific schedule and planning history. Confirm the exact section before calling this tool.',
    schema: z.object({ sectionId: uuid, confirmation: z.literal('DELETE') }),
    scope: writeScope,
    annotations: annotations(false, true, false, false),
    command: ({ sectionId }) => ({ method: 'DELETE', path: `/v1/sections/${sectionId}` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_create_unit',
    title: 'Add a curriculum unit',
    description: 'Add a unit to a course, with optional pacing range and slide deck.',
    schema: z.object({
      courseId: uuid,
      title: z.string().min(1).max(200),
      description: maybeText,
      orderIndex: z.number().int().nonnegative().optional(),
      plannedStartMeeting: z.number().int().nonnegative().nullable().optional(),
      plannedMeetingCount: z.number().int().positive().nullable().optional(),
      googleSlidesUrl: z.string().url().nullable().optional(),
      googleSlidesStartSlide: z.number().int().positive().optional()
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, false),
    command: ({ courseId, ...body }) => ({
      method: 'POST',
      path: `/v1/courses/${courseId}/units`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_update_unit',
    title: 'Update a curriculum unit',
    description: 'Change a unit title, description, order, pacing, or slide deck.',
    schema: z.object({
      unitId: uuid,
      title: z.string().min(1).optional(),
      description: maybeText.optional(),
      orderIndex: z.number().int().nonnegative().optional(),
      plannedStartMeeting: z.number().int().nonnegative().nullable().optional(),
      plannedMeetingCount: z.number().int().positive().nullable().optional(),
      googleSlidesUrl: z.string().url().nullable().optional(),
      googleSlidesStartSlide: z.number().int().positive().optional()
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ unitId, ...body }) => ({
      method: 'PATCH',
      path: `/v1/units/${unitId}`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_duplicate_unit',
    title: 'Duplicate a unit',
    description: 'Copy a unit and its lessons inside the same course.',
    schema: unitIdInput,
    scope: writeScope,
    annotations: annotations(false, false, false, false),
    command: ({ unitId }) => ({ method: 'POST', path: `/v1/units/${unitId}/duplicate` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_delete_unit',
    title: 'Delete a unit',
    description:
      'Permanently delete a unit and all lessons it contains. Confirm the exact unit before calling this tool.',
    schema: z.object({ unitId: uuid, confirmation: z.literal('DELETE') }),
    scope: writeScope,
    annotations: annotations(false, true, false, false),
    command: ({ unitId }) => ({ method: 'DELETE', path: `/v1/units/${unitId}` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_create_lesson',
    title: 'Add a lesson',
    description: 'Add a lesson to a unit with its objective, lesson plan, timing, and slide deck.',
    schema: z.object({
      unitId: uuid,
      title: z.string().min(1).max(200),
      description: maybeText,
      lessonPlan: z.record(z.string(), z.unknown()).optional(),
      googleSlidesUrl: z.string().url().nullable().optional(),
      googleSlidesStartSlide: z.number().int().positive().optional(),
      estimatedDurationMinutes: z.number().int().positive().nullable(),
      orderIndex: z.number().int().nonnegative().optional(),
      plannedStartMeeting: z.number().int().nonnegative().nullable().optional(),
      plannedMeetingCount: z.number().int().positive().nullable().optional()
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, false),
    command: ({ unitId, ...body }) => ({
      method: 'POST',
      path: `/v1/units/${unitId}/lessons`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_update_lesson',
    title: 'Update a lesson',
    description: 'Edit a lesson plan, objective, ordered steps, timing, or slide deck.',
    schema: z.object({
      lessonId: uuid,
      expectedRevision: z.number().int().nonnegative().optional(),
      title: z.string().min(1).optional(),
      description: maybeText.optional(),
      lessonPlan: z.record(z.string(), z.unknown()).optional(),
      steps: z.array(z.record(z.string(), z.unknown())).max(500).optional(),
      googleSlidesUrl: z.string().url().nullable().optional(),
      googleSlidesStartSlide: z.number().int().positive().optional(),
      estimatedDurationMinutes: z.number().int().positive().nullable().optional(),
      orderIndex: z.number().int().nonnegative().optional(),
      unitId: uuid.optional(),
      plannedStartMeeting: z.number().int().nonnegative().nullable().optional(),
      plannedMeetingCount: z.number().int().positive().nullable().optional()
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ lessonId, ...body }) => ({
      method: 'PATCH',
      path: `/v1/lessons/${lessonId}`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_duplicate_lesson',
    title: 'Duplicate a lesson',
    description: 'Copy a lesson, its plan, and its steps into the same unit.',
    schema: lessonIdInput,
    scope: writeScope,
    annotations: annotations(false, false, false, false),
    command: ({ lessonId }) => ({ method: 'POST', path: `/v1/lessons/${lessonId}/duplicate` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_delete_lesson',
    title: 'Delete a lesson',
    description:
      'Permanently delete a lesson from its unit. Confirm the exact lesson before calling this tool.',
    schema: z.object({ lessonId: uuid, confirmation: z.literal('DELETE') }),
    scope: writeScope,
    annotations: annotations(false, true, false, false),
    command: ({ lessonId }) => ({ method: 'DELETE', path: `/v1/lessons/${lessonId}` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_add_lesson_step',
    title: 'Add a lesson step',
    description: 'Add a timed instructional step to a lesson.',
    schema: z.object({
      lessonId: uuid,
      title: z.string().min(1),
      description: maybeText,
      durationMinutes: z.number().int().positive().nullable(),
      stepType: z.string().max(40).nullable().optional(),
      orderIndex: z.number().int().nonnegative().optional()
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, false),
    command: ({ lessonId, ...body }) => ({
      method: 'POST',
      path: `/v1/lessons/${lessonId}/segments`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_update_lesson_step',
    title: 'Update a lesson step',
    description: 'Change the text, type, timing, or order of a lesson step.',
    schema: z.object({
      segmentId: uuid,
      title: z.string().min(1).optional(),
      description: maybeText.optional(),
      durationMinutes: z.number().int().positive().nullable().optional(),
      stepType: z.string().max(40).nullable().optional(),
      orderIndex: z.number().int().nonnegative().optional()
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ segmentId, ...body }) => ({
      method: 'PATCH',
      path: `/v1/segments/${segmentId}`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_delete_lesson_step',
    title: 'Delete a lesson step',
    description:
      'Permanently remove a lesson step. Confirm the exact step before calling this tool.',
    schema: z.object({ segmentId: uuid, confirmation: z.literal('DELETE') }),
    scope: writeScope,
    annotations: annotations(false, true, false, false),
    command: ({ segmentId }) => ({ method: 'DELETE', path: `/v1/segments/${segmentId}` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_set_lesson_progress',
    title: 'Update lesson progress',
    description: 'Save a class section’s lesson status, completed steps, and carry-over note.',
    schema: z.object({
      sectionId: uuid,
      lessonId: uuid,
      status: z.enum([
        'not_started',
        'in_progress',
        'stopped_at_segment',
        'completed',
        'carried_over',
        'skipped',
        'needs_reteach'
      ]),
      currentSegmentId: uuid.nullable(),
      stoppedAtSegmentId: uuid.nullable(),
      completedSegmentIds: z.array(uuid),
      carryOverNote: maybeText,
      lastTaughtDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .nullable()
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: (body) => ({ method: 'POST', path: '/v1/lesson-progress/upsert', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_save_class_notes',
    title: 'Save class notes',
    description: 'Create or update raw or cleaned notes for a class meeting.',
    schema: z.object({
      sectionId: uuid,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      noteType: z.enum(['raw', 'cleaned']).optional().default('raw'),
      content: z.string().min(1).max(20_000)
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: (body) => ({ method: 'POST', path: '/v1/class-notes/upsert', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_add_holidays',
    title: 'Add school holidays',
    description: 'Add one or more no-school dates to the active school calendar.',
    schema: z.object({
      holidays: z.array(
        z.object({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          name: z.string().min(1).max(160)
        })
      )
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: (body) => ({ method: 'POST', path: '/v1/holidays', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_delete_holiday',
    title: 'Remove a school holiday',
    description:
      'Remove a no-school date from the school calendar. Confirm the exact holiday before calling this tool.',
    schema: z.object({ holidayId: uuid, confirmation: z.literal('DELETE') }),
    scope: writeScope,
    annotations: annotations(false, true, false, false),
    command: ({ holidayId }) => ({ method: 'DELETE', path: `/v1/holidays/${holidayId}` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_list_lesson_comments',
    title: 'Read lesson comments',
    description: 'Read the discussion thread attached to a lesson.',
    schema: lessonIdInput,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ lessonId }) => ({ method: 'GET', path: `/v1/lessons/${lessonId}/comments` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_add_lesson_comment',
    title: 'Add a lesson comment',
    description: 'Add a comment to a shared lesson discussion.',
    schema: z.object({ lessonId: uuid, body: z.string().min(1).max(5000) }),
    scope: writeScope,
    annotations: annotations(false, false, true, false),
    command: ({ lessonId, body }) => ({
      method: 'POST',
      path: `/v1/lessons/${lessonId}/comments`,
      body: { body }
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_notifications',
    title: 'Read notifications',
    description: 'Read invitations, collaboration updates, and other TeacherOS notifications.',
    schema: noArgs,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: () => ({ method: 'GET', path: '/v1/notifications' })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_mark_notification_read',
    title: 'Mark notification read',
    description: 'Mark one TeacherOS notification as read.',
    schema: z.object({ notificationId: uuid }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ notificationId }) => ({
      method: 'PATCH',
      path: `/v1/notifications/${notificationId}/read`
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_invite_course_collaborator',
    title: 'Invite a course collaborator',
    description:
      'Send a course invitation email to a teacher. Confirm the recipient and course first.',
    schema: z.object({
      courseId: uuid,
      email: z.string().email(),
      invitationMode: z.enum(['join_or_copy', 'copy_only']).optional()
    }),
    scope: writeScope,
    annotations: annotations(false, false, true, false),
    command: ({ courseId, ...body }) => ({
      method: 'POST',
      path: `/v1/courses/${courseId}/collaborators`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_course_collaborators',
    title: 'Read course collaborators',
    description: 'Read the people who own, edit, or have been invited to collaborate on a course.',
    schema: courseIdInput,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ courseId }) => ({ method: 'GET', path: `/v1/courses/${courseId}/collaborators` })
  });

  const unitDraftSchema = z.object({
    courseName: z.string().min(1),
    gradeLevel: maybeText,
    prompt: z.string().min(8).max(5000),
    meetingCount: z.number().int().min(2).max(30).optional().default(6),
    meetingDurationsMinutes: z
      .array(z.number().int().positive().max(1440))
      .min(2)
      .max(30)
      .optional()
  });
  addApiTool(server, app, config, token, {
    name: 'teacheros_generate_unit_draft',
    title: 'Draft a curriculum unit with AI',
    description:
      'Send the supplied course context to TeacherOS AI and return a unit outline for review. It does not save the draft.',
    schema: unitDraftSchema,
    scope: aiScope,
    annotations: annotations(false, false, true, false),
    command: (body) => ({ method: 'POST', path: '/v1/ai/generate-unit-draft', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_generate_lesson_steps',
    title: 'Draft lesson steps with AI',
    description:
      'Send the supplied lesson prompt to TeacherOS AI and return timed steps for review. It does not save the draft.',
    schema: z.object({
      lessonTitle: z.string().min(1),
      objective: maybeText,
      durationMinutes: z.number().int().positive().optional().default(45)
    }),
    scope: aiScope,
    annotations: annotations(false, false, true, false),
    command: (body) => ({ method: 'POST', path: '/v1/ai/generate-segments', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_parse_schedule',
    title: 'Read a schedule from text',
    description:
      'Send pasted schedule text to TeacherOS AI and extract class meetings for review. This does not change the saved schedule.',
    schema: z.object({ text: z.string().min(1).max(40_000) }),
    scope: aiScope,
    annotations: annotations(false, false, true, false),
    command: ({ text }) => ({ method: 'POST', path: '/v1/ai/parse-schedule', body: { text } })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_meeting_instances',
    title: 'List class meeting dates',
    description:
      'Read scheduled class meetings over a date range, with school calendar changes applied.',
    schema: z.object({
      sectionId: uuid.optional(),
      startDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      endDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
    }),
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ sectionId, startDate, endDate }) => {
      const query = new URLSearchParams();
      if (sectionId) query.set('sectionId', sectionId);
      if (startDate) query.set('startDate', startDate);
      if (endDate) query.set('endDate', endDate);
      return { method: 'GET', path: `/v1/meeting-instances${query.size ? `?${query}` : ''}` };
    }
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_preferences',
    title: 'Read teaching preferences',
    description: 'Read setup progress, walkthrough state, and year-plan week preferences.',
    schema: noArgs,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: () => ({ method: 'GET', path: '/v1/preferences' })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_update_preferences',
    title: 'Update teaching preferences',
    description: 'Save setup progress or year-plan week settings in the current teacher account.',
    schema: z.object({
      walkthroughDismissed: z.boolean().optional(),
      setupStep: z.enum(['schedule', 'calendar', 'courses', 'year_plan', 'complete']).optional(),
      returnPath: z.string().max(500).nullable().optional(),
      yearPlanWeeks: z
        .object({
          schoolYearId: uuid,
          firstWeekDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          termStartDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(20)
        })
        .nullable()
        .optional()
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: (body) => ({ method: 'PATCH', path: '/v1/preferences', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_reorder_courses',
    title: 'Reorder courses',
    description: 'Set the display order of courses in the current teacher workspace.',
    schema: z.object({ courseIds: z.array(uuid).min(1).max(500) }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: (body) => ({ method: 'PATCH', path: '/v1/courses/order', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_reorder_lessons',
    title: 'Reorder lessons in a unit',
    description:
      'Save a lesson order with revision checks so concurrent edits are not overwritten.',
    schema: z.object({
      unitId: uuid,
      items: z
        .array(
          z.object({
            id: uuid,
            orderIndex: z.number().int().nonnegative(),
            expectedRevision: z.number().int().nonnegative()
          })
        )
        .min(1)
        .max(500)
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ unitId, items }) => ({
      method: 'PATCH',
      path: `/v1/units/${unitId}/lesson-order`,
      body: { items }
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_shift_section_lesson_plan',
    title: 'Adjust a section lesson plan',
    description:
      'Move one lesson within a class section by a meeting delta or set an exact pacing range.',
    schema: z
      .object({
        sectionId: uuid,
        lessonId: uuid,
        meetingDelta: z
          .number()
          .int()
          .min(-10000)
          .max(10000)
          .refine((value) => value !== 0)
          .optional(),
        plannedStartMeeting: z.number().int().nonnegative().max(10000).optional(),
        plannedMeetingCount: z.number().int().positive().max(10000).optional(),
        expectedLastOperationId: uuid.nullable().optional()
      })
      .refine(
        (value) =>
          (value.meetingDelta !== undefined &&
            value.plannedStartMeeting === undefined &&
            value.plannedMeetingCount === undefined) ||
          (value.meetingDelta === undefined &&
            value.plannedStartMeeting !== undefined &&
            value.plannedMeetingCount !== undefined)
      ),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ sectionId, ...body }) => ({
      method: 'POST',
      path: `/v1/sections/${sectionId}/lesson-plans/shift`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_set_meeting_override',
    title: 'Change one class meeting',
    description: 'Save a date-specific meeting time, room, or cancellation for a class section.',
    schema: z.object({
      sectionId: uuid,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      scheduledStartTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .nullable()
        .optional(),
      startTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .nullable(),
      endTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .nullable(),
      room: maybeText,
      cancelled: z.boolean().optional().default(false)
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ sectionId, ...body }) => ({
      method: 'POST',
      path: `/v1/sections/${sectionId}/meeting-overrides`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_course_pacing',
    title: 'Read shared course pacing',
    description: 'Read class-group progress for a course when progress sharing is enabled.',
    schema: courseIdInput,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ courseId }) => ({ method: 'GET', path: `/v1/courses/${courseId}/pacing` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_set_course_pacing_sharing',
    title: 'Set course progress sharing',
    description: 'Allow or stop sharing class-group progress with course collaborators.',
    schema: z.object({ courseId: uuid, enabled: z.boolean() }),
    scope: writeScope,
    annotations: annotations(false, false, true, true),
    command: ({ courseId, enabled }) => ({
      method: 'PATCH',
      path: `/v1/courses/${courseId}/pacing-sharing`,
      body: { enabled }
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_set_course_sharing',
    title: 'Set course sharing',
    description: 'Enable or disable course sharing and school visibility for an owned course.',
    schema: z.object({
      courseId: uuid,
      enabled: z.boolean().optional(),
      schoolVisible: z.boolean().optional()
    }),
    scope: writeScope,
    annotations: annotations(false, false, true, true),
    command: ({ courseId, ...body }) => ({
      method: 'PATCH',
      path: `/v1/courses/${courseId}/share`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_remove_course_collaborator',
    title: 'Remove a course collaborator',
    description:
      'Remove a collaborator from an owned course. Confirm the intended person before calling this tool.',
    schema: z.object({
      courseId: uuid,
      userId: uuid,
      pendingOnly: z.boolean().optional(),
      confirmation: z.literal('REMOVE')
    }),
    scope: writeScope,
    annotations: annotations(false, true, true, false),
    command: ({ courseId, userId, pendingOnly, confirmation: _confirmation }) => ({
      method: 'DELETE',
      path: `/v1/courses/${courseId}/collaborators/${userId}${pendingOnly ? '?pendingOnly=true' : ''}`
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_set_school_timezone',
    title: 'Set school timezone',
    description: 'Set the IANA timezone used to build the school calendar and class meeting dates.',
    schema: z.object({ timezone: z.string().min(1).max(100) }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: (body) => ({ method: 'PATCH', path: '/v1/school/timezone', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_set_school_year',
    title: 'Set school year dates',
    description: 'Set the start and end dates for the active instructional year.',
    schema: z.object({
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: (body) => ({ method: 'POST', path: '/v1/school-year', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_commit_school_calendar',
    title: 'Save school calendar events',
    description:
      'Merge or replace instructional calendar events after reviewing their dates and labels.',
    schema: z.object({
      mode: z.enum(['merge', 'replace']),
      schoolYear: z.object({
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
      }),
      events: z.array(
        z.object({
          id: z.string().optional(),
          title: z.string().min(1),
          startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          type: z.enum([
            'no_school',
            'minimum_day',
            'half_day',
            'early_release',
            'late_start',
            'testing_schedule',
            'special_schedule',
            'other_abnormal',
            'testing',
            'other'
          ]),
          affectsInstruction: z.literal(true),
          scheduleKnown: z.boolean().optional().default(false),
          confidence: z.number().int().min(0).max(100).nullable().optional(),
          sourceText: maybeText.optional(),
          needsReview: z.boolean().optional().default(false)
        })
      ),
      overrides: z
        .array(
          z.object({
            date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            classGroup: z.string().min(1),
            occurrenceKey: z.string().min(1).max(100).optional().default('legacy'),
            startTime: z
              .string()
              .regex(/^\d{2}:\d{2}$/)
              .nullable(),
            endTime: z
              .string()
              .regex(/^\d{2}:\d{2}$/)
              .nullable(),
            room: maybeText,
            cancelled: z.boolean().optional().default(false)
          })
        )
        .optional()
        .default([]),
      approvedEventKeys: z.array(z.string()).optional()
    }),
    scope: writeScope,
    annotations: annotations(false, true, false, false),
    command: (body) => ({ method: 'POST', path: '/v1/school-calendar/commit', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_import_schedule',
    title: 'Parse a schedule for review',
    description:
      'Send pasted schedule text to TeacherOS AI and extract classes for review before applying them.',
    schema: z.object({ text: z.string().min(1).max(40_000) }),
    scope: aiScope,
    annotations: annotations(false, false, true, false),
    command: ({ text }) => ({ method: 'POST', path: '/v1/schedule/import', body: { text } })
  });

  const scheduleClassSchema = z.object({
    name: z.string().min(1),
    period: z.string().min(1),
    days: z
      .array(z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'A-Day', 'B-Day']))
      .min(1),
    time: z
      .string()
      .regex(/^\d{2}:\d{2}$/)
      .nullable(),
    endTime: z
      .string()
      .regex(/^\d{2}:\d{2}$/)
      .nullable()
      .optional(),
    room: maybeText,
    subject: z.string().min(1),
    grade: z.string().optional().default('')
  });
  addApiTool(server, app, config, token, {
    name: 'teacheros_apply_schedule',
    title: 'Apply a reviewed class schedule',
    description:
      'Replace the saved class schedule with the reviewed class list. Confirm the complete schedule first and pass confirmation APPLY.',
    schema: z.object({
      classes: z.array(scheduleClassSchema).min(1).max(200),
      confirmation: z.literal('APPLY')
    }),
    scope: writeScope,
    annotations: annotations(false, true, false, false),
    command: ({ confirmation: _confirmation, ...body }) => ({
      method: 'POST',
      path: '/v1/schedule/import/apply',
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_generate_continuity',
    title: 'Draft a next-class continuity plan',
    description:
      'Send the supplied lesson notes to TeacherOS AI for a short recap, next step, and adjustment.',
    schema: z.object({
      lessonTitle: z.string().min(1),
      lastSegmentTitle: maybeText,
      lastNote: maybeText,
      previousLessonSummary: maybeText
    }),
    scope: aiScope,
    annotations: annotations(false, false, true, false),
    command: (body) => ({ method: 'POST', path: '/v1/ai/generate-continuity', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_generate_hobie_draft',
    title: 'Draft a lesson with Hobie',
    description:
      'Send the lesson context and instruction to TeacherOS AI for a draft or addition. The result is not saved.',
    schema: z.object({
      lessonId: uuid,
      instruction: z.string().min(3).max(3000),
      mode: z.enum(['add', 'plan']).optional(),
      answer: z.string().max(300).optional()
    }),
    scope: aiScope,
    annotations: annotations(false, false, true, false),
    command: ({ lessonId, ...body }) => ({
      method: 'POST',
      path: `/v1/lessons/${lessonId}/hobie-draft`,
      body
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_course_activity',
    title: 'Read course activity',
    description: 'Read recent collaboration and curriculum changes for a course.',
    schema: z.object({
      courseId: uuid,
      limit: z.number().int().min(1).max(100).optional().default(20)
    }),
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ courseId, limit }) => ({
      method: 'GET',
      path: `/v1/courses/${courseId}/activity?limit=${limit}`
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_school',
    title: 'Read school workspace',
    description: 'Read the teacher’s school membership, school details, and calendar settings.',
    schema: noArgs,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: () => ({ method: 'GET', path: '/v1/school' })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_section_resume',
    title: 'Resume a class section',
    description: 'Read the last lesson, progress, carry-over note, and class notes for a section.',
    schema: sectionIdInput,
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ sectionId }) => ({ method: 'GET', path: `/v1/sections/${sectionId}/resume` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_class_meeting',
    title: 'Read a class meeting record',
    description: 'Read saved progress and notes for one scheduled or manual class meeting.',
    schema: z.object({
      sectionId: uuid,
      lessonId: uuid,
      meetingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      scheduledStartTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .nullable()
        .optional(),
      origin: z.enum(['scheduled', 'manual']).optional().default('scheduled')
    }),
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ sectionId, lessonId, meetingDate, scheduledStartTime, origin }) => {
      const query = new URLSearchParams({ lessonId, meetingDate, origin });
      if (scheduledStartTime) query.set('scheduledStartTime', scheduledStartTime);
      return { method: 'GET', path: `/v1/sections/${sectionId}/class-meeting?${query}` };
    }
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_save_class_meeting',
    title: 'Save a class meeting',
    description:
      'Record completed steps, teacher notes, and whether class ended for a specific meeting.',
    schema: z.object({
      sectionId: uuid,
      lessonId: uuid,
      meetingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      scheduledStartTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .nullable(),
      scheduledEndTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .nullable(),
      origin: z.enum(['scheduled', 'manual']).optional().default('scheduled'),
      completedStepIds: z.array(uuid),
      rawNote: maybeText,
      endClass: z.boolean().optional().default(false),
      expectedRevision: z.number().int().positive().nullable().optional()
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: (body) => ({ method: 'POST', path: '/v1/class-meetings/upsert', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_reorder_lesson_steps',
    title: 'Reorder lesson steps',
    description: 'Set the order of every step in a lesson in one validated update.',
    schema: z.object({ lessonId: uuid, segmentIds: z.array(uuid).min(1).max(500) }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ lessonId, segmentIds }) => ({
      method: 'PATCH',
      path: `/v1/lessons/${lessonId}/segments/reorder`,
      body: { segmentIds }
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_undo_section_plan_change',
    title: 'Undo a section plan change',
    description: 'Restore the previous pacing plan if this is still the most recent plan change.',
    schema: z.object({ sectionId: uuid, operationId: uuid }),
    scope: writeScope,
    annotations: annotations(false, true, false, false),
    command: ({ sectionId, operationId }) => ({
      method: 'POST',
      path: `/v1/sections/${sectionId}/lesson-plans/${operationId}/undo`
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_set_lesson_sharing',
    title: 'Set lesson sharing',
    description:
      'Publish or unpublish a lesson link. Enabling makes the lesson available to people with its public link.',
    schema: z.object({ lessonId: uuid, enabled: z.boolean() }),
    scope: writeScope,
    annotations: annotations(false, false, true, true),
    command: ({ lessonId, enabled }) => ({
      method: 'PATCH',
      path: `/v1/lessons/${lessonId}/share`,
      body: { enabled }
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_unit_slide_progress',
    title: 'Read unit slide progress',
    description: 'Read the saved slide number for a unit in a class section.',
    schema: z.object({ sectionId: uuid, unitId: uuid }),
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ sectionId, unitId }) => ({
      method: 'GET',
      path: `/v1/sections/${sectionId}/units/${unitId}/slides`
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_set_unit_slide_progress',
    title: 'Save unit slide progress',
    description: 'Save the current Google Slides position for a unit in a class section.',
    schema: z.object({ sectionId: uuid, unitId: uuid, currentSlide: z.number().int().positive() }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ sectionId, unitId, currentSlide }) => ({
      method: 'PATCH',
      path: `/v1/sections/${sectionId}/units/${unitId}/slides`,
      body: { currentSlide }
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_lesson_slide_progress',
    title: 'Read lesson slide progress',
    description: 'Read the saved slide number for a lesson in a class section.',
    schema: z.object({ sectionId: uuid, lessonId: uuid }),
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ sectionId, lessonId }) => ({
      method: 'GET',
      path: `/v1/sections/${sectionId}/lessons/${lessonId}/slides`
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_set_lesson_slide_progress',
    title: 'Save lesson slide progress',
    description: 'Save the current Google Slides position for a lesson in a class section.',
    schema: z.object({
      sectionId: uuid,
      lessonId: uuid,
      currentSlide: z.number().int().positive()
    }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ sectionId, lessonId, currentSlide }) => ({
      method: 'PATCH',
      path: `/v1/sections/${sectionId}/lessons/${lessonId}/slides`,
      body: { currentSlide }
    })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_import_school_calendar',
    title: 'Parse a school calendar for review',
    description:
      'Send calendar text to TeacherOS AI to extract school-year dates, events, and meeting overrides for review. It does not save changes.',
    schema: z.object({ text: z.string().min(1).max(40_000) }),
    scope: aiScope,
    annotations: annotations(false, false, true, false),
    command: ({ text }) => ({ method: 'POST', path: '/v1/school-calendar/import', body: { text } })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_get_ai_job',
    title: 'Check an AI job',
    description: 'Read the status, progress, output, and error for a queued AI task.',
    schema: z.object({ jobId: uuid }),
    scope: readScope,
    annotations: annotations(true, false, false, true),
    command: ({ jobId }) => ({ method: 'GET', path: `/v1/ai/jobs/${jobId}` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_cancel_ai_job',
    title: 'Cancel an AI job',
    description: 'Cancel a queued or running AI task that belongs to the signed-in teacher.',
    schema: z.object({ jobId: uuid }),
    scope: writeScope,
    annotations: annotations(false, false, false, true),
    command: ({ jobId }) => ({ method: 'POST', path: `/v1/ai/jobs/${jobId}/cancel` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_retry_ai_job',
    title: 'Retry an AI job',
    description: 'Retry a failed or cancelled AI task owned by the signed-in teacher.',
    schema: z.object({ jobId: uuid }),
    scope: aiScope,
    annotations: annotations(false, false, true, false),
    command: ({ jobId }) => ({ method: 'POST', path: `/v1/ai/jobs/${jobId}/retry` })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_queue_schedule_parse',
    title: 'Queue a schedule parse',
    description:
      'Send schedule text or file content to TeacherOS AI for extraction, then inspect its result with the AI job tools.',
    schema: z
      .object({
        text: z.string().min(1).optional(),
        imageBase64: z.string().min(1).optional(),
        fileBase64: z.string().min(1).optional(),
        fileName: z.string().min(1).optional(),
        fileMimeType: z.string().min(1).optional()
      })
      .refine((value) => Boolean(value.text || value.imageBase64 || value.fileBase64)),
    scope: aiScope,
    annotations: annotations(false, false, true, false),
    command: (body) => ({ method: 'POST', path: '/v1/ai/parse-schedule/queue', body })
  });

  addApiTool(server, app, config, token, {
    name: 'teacheros_queue_lesson_step_draft',
    title: 'Queue a lesson-step draft',
    description:
      'Send the lesson prompt to TeacherOS AI for a longer draft, then retrieve its proposal with the AI job tools.',
    schema: z.object({
      lessonTitle: z.string().min(1),
      objective: maybeText,
      durationMinutes: z.number().int().positive().optional().default(45)
    }),
    scope: aiScope,
    annotations: annotations(false, false, true, false),
    command: (body) => ({ method: 'POST', path: '/v1/ai/generate-segments/queue', body })
  });

  return server;
}

export async function mcpRoutes(app: FastifyInstance) {
  const handler = createMcpHandler(
    (context) => createTeacherOsMcpServer(app, app.config, context.requestInfo),
    {
      legacy: 'stateless',
      responseMode: 'auto',
      onerror: (error) => app.log.error({ error }, 'MCP request failed')
    }
  );
  const nodeHandler = toNodeHandler(handler, {
    maxRequestBodySize: 4 * 1024 * 1024,
    onerror: (error) => app.log.error({ error }, 'MCP HTTP adapter failed')
  });

  app.route({
    method: ['GET', 'POST', 'DELETE'],
    url: '/mcp',
    onRequest: async (request: FastifyRequest, reply) => {
      const authorization = request.headers.authorization;
      const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
      if (!token) {
        const hasAuthorization = authorization !== undefined;
        reply
          .header(
            'WWW-Authenticate',
            getMcpAuthChallenge(app.config, readScope, hasAuthorization ? 'invalid_token' : null)
          )
          .code(401)
          .send({ error: 'A valid TeacherOS MCP access token is required.' });
        return;
      }

      const principal = await getMcpTokenPrincipal(token, app.config);
      if (!principal) {
        reply
          .header('WWW-Authenticate', getMcpAuthChallenge(app.config, readScope, 'invalid_token'))
          .code(401)
          .send({ error: 'This TeacherOS MCP access token is invalid, expired, or revoked.' });
        return;
      }
      if (!principal.scopes.includes(readScope)) {
        reply
          .header(
            'WWW-Authenticate',
            getMcpAuthChallenge(app.config, readScope, 'insufficient_scope')
          )
          .code(403)
          .send({ error: 'This MCP connection does not have TeacherOS read access.' });
        return;
      }
      await touchMcpAccessToken(principal.id);

      reply.hijack();
      await nodeHandler(request.raw, reply.raw);
    },
    handler: async () => undefined
  });
}
