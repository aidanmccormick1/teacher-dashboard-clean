# TeacherOS MCP

TeacherOS exposes a Model Context Protocol server at `/mcp`. It lets compatible AI clients read a teacher's workspace and, when approved, create and manage courses, lesson plans, schedules, notes, calendar entries, and collaboration settings.

## Server URL and local setup

The profile page shows the MCP address configured for the current deployment. For a local app, the default is `http://localhost:3001/mcp`.

Set these API environment values:

```dotenv
APP_PUBLIC_URL=http://localhost:5173
MCP_PUBLIC_URL=http://localhost:3001/mcp
```

Production requires HTTPS for both the TeacherOS web app URL and the MCP public URL. On Render, `MCP_PUBLIC_URL` can be omitted when `RENDER_EXTERNAL_URL` is available. Set `APP_PUBLIC_URL` to the public TeacherOS web origin so the sign-in and consent page opens on the right site.

The API database migration creates dynamic OAuth client, one-time authorization code, and token tables. The Render start command applies database migrations before starting the API.

## Connect an AI client

1. Add the MCP address shown in **Profile → AI connections** as a custom remote MCP server in the AI client.
2. Start the connection. The client discovers the TeacherOS OAuth endpoints and registers itself.
3. Sign in to TeacherOS in the consent page.
4. Choose whether to allow content changes and persistent access, then connect.

In ChatGPT on the web, add a custom MCP server from **Plugins**: select **+**, choose **Add custom MCP server**, enter the public HTTPS endpoint, select OAuth, then create the plugin and scan its tools. Developer Mode is not required for this current flow. OpenAI's current documentation does not list Plus for custom MCP connections; Pro supports read and fetch, while Business and Enterprise/Edu support full MCP. Workspace permissions may restrict who can add custom servers. Follow the current [ChatGPT custom MCP server instructions](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt). Other clients must support Streamable HTTP MCP and OAuth authorization code with PKCE.

TeacherOS publishes authorization-server and protected-resource metadata at the standard `/.well-known/` paths. Unauthenticated MCP requests receive a bearer challenge that points compatible clients to the protected-resource metadata. Dynamic client registration accepts public clients with exact HTTPS or loopback redirect URIs. The authorization flow uses PKCE S256, short-lived one-time codes, audience-bound opaque access tokens, and rotating refresh tokens. Access tokens last one hour. If `offline_access` is approved and supported by the client, refresh tokens rotate with a 30-day expiry window. Only token hashes are stored.

## Permissions

The consent page always grants `teacheros:read` because the server needs read access to load the teacher's workspace context.

- `teacheros:read`: profile, schedule, school calendar, meetings, courses, lessons, progress, notes, comments, notifications, collaboration, and AI job status.
- `teacheros:write`: add, update, reorder, archive, restore, share, or delete supported TeacherOS content; update class progress, notes, calendar, schedule, and preferences; invite or remove collaborators.
- `teacheros:ai`: send prompts and relevant schedule or lesson context to the configured AI provider for schedule extraction, continuity suggestions, or lesson drafts. Draft results are returned for review and are not saved automatically.
- `offline_access`: allow a compatible client to refresh its access while the teacher is away.

Write access includes destructive actions and external effects such as collaborator invitation emails. Tool descriptions and annotations identify those actions. AI processing has its own consent option so a teacher can allow content changes without also sending prompts to an AI provider, or allow AI drafts without approving content changes. The consent page explains each requested permission before it is granted. A teacher can revoke an AI client at any time from **Profile → AI connections**. Revocation disables all current tokens issued to that client for the teacher.

Every tool calls the existing TeacherOS API with the OAuth identity, so course ownership, school roles, validation, and other API permission checks continue to apply. The MCP surface does not include account reset or credential changes.

## Available tools

The server currently exposes tools for:

- Teacher profile reads and updates, dashboard, preferences, class schedule, school calendar, and meeting dates.
- Course, section, unit, lesson, and lesson-step reads and edits, including ordering, duplication, archiving, restoration, and deletion.
- Section pacing plans, meeting overrides, lesson progress, class notes, lesson comments, holidays, and notifications.
- Course collaborators, invitations, progress sharing, course sharing, and course activity.
- Schedule extraction and reviewed schedule import, school-year dates, calendar event commits, and school timezone.
- AI unit and lesson drafting, schedule parsing, continuity plans, and Hobie lesson drafts. Draft tools return proposals for review and do not save the generated content.

The MCP endpoint also provides a capabilities resource and a `plan-a-unit` prompt. The tools use the same request validation and authorization rules as the TeacherOS web app.

## Maintenance

If the public site or API hostname changes, update `APP_PUBLIC_URL` and `MCP_PUBLIC_URL` (or use the Render service URL), and redeploy the API. Profile reads the public MCP endpoint returned by the API, so a separately hosted MCP domain is copied correctly.
