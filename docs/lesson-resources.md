# Lesson resources

On an existing lesson, Hobie defaults to **Add to lesson**. Requests such as “add a single quiz” produce one proposed step and its editable quiz, using the saved lesson as context. Applying it inserts that step and resource together, without updating the existing lesson fields, steps, or resources. Repeated apply requests reuse the same step, including after a lost response. Full lesson drafting is available through the explicit **Plan lesson** choice; clear quiz/worksheet addition requests stay scoped even there.

Creation actions appear only while a teacher edits the corresponding step's title, directions, or other fields, and only when its instructions explicitly call for a resource activity. Moving focus outside that step hides new suggestions. Keyboard navigation follows the same rule, while focus inside resource controls keeps the step active. Saved resources remain available to open while browsing. Generic speaking, discussion, practice, assessment, and instruction labels do not trigger suggestions; a bare Video, Quiz, or Worksheet title is insufficient. “Students take a written test” offers a test, while “students fill in a worksheet” offers a worksheet. The saved course, grade, objective, and activity supply generation context.

Suggestions distinguish doing an activity from mentioning a resource. Video discussion or reflection does not prompt a new search unless students are explicitly asked to watch a video in that step. Optional videos, filming/student video projects, video calls, repeat viewings, and videos with an existing link do not trigger Find video. Group work offers a resource only when its instructions name an actual quiz, worksheet, or video activity. Quiz preparation and review of earlier quizzes or worksheets do not request new documents. The current activity's suggestion takes priority over an older saved resource; saved resources remain selectable. Failed or abandoned attempts for an unrelated activity do not leave a creation button behind. This matching runs locally and makes no AI request while teachers edit.

Create quiz or Create test opens a small setup card with two questions about the assessment goal and how students should answer. Teachers choose Quiz or Test and coverage of This step or the Whole lesson. A test defaults to whole-lesson coverage and a progression in difficulty. Subject-specific examples explain recall and application. The initial answer format follows explicit instructions in the step, then the selected focus. The question picker allows 2 to 20 for quizzes and 2 to 40 for tests; its suggestion uses the selected coverage's duration, answer format, and difficulty. Manual counts stay fixed. Difficulty offers Extra support, At lesson level, More challenge, or Build in difficulty.

More options adds an exact question mix: multiple choice, true/false, short answer, and extended response. Counts add to the overall total, which becomes read-only until the custom mix is turned off. Other controls set 3 to 5 choices per multiple-choice question, an optional 1 to 180 minute limit, one point per question or weighting by type, and brief include/avoid instructions. Weighted points are 1 for choice questions, 2 for short answers, and 4 for extended responses; teachers can edit points afterward. Whole-lesson generation includes the lesson's other steps, bounded to 50 steps and 700 characters per description. Step coverage sends only the selected step plus the lesson overview and objective.

Back, Close, outside click, and Escape make no AI call. Back preserves choices. Final Create makes one model request. The generator validates the total, exact type counts, choice counts, distinct options, answer-option consistency, and duplicate prompts before saving; incorrect output produces a retryable error. Answer space and point weights are set locally. Transitions respect reduced motion. Older API requests retain their default quiz behavior.

Quizzes, tests, and worksheets open in an editor with editable titles, instructions, questions, choices, response space, and grading points. Assessments also expose type and time limit. Changing a question type adjusts choices and writing space while retaining its answer key for teacher review. Answers and explanations live in the separate teacher key. Save, Done, and Download PDF preserve edits. A rewrite sends only the requested question and preserves its type, option count, points, and response space. Explicit requests to add a test through Hobie append one test step and document, including in planning mode, without replacing the existing lesson.

## Storage and downloads

Migration `0032_lesson_resources.sql` adds a resource table. Each `(lesson, step, resource type)` has one stable record. Generation reserves that slot before contacting OpenAI, including across separate API processes. Repeated clicks return the saved record or its pending status. Failed requests can retry; abandoned reservations can be reclaimed after two minutes. Completed resources open instead of generating again.

Document JSON is the editable source. PDFs render the current saved revision with an embedded Noto Sans font, Quiz or Test heading, total points, optional time limit, name/date lines, numbered questions, writing space, and pagination. The teacher key uses a separate heading and export. Downloading and manual editing use no model tokens. The font and its OFL license are bundled in `apps/api/assets`. No external file storage is needed for these PDFs.

Resources appear beside their step and in Resources. Documents also appear under Materials. Sharing a lesson or curriculum reads those same saved records, so a newly downloaded PDF reflects the teacher's latest saved changes. Shared lesson pages refresh on returning to the tab. Public PDF routes validate the active sharing token on every request and never include answers. Disabling sharing revokes those downloads. Imported public copies have their own resources and step associations, without the source teacher's answer key. Private lesson/course copies retain their resources and keys.

## OpenAI configuration

The implementation uses the existing backend `OPENAI_API_KEY`. No new key is created or exposed to the browser.

- `OPENAI_MODEL_GENERATE_SEGMENTS` also generates documents and revises individual questions.
- `OPENAI_MODEL_FIND_VIDEO` defaults to `gpt-5-mini` and must support Responses API web search and structured outputs.

Video lookup requires the web search tool and checks the chosen URL against returned source URLs. Results are limited to supported educational video hosts and direct video paths. YouTube results also need a successful oEmbed availability check. A failed or ungrounded search produces a retryable error, rather than saving a guessed URL.

The search request follows the official [OpenAI web search guide](https://developers.openai.com/api/docs/guides/tools-web-search) and uses its returned source list for URL validation.

## Verification

The database integration suite uses a disposable Postgres database and mocked OpenAI responses. It covers concurrency, persistence, direct edits, optimistic revisions, one-question rewrites, private/public PDFs, sharing revocation, copied resources, answer-key privacy, and rejected unsourced video URLs. Existing curriculum tests and web tests also run.

The browser walkthrough uses the real UI and API against the disposable database, with only the upstream AI/search responses mocked. It covers quiz and worksheet generation, direct edits, downloads, single-question rewriting, opening videos, reopening saved resources, mobile layout, Escape, and public downloads without sign-in. Student and teacher PDFs are rendered and visually inspected before delivery. Live OpenAI calls require the configured deployment key; verification does not spend that key's tokens.
