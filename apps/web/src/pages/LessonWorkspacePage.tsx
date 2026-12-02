import { HobieDraftingIllustration } from '../components/HobieHelper.js';
import { recordEdit, travelEdit } from '../lib/editHistory.js';
import { useAppAuth } from '../lib/auth.js';
import { FeedbackErrorAction } from '../components/FeedbackErrorAction.js';
import { useFeedbackContext } from '../lib/feedbackDiagnostics.js';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type {
  HobieLessonDraftResponse,
  LessonCommentsResponse,
  LessonResource,
  LessonWorkspaceResponse
} from '@teacheros/contracts';
import { UnitSlidesViewer } from '../components/UnitSlidesViewer.js';
import { ApiError, useApiClient } from '../lib/api.js';
import { isGoogleSlidesUrl } from '../lib/googleSlides.js';
import './LessonHobie.css';
import { LessonResourceLibrary, LessonResourceTools } from '../components/LessonResources.js';

type Workspace = LessonWorkspaceResponse;
type Step = Workspace['lesson']['segments'][number];
const types = [
  'Warm-up',
  'Instruction',
  'Discussion',
  'Activity',
  'Practice',
  'Review',
  'Assessment',
  'Exit Ticket',
  'Custom'
];
type EditDraft = Pick<
  Workspace['lesson'],
  'title' | 'description' | 'lessonPlan' | 'estimatedDurationMinutes' | 'segments'
>;
type StoredDraft = { revision: number; lesson: EditDraft; updatedAt: number };
const editableLesson = ({
  title,
  description,
  lessonPlan,
  estimatedDurationMinutes,
  segments
}: Workspace['lesson']): EditDraft => ({
  title,
  description,
  lessonPlan,
  estimatedDurationMinutes,
  segments
});
const rich = (value: string | null) => value ?? '';
const blurOnEscape = (event: KeyboardEvent<HTMLElement>) => {
  if (event.key === 'Escape') event.currentTarget.blur();
};

function RichField({
  fieldId,
  value,
  onChange,
  placeholder,
  activeFieldId,
  setActiveFieldId
}: {
  fieldId: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  activeFieldId: string | null;
  setActiveFieldId: (fieldId: string | null) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  const selection = useRef<Range | null>(null);
  const active = activeFieldId === fieldId;
  const rememberSelection = () => {
    const current = window.getSelection();
    if (!current?.rangeCount || !ref.current?.contains(current.anchorNode)) return;
    selection.current = current.getRangeAt(0).cloneRange();
  };
  const runCommand = (command: string, value?: string) => {
    const editor = ref.current;
    if (!editor) return;
    editor.focus({ preventScroll: true });
    const current = window.getSelection();
    if (current && selection.current) {
      current.removeAllRanges();
      current.addRange(selection.current);
    }
    document.execCommand(command, false, value);
    rememberSelection();
    onChange(editor.innerHTML);
  };
  useEffect(() => {
    // Parent autosave state updates on every edit. Never replace the DOM while
    // the teacher is typing or the browser loses the caret and the first click
    // appears to do nothing.
    if (!focused.current && ref.current && ref.current.innerHTML !== value) {
      ref.current.innerHTML = value;
    }
  }, [value]);
  return (
    <div className={`rich-field-wrap${active ? ' is-active' : ''}`} ref={wrapRef}>
      <div className="rich-toolbar" aria-label="Formatting" aria-hidden={!active} hidden={!active}>
        <button
          type="button"
          tabIndex={-1}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            runCommand('bold');
          }}
        >
          B
        </button>
        <button
          type="button"
          tabIndex={-1}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            runCommand('italic');
          }}
        >
          <em>I</em>
        </button>
        <button
          type="button"
          tabIndex={-1}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            runCommand('insertUnorderedList');
          }}
        >
          • List
        </button>
        <button
          type="button"
          tabIndex={-1}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            runCommand('insertOrderedList');
          }}
        >
          1. List
        </button>
        <button
          type="button"
          tabIndex={-1}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            runCommand('formatBlock', 'h3');
          }}
        >
          Heading
        </button>
        <button
          type="button"
          tabIndex={-1}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const href = window.prompt('Link URL (https://)');
            if (href && /^https?:\/\//i.test(href)) runCommand('createLink', href);
          }}
        >
          Link
        </button>
      </div>
      <div
        ref={ref}
        className="rich-field"
        contentEditable
        role="textbox"
        aria-label={placeholder}
        aria-multiline="true"
        spellCheck
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onMouseDown={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onFocus={() => {
          focused.current = true;
          setActiveFieldId(fieldId);
        }}
        onBlur={(event) => {
          focused.current = false;
          onChange(event.currentTarget.innerHTML);
          if (!wrapRef.current?.contains(event.relatedTarget)) {
            setActiveFieldId(null);
          }
        }}
        onInput={(e) => {
          rememberSelection();
          onChange(e.currentTarget.innerHTML);
        }}
        onSelect={rememberSelection}
        onKeyUp={rememberSelection}
        onPointerUp={rememberSelection}
        onKeyDown={(event) => {
          if (event.key === 'Escape') event.currentTarget.blur();
        }}
      />
    </div>
  );
}

export function LessonWorkspacePage() {
  const { lessonId = '' } = useParams();
  const { userId } = useAppAuth();
  const [params] = useSearchParams();
  return (
    <LessonWorkspaceEditor
      key={JSON.stringify([userId, lessonId, params.get('section')])}
      lessonId={lessonId}
      userId={userId ?? ''}
    />
  );
}

function LessonWorkspaceEditor({ lessonId, userId }: { lessonId: string; userId: string }) {
  const api = useApiClient();
  const [params] = useSearchParams();
  const sectionId = params.get('section');
  const [data, setData] = useState<Workspace | null>(null);
  useFeedbackContext({
    lessonId,
    sectionId,
    unitId: data?.unit.id ?? null,
    courseId: data?.course.id ?? null
  });
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<'saved' | 'unsaved' | 'saving' | 'error'>('saved');
  const revision = useRef(0);
  const savedVersion = useRef(0);
  const storageKey = useRef('');
  const recoveredStorage = useRef<{ key: string; raw: string } | null>(null);
  const clearRecoveredDraft = () => {
    const recovered = recoveredStorage.current;
    if (recovered && localStorage.getItem(recovered.key) === recovered.raw)
      localStorage.removeItem(recovered.key);
    recoveredStorage.current = null;
  };
  const blocked = useRef(false);
  const [recovery, setRecovery] = useState<StoredDraft | null>(null);
  const [conflict, setConflict] = useState(false);
  const [historyCount, setHistoryCount] = useState({ undo: 0, redo: 0 });
  const history = useRef<{ undo: EditDraft[]; redo: EditDraft[] }>({ undo: [], redo: [] });
  const timer = useRef<number | null>(null);
  const latest = useRef<Workspace | null>(null);
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const [dragged, setDragged] = useState<string | null>(null);
  const [hobieOpen, setHobieOpen] = useState(false);
  const [hobieInstruction, setHobieInstruction] = useState('');
  const [hobieModeChoice, setHobieModeChoice] = useState<'add' | 'plan' | null>(null);
  const hobieAdditionRequestId = useRef<string | null>(null);
  const [hobieAdditionNotice, setHobieAdditionNotice] = useState<string | null>(null);
  const [hobieAddedStepId, setHobieAddedStepId] = useState<string | null>(null);
  const [hobieResult, setHobieResult] = useState<HobieLessonDraftResponse | null>(null);
  const [hobieBusy, setHobieBusy] = useState(false);
  const hobieAsking = useRef(false);
  const [hobieApplying, setHobieApplying] = useState(false);
  const [hobieError, setHobieError] = useState<string | null>(null);
  const [hobieApplied, setHobieApplied] = useState(false);
  const hobieTrigger = useRef<HTMLButtonElement>(null);
  const hobiePanel = useRef<HTMLElement>(null);
  const hobieVersion = useRef(0);
  const [shareOpen, setShareOpen] = useState(false);
  const [generationOpen, setGenerationOpen] = useState(false);
  const [isGeneratingSteps, setIsGeneratingSteps] = useState(false);
  const hobieDrafting = hobieBusy || isGeneratingSteps;
  const [generatedSteps, setGeneratedSteps] = useState<Array<{
    title: string;
    description: string;
    durationMinutes: number;
  }> | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [resourceTitle, setResourceTitle] = useState('');
  const [resourceUrl, setResourceUrl] = useState('');
  const [resourceError, setResourceError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [activeRichFieldId, setActiveRichFieldId] = useState<string | null>(null);
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [comments, setComments] = useState<LessonCommentsResponse['comments']>([]);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentSaving, setCommentSaving] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const draftVersion = useRef(0);
  useEffect(() => {
    if (hobieOpen) {
      hobiePanel.current?.focus();
    }
  }, [hobieOpen, hobieBusy, isGeneratingSteps, hobieApplying, hobieResult, generatedSteps]);
  useEffect(() => {
    let active = true;
    void api
      .getLessonWorkspace(lessonId)
      .then((loaded) => {
        if (!active) return;
        revision.current = loaded.lesson.editRevision ?? 0;
        const prefix =
          'teacheros:lesson-draft:' +
          JSON.stringify([userId, loaded.course.id, lessonId, sectionId]) +
          ':';
        storageKey.current = prefix + crypto.randomUUID();
        try {
          const drafts = Object.keys(localStorage)
            .filter((key) => key.startsWith(prefix))
            .flatMap((key) => {
              const raw = localStorage.getItem(key);
              if (!raw) return [];
              try {
                return [{ key, raw, draft: JSON.parse(raw) as StoredDraft }];
              } catch {
                return [];
              }
            })
            .sort((a, b) => b.draft.updatedAt - a.draft.updatedAt);
          const recovered = drafts[0];
          if (recovered) {
            recoveredStorage.current = recovered;
            blocked.current = true;
            setRecovery(recovered.draft);
            setConflict(recovered.draft.revision !== revision.current);
            setStatus('unsaved');
          }
        } catch {
          setStatus('error');
        }
        latest.current = loaded;
        setData(loaded);
      })
      .catch((e) => {
        if (active) setError(e instanceof ApiError ? e.message : 'Could not load this lesson.');
      });
    return () => {
      active = false;
    };
  }, [api, lessonId, userId, sectionId]);
  useEffect(() => {
    if (!lessonId) return;
    void api
      .getLessonComments(lessonId)
      .then((response) => setComments(response.comments))
      .catch(() => undefined);
  }, [api, lessonId]);
  const storeDraft = (next: Workspace) => {
    try {
      localStorage.setItem(
        storageKey.current,
        JSON.stringify({
          revision: revision.current,
          lesson: editableLesson(next.lesson),
          updatedAt: Date.now()
        })
      );
    } catch {
      setStatus('error');
    }
  };
  const save = async (next: Workspace, version: number) => {
    if (blocked.current || version !== draftVersion.current) return;
    setStatus('saving');
    try {
      const { segments, ...fields } = editableLesson(next.lesson);
      const result = await api.updateLesson(next.lesson.id, {
        ...fields,
        steps: segments,
        expectedRevision: revision.current
      });
      if (result.savedLessonRevision === undefined) throw new Error('Missing save revision');
      revision.current = result.savedLessonRevision;
      savedVersion.current = version;
      if (version === draftVersion.current) {
        localStorage.removeItem(storageKey.current);
        clearRecoveredDraft();
        setStatus('saved');
      } else if (latest.current) {
        storeDraft(latest.current);
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        blocked.current = true;
        setConflict(true);
      }
      setStatus('error');
    }
  };
  const queue = (next: Workspace, delay = 650, record = true) => {
    if (blocked.current) return;
    if (record && latest.current) {
      history.current = recordEdit(history.current, editableLesson(latest.current.lesson));
      setHistoryCount({ undo: history.current.undo.length, redo: 0 });
    }
    const version = ++draftVersion.current;
    latest.current = next;
    setData(next);
    setStatus('unsaved');
    storeDraft(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      saveChain.current = saveChain.current.then(() => save(next, version));
    }, delay);
  };
  const replay = (direction: 'undo' | 'redo') => {
    if (blocked.current || !latest.current) return;
    const result = travelEdit(history.current, editableLesson(latest.current.lesson), direction);
    if (!result) return;
    history.current = result.history;
    setHistoryCount({ undo: history.current.undo.length, redo: history.current.redo.length });
    queue({ ...latest.current, lesson: { ...latest.current.lesson, ...result.value } }, 0, false);
  };
  const replayRef = useRef(replay);
  replayRef.current = replay;
  useEffect(() => {
    const onShortcut = (event: globalThis.KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z')
        return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('input, textarea, select, [contenteditable], [role="textbox"]')
      )
        return;
      if (!history.current[event.shiftKey ? 'redo' : 'undo'].length || blocked.current) return;
      event.preventDefault();
      replayRef.current(event.shiftKey ? 'redo' : 'undo');
    };
    window.addEventListener('keydown', onShortcut);
    return () => {
      window.removeEventListener('keydown', onShortcut);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  const addComment = async () => {
    const body = commentDraft.trim();
    if (!body) return;
    try {
      setCommentSaving(true);
      const response = await api.createLessonComment(lessonId, { body });
      setComments(response.comments);
      setCommentDraft('');
      setCommentError(null);
    } catch (err) {
      setCommentError(err instanceof ApiError ? err.message : 'Could not add comment.');
    } finally {
      setCommentSaving(false);
    }
  };
  if (error)
    return (
      <div className="notice warning" role="alert">
        <p>{error}</p>
        <FeedbackErrorAction />
      </div>
    );
  if (!data) return <p className="muted">Loading lesson…</p>;
  const returnTo = params.get('returnTo');
  const yearPlanReturn = returnTo?.startsWith('/year-plan')
    ? returnTo
    : `/year-plan?course=${data.course.id}`;
  const updateLesson = (patch: Partial<Workspace['lesson']>) =>
    queue({
      ...(latest.current ?? data),
      lesson: { ...(latest.current ?? data).lesson, ...patch }
    });
  const updateLessonPlan = (patch: Partial<Workspace['lesson']['lessonPlan']>) =>
    updateLesson({ lessonPlan: { ...(latest.current ?? data).lesson.lessonPlan, ...patch } });
  const updateStep = (id: string, patch: Partial<Step>) => {
    const currentStep = data.lesson.segments.find((step) => step.id === id);
    const durationDelta =
      currentStep && 'durationMinutes' in patch
        ? (patch.durationMinutes ?? 0) - (currentStep.durationMinutes ?? 0)
        : 0;

    updateLesson({
      ...(durationDelta
        ? {
            estimatedDurationMinutes: Math.max(
              1,
              (data.lesson.estimatedDurationMinutes ?? 45) + durationDelta
            )
          }
        : {}),
      segments: data.lesson.segments.map((s) => (s.id === id ? { ...s, ...patch } : s))
    });
  };
  const queueServerMutation = <T,>(mutation: () => Promise<T>) => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      const snapshot = latest.current;
      const version = draftVersion.current;
      if (snapshot) saveChain.current = saveChain.current.then(() => save(snapshot, version));
    }
    const request = saveChain.current.then(async () => {
      const version = draftVersion.current;
      if (blocked.current || savedVersion.current !== version)
        throw new Error('Save your draft first');
      setStatus('saving');
      const result = await mutation();
      const current = await api.getLessonWorkspace(lessonId);
      if (version !== draftVersion.current) {
        blocked.current = true;
        setConflict(true);
        throw new Error('The lesson changed while the draft was being edited.');
      }
      revision.current = current.lesson.editRevision ?? 0;
      latest.current = current;
      setData(current);
      history.current = { undo: [], redo: [] };
      setHistoryCount({ undo: 0, redo: 0 });
      setStatus('saved');
      return result;
    });
    // Keep the queue usable after a failed create/delete while still returning
    // the original rejection to the button action.
    saveChain.current = request.then(
      () => undefined,
      () => undefined
    );
    return request;
  };
  const prepareResource = async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      const snapshot = latest.current;
      const version = draftVersion.current;
      if (snapshot) saveChain.current = saveChain.current.then(() => save(snapshot, version));
    }
    await saveChain.current;
    if (blocked.current || savedVersion.current !== draftVersion.current)
      throw new Error('Save your lesson changes before creating a resource.');
  };
  const updateResource = (resource: LessonResource) => {
    const current = latest.current;
    if (!current) return;
    const resources = [
      ...(current.resources ?? []).filter((item) => item.id !== resource.id),
      resource
    ];
    const next = { ...current, resources };
    latest.current = next;
    setData(next);
  };
  const addStep = async () => {
    try {
      await queueServerMutation(() =>
        api.createSegment(data.lesson.id, {
          title: 'New step',
          description: null,
          durationMinutes: null,
          stepType: null
        })
      );
    } catch {
      setStatus('error');
    }
  };
  const duplicate = async (step: Step) => {
    try {
      await queueServerMutation(() =>
        api.createSegment(data.lesson.id, {
          title: `${step.title} copy`,
          description: step.description,
          durationMinutes: step.durationMinutes,
          stepType: step.stepType ?? null
        })
      );
    } catch {
      setStatus('error');
    }
  };
  const remove = async (id: string) => {
    if (!window.confirm('Delete this step?')) return;
    try {
      await queueServerMutation(() => api.deleteSegment(id));
    } catch {
      setStatus('error');
    }
  };
  const share = async (enabled: boolean) => {
    try {
      const response = await api.updateLessonShare(
        latest.current?.lesson.id ?? data.lesson.id,
        enabled
      );
      if (latest.current) {
        const next = { ...latest.current, share: response };
        latest.current = next;
        setData(next);
      }
    } catch {
      setStatus('error');
    }
  };
  const addResource = async () => {
    const title = resourceTitle.trim();
    const url = resourceUrl.trim();
    if (!url) {
      setResourceError('Add a URL for this resource.');
      return;
    }
    try {
      const parsed = new URL(url);
      if (!/^https?:$/i.test(parsed.protocol)) throw new Error('Unsupported protocol');
    } catch {
      setResourceError('Use a complete resource URL, including https://.');
      return;
    }
    if (isGoogleSlidesUrl(url)) {
      const answer = window.prompt('What slide should Lesson Slides start on?', '1');
      if (answer === null) return;
      const startSlide = answer.trim() ? Number(answer.trim()) : 1;
      if (!Number.isInteger(startSlide) || startSlide < 1) {
        setResourceError('The starting slide must be a whole number of 1 or greater.');
        return;
      }
      try {
        setStatus('saving');
        await queueServerMutation(() =>
          api.updateLesson(data.lesson.id, {
            expectedRevision: revision.current,
            googleSlidesUrl: url,
            googleSlidesStartSlide: startSlide
          })
        );
        const current = latest.current ?? data;
        const next = {
          ...current,
          lesson: {
            ...current.lesson,
            googleSlidesUrl: url,
            googleSlidesStartSlide: startSlide
          }
        };
        latest.current = next;
        setData(next);
        setStatus('saved');
        setResourceTitle('');
        setResourceUrl('');
        setResourceError(null);
      } catch (err) {
        setStatus('error');
        setResourceError(err instanceof ApiError ? err.message : 'Could not save Lesson Slides.');
      }
      return;
    }
    if (!title) {
      setResourceError('Add a name for this resource.');
      return;
    }
    updateLessonPlan({
      links: [...data.lesson.lessonPlan.links, { title, url }]
    });
    setResourceTitle('');
    setResourceUrl('');
    setResourceError(null);
  };
  const removeResource = (index: number) => {
    updateLessonPlan({
      links: data.lesson.lessonPlan.links.filter((_, linkIndex) => linkIndex !== index)
    });
  };
  const removeUnitSlides = async () => {
    try {
      setStatus('saving');
      await queueServerMutation(() =>
        api.updateUnit(data.unit.id, { googleSlidesUrl: null, googleSlidesStartSlide: 1 })
      );
      const current = latest.current ?? data;
      const next = {
        ...current,
        unit: { ...current.unit, googleSlidesUrl: null, googleSlidesStartSlide: 1 }
      };
      latest.current = next;
      setData(next);
      setStatus('saved');
    } catch (err) {
      setStatus('error');
      setResourceError(err instanceof ApiError ? err.message : 'Could not remove Unit Slides.');
    }
  };
  const removeLessonSlides = async () => {
    try {
      setStatus('saving');
      await queueServerMutation(() =>
        api.updateLesson(data.lesson.id, {
          expectedRevision: revision.current,
          googleSlidesUrl: null,
          googleSlidesStartSlide: 1
        })
      );
      const current = latest.current ?? data;
      const next = {
        ...current,
        lesson: { ...current.lesson, googleSlidesUrl: null, googleSlidesStartSlide: 1 }
      };
      latest.current = next;
      setData(next);
      setStatus('saved');
    } catch (err) {
      setStatus('error');
      setResourceError(err instanceof ApiError ? err.message : 'Could not remove Lesson Slides.');
    }
  };
  const generateStepDraft = async () => {
    try {
      setGenerationError(null);
      setHobieError(null);
      setHobieApplied(false);
      setIsGeneratingSteps(true);
      hobieVersion.current = draftVersion.current;
      const draft = await api.generateSegments({
        lessonTitle: data.lesson.title,
        objective: data.lesson.lessonPlan.objective,
        durationMinutes: data.lesson.estimatedDurationMinutes ?? 45
      });
      if (!draft.segments.length) throw new Error('No lesson steps returned.');
      setGeneratedSteps(draft.segments);
    } catch (err) {
      setGenerationError(
        err instanceof ApiError ? err.message : 'Could not generate a lesson draft.'
      );
    } finally {
      setIsGeneratingSteps(false);
    }
  };
  const acceptGeneratedSteps = async () => {
    if (!generatedSteps?.length || hobieApplying || blocked.current) return;
    if (hobieVersion.current !== draftVersion.current) {
      setGenerationError('The lesson changed. Start a new draft to use your latest changes.');
      return;
    }
    setHobieApplying(true);
    try {
      setStatus('saving');
      await queueServerMutation(async () => {
        for (const step of generatedSteps) {
          await api.createSegment(data.lesson.id, {
            title: step.title,
            description: step.description,
            durationMinutes: step.durationMinutes,
            stepType: null
          });
        }
      });
      setGeneratedSteps(null);
      setGenerationOpen(false);
      setHobieApplied(true);
      setHobieOpen(false);
      hobieTrigger.current?.focus();
    } catch (err) {
      setGenerationError(
        err instanceof ApiError
          ? err.message
          : 'Could not finish adding the steps. Review the lesson before starting another draft.'
      );
      setGeneratedSteps(null);
    } finally {
      setHobieApplying(false);
    }
  };
  const hobieMode =
    hobieModeChoice ??
    (data.lesson.segments.length || data.lesson.description || data.lesson.lessonPlan.objective
      ? 'add'
      : 'plan');
  const askHobie = async (answer?: string, instruction = hobieInstruction) => {
    if (hobieDrafting || hobieApplying || hobieAsking.current || instruction.trim().length < 3)
      return;
    hobieAsking.current = true;
    setHobieBusy(true);
    setHobieInstruction(instruction);
    setHobieAdditionNotice(null);
    setHobieAddedStepId(null);
    setHobieError(null);
    setGenerationError(null);
    setHobieApplied(false);
    try {
      await prepareResource();
      const version = draftVersion.current;
      const fresh = await api.getLessonWorkspace(lessonId);
      if (version !== draftVersion.current)
        throw new Error('The lesson changed. Try your request again.');
      if (revision.current !== (fresh.lesson.editRevision ?? 0)) {
        history.current = { undo: [], redo: [] };
        setHistoryCount({ undo: 0, redo: 0 });
      }
      revision.current = fresh.lesson.editRevision ?? 0;
      latest.current = fresh;
      setData(fresh);
      hobieVersion.current = version;
      hobieAdditionRequestId.current = crypto.randomUUID();
      const result = await api.draftLessonWithHobie(
        lessonId,
        instruction.trim(),
        answer,
        hobieMode
      );
      if (hobieMode === 'add' && result.draft)
        throw new Error('Hobie returned a full lesson. Refresh and request the addition again.');
      if (!result.addition && !result.draft && (!result.question || answer))
        throw new Error('No lesson draft returned.');
      if (result.addition) setHobieModeChoice('add');
      setHobieResult(result);
    } catch (error) {
      setHobieError(
        error instanceof Error ? error.message : 'Hobie could not finish the draft. Try again.'
      );
    } finally {
      hobieAsking.current = false;
      setHobieBusy(false);
    }
  };

  const applyHobie = async () => {
    const draft = hobieResult?.draft;
    const addition = hobieResult?.addition;
    const current = latest.current;
    if ((!draft && !addition) || !current || blocked.current || hobieApplying) return;
    if (hobieVersion.current !== draftVersion.current) {
      setHobieError(
        'The lesson changed while Hobie was drafting. Create a fresh draft before applying it.'
      );
      return;
    }
    if (addition) {
      const requestId = hobieAdditionRequestId.current ?? crypto.randomUUID();
      hobieAdditionRequestId.current = requestId;
      setHobieApplying(true);
      setHobieError(null);
      try {
        await queueServerMutation(() =>
          api.addHobieLessonStep(lessonId, {
            requestId,
            expectedRevision: revision.current,
            addition
          })
        );
        setHobieResult(null);
        setHobieApplied(false);
        setHobieAdditionNotice(
          addition.resourceKind === 'quiz'
            ? addition.document?.assessmentType === 'test'
              ? 'Test added.'
              : 'Quiz added.'
            : addition.resourceKind === 'worksheet'
              ? 'Worksheet added.'
              : 'Step added.'
        );
        setHobieAddedStepId(requestId);
        setSelectedStepId(requestId);
        setHobieOpen(false);
        setHobieModeChoice(null);
        requestAnimationFrame(() => {
          const step = document.getElementById(`lesson-step-${requestId}`);
          step?.scrollIntoView({ block: 'center', behavior: 'instant' });
          step
            ?.querySelector<HTMLElement>(
              addition.resourceKind ? '.lesson-step-resource-tools button' : '.step-title'
            )
            ?.focus({ preventScroll: true });
        });
      } catch (error) {
        setHobieError(
          error instanceof Error
            ? error.message
            : 'Could not add this step. Retry to finish adding it.'
        );
      } finally {
        setHobieApplying(false);
      }
      return;
    }
    if (!draft) return;
    // The existing editor stores rich text as HTML. Escape model text before
    // putting it into the same fields as teacher-authored rich text.
    const asRichText = (value: string) =>
      value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\r?\n/g, '<br>');
    setHobieApplying(true);
    setHobieError(null);
    queue(
      {
        ...current,
        lesson: {
          ...current.lesson,
          title: draft.title,
          description: asRichText(draft.description),
          estimatedDurationMinutes: draft.durationMinutes,
          lessonPlan: {
            ...current.lesson.lessonPlan,
            objective: asRichText(draft.objective),
            studentDirections: asRichText(draft.studentDirections),
            teacherNotes: asRichText(draft.teacherNotes),
            materials: asRichText(draft.materials)
          }
        }
      },
      0
    );
    try {
      await queueServerMutation(async () => {
        for (const step of draft.steps)
          await api.createSegment(lessonId, {
            ...step,
            description: asRichText(step.description),
            stepType: null
          });
      });
      setHobieResult(null);
      setHobieApplied(true);
      setHobieOpen(false);
      setHobieModeChoice(null);
      hobieTrigger.current?.focus();
    } catch {
      setHobieResult(null);
      setHobieError(
        'Could not finish adding the steps. Review the lesson before drafting again. Any unsaved fields are kept in your draft.'
      );
    } finally {
      setHobieApplying(false);
    }
  };

  const hobieReview = !!hobieResult?.addition || !!hobieResult?.draft || !!generatedSteps;
  const hobieFocused =
    hobieOpen && (hobieReview || hobieDrafting || hobieApplying || !!hobieResult?.question);
  const restartHobie = () => {
    hobieAdditionRequestId.current = null;
    setHobieResult(null);
    setGeneratedSteps(null);
    setGenerationOpen(false);
    setHobieError(null);
    setGenerationError(null);
  };
  const closeHobie = () => {
    if (hobieApplying) return;
    setHobieOpen(false);
    hobieTrigger.current?.focus();
  };

  return (
    <main className="lesson-workspace lesson-document-page">
      {data.importedFromCourseName ? (
        <p className="muted">Copied from {data.importedFromCourseName}</p>
      ) : null}
      {recovery || conflict ? (
        <section className="notice warning" aria-label="Lesson draft recovery">
          <p>
            {conflict
              ? 'This lesson was updated by another teacher or tab. Your draft is kept locally.'
              : 'You have an unsaved lesson draft.'}
          </p>
          {recovery && !conflict ? (
            <button
              type="button"
              onClick={() => {
                blocked.current = false;
                setRecovery(null);
                queue({ ...data, lesson: { ...data.lesson, ...recovery.lesson } }, 0, false);
              }}
            >
              Restore draft
            </button>
          ) : null}
          {conflict ? (
            <button
              type="button"
              onClick={async () => {
                try {
                  const current = await api.getLessonWorkspace(lessonId);
                  const raw = localStorage.getItem(storageKey.current);
                  if (raw) setRecovery(JSON.parse(raw) as StoredDraft);
                  else if (!recovery && latest.current)
                    setRecovery({
                      revision: revision.current,
                      lesson: editableLesson(latest.current.lesson),
                      updatedAt: Date.now()
                    });
                  latest.current = current;
                  setData(current);
                } catch {
                  setStatus('error');
                }
              }}
            >
              View latest version
            </button>
          ) : null}
          {conflict && recovery ? (
            <details>
              <summary>Review unsaved draft</summary>
              <label>
                Draft content
                <textarea readOnly value={JSON.stringify(recovery.lesson, null, 2)} />
              </label>
            </details>
          ) : null}
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              try {
                const current = await api.getLessonWorkspace(lessonId);
                localStorage.removeItem(storageKey.current);
                clearRecoveredDraft();
                revision.current = current.lesson.editRevision ?? 0;
                latest.current = current;
                setData(current);
                history.current = { undo: [], redo: [] };
                setHistoryCount({ undo: 0, redo: 0 });
                blocked.current = false;
                setRecovery(null);
                setConflict(false);
                savedVersion.current = draftVersion.current;
                setStatus('saved');
              } catch {
                setStatus('error');
              }
            }}
          >
            Discard draft
          </button>
        </section>
      ) : null}
      <header className="lesson-workspace-header">
        <div>
          <Link
            className="lesson-return lesson-header-icon"
            to={yearPlanReturn}
            aria-label="Back to Year Plan"
            title="Back to Year Plan"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="m15 5-7 7 7 7"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>
          <p className="eyebrow">
            {data.course.name} / {data.unit.title}
          </p>
          <input
            className="lesson-title-input"
            disabled={hobieApplying}
            value={data.lesson.title}
            onChange={(e) => updateLesson({ title: e.target.value })}
            onKeyDown={blurOnEscape}
          />
        </div>
        <div className="profile-actions lesson-header-tools">
          <span className={`autosave ${status}`} role="status">
            {status === 'saving'
              ? 'Saving…'
              : status === 'error'
                ? "Couldn't save"
                : status === 'unsaved'
                  ? 'Unsaved changes'
                  : 'Saved'}
          </span>
          {status === 'error' &&
          !conflict &&
          !recovery &&
          savedVersion.current !== draftVersion.current ? (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                const next = latest.current;
                const version = draftVersion.current;
                if (next) saveChain.current = saveChain.current.then(() => save(next, version));
              }}
            >
              Retry
            </button>
          ) : null}
          <button
            type="button"
            className="secondary"
            disabled={!historyCount.undo || conflict || !!recovery || hobieApplying}
            aria-label="Undo lesson edit"
            title="Undo lesson edit"
            onClick={() => replay('undo')}
          >
            <span aria-hidden="true">↶</span>
          </button>
          <button
            type="button"
            className="secondary"
            disabled={!historyCount.redo || conflict || !!recovery || hobieApplying}
            aria-label="Redo lesson edit"
            title="Redo lesson edit"
            onClick={() => replay('redo')}
          >
            <span aria-hidden="true">↷</span>
          </button>
          <button className="secondary" type="button" onClick={() => setShareOpen((open) => !open)}>
            Share
          </button>
          {data.share.enabled && data.share.token ? (
            <a
              className="button-link secondary"
              href={`/shared/lessons/${data.share.token}`}
              target="_blank"
              rel="noreferrer"
            >
              Preview
            </a>
          ) : null}
        </div>
      </header>
      {hobieOpen ? (
        <section
          id="lesson-hobie-panel"
          ref={hobiePanel}
          tabIndex={-1}
          className={`lesson-hobie-panel ${hobieFocused ? 'is-focused' : 'is-composing'}`}
          aria-labelledby="lesson-hobie-heading"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              closeHobie();
            }
          }}
        >
          <header className="lesson-hobie-heading">
            <img src="/teacherdesk-favicon.png" alt="" width="46" height="46" />
            <div>
              <h2 id="lesson-hobie-heading">
                {hobieApplying
                  ? 'Applying…'
                  : hobieDrafting
                    ? 'Drafting…'
                    : hobieReview
                      ? hobieResult?.addition
                        ? 'Add one step'
                        : 'Review draft'
                      : hobieResult?.question
                        ? 'Quick question'
                        : hobieMode === 'add'
                          ? 'Add to lesson'
                          : 'Plan a lesson'}
              </h2>
            </div>
            <button
              className="secondary"
              type="button"
              onClick={closeHobie}
              disabled={hobieApplying}
              aria-label="Minimize Hobie"
            >
              Minimize
            </button>
          </header>
          {!hobieFocused ? (
            <>
              <div className="lesson-hobie-modes" role="group" aria-label="Hobie action">
                <button
                  type="button"
                  className="secondary"
                  aria-pressed={hobieMode === 'add'}
                  onClick={() => {
                    restartHobie();
                    setHobieModeChoice('add');
                  }}
                >
                  Add to lesson
                </button>
                <button
                  type="button"
                  className="secondary"
                  aria-pressed={hobieMode === 'plan'}
                  onClick={() => {
                    restartHobie();
                    setHobieModeChoice('plan');
                  }}
                >
                  Plan lesson
                </button>
              </div>
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  void askHobie();
                }}
              >
                <label htmlFor="lesson-hobie-instructions">
                  {hobieMode === 'add' ? 'Request' : 'Lesson idea'}
                </label>
                <textarea
                  id="lesson-hobie-instructions"
                  className="input"
                  rows={3}
                  maxLength={3000}
                  value={hobieInstruction}
                  placeholder={hobieMode === 'add' ? 'Add a quiz…' : 'A lesson about…'}
                  onChange={(event) => {
                    setHobieInstruction(event.target.value);
                    setHobieResult(null);
                  }}
                />
                <button
                  type="submit"
                  disabled={hobieDrafting || hobieApplying || hobieInstruction.trim().length < 3}
                >
                  Generate
                </button>
              </form>
              {hobieMode === 'add' ? (
                <div className="profile-actions lesson-hobie-quick-add">
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => void askHobie(undefined, 'Add a quiz for this lesson.')}
                  >
                    Draft quiz
                  </button>
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => void askHobie(undefined, 'Add a worksheet for this lesson.')}
                  >
                    Draft worksheet
                  </button>
                </div>
              ) : null}
              {hobieMode === 'plan' ? (
                <>
                  <button
                    className="secondary"
                    type="button"
                    disabled={hobieDrafting || hobieApplying}
                    aria-expanded={generationOpen}
                    onClick={() => setGenerationOpen((open) => !open)}
                  >
                    {generationOpen ? 'Hide steps' : 'Steps only'}
                  </button>
                  {generationOpen ? (
                    <aside className="lesson-generation-draft">
                      <button
                        type="button"
                        disabled={hobieDrafting || hobieApplying}
                        aria-busy={isGeneratingSteps}
                        onClick={() => void generateStepDraft()}
                      >
                        Generate steps
                      </button>
                    </aside>
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}
          {hobieDrafting ? (
            <div className="lesson-hobie-progress">
              <HobieDraftingIllustration />
              <div role="status">
                <strong>Generating…</strong>
              </div>
            </div>
          ) : null}
          {hobieError || generationError ? (
            <p className="notice warning" role="alert">
              {hobieError || generationError}
            </p>
          ) : null}
          {hobieResult?.question && !hobieResult.draft && !hobieDrafting ? (
            <fieldset className="stack">
              <legend>{hobieResult.question.prompt}</legend>
              {hobieResult.question.options.map((option, index) => (
                <button
                  className="secondary"
                  type="button"
                  key={index}
                  onClick={() => void askHobie(option)}
                >
                  {option}
                </button>
              ))}
            </fieldset>
          ) : null}
          {hobieResult?.draft && !hobieDrafting ? (
            <div className="lesson-hobie-proposal">
              <p className="lesson-hobie-provenance">Hobie draft · Not applied</p>
              <h3>
                {hobieResult.draft.title} · {hobieResult.draft.durationMinutes} min
              </h3>
              <p>{hobieResult.draft.description}</p>
              <dl className="lesson-hobie-preview">
                <dt>Objective</dt>
                <dd>{hobieResult.draft.objective}</dd>
                <dt>Student directions</dt>
                <dd>{hobieResult.draft.studentDirections}</dd>
                <dt>Teacher notes</dt>
                <dd>{hobieResult.draft.teacherNotes}</dd>
                <dt>Materials</dt>
                <dd>{hobieResult.draft.materials}</dd>
              </dl>
              <h3>Lesson steps</h3>
              <ol className="lesson-hobie-step-preview">
                {hobieResult.draft.steps.map((step, index) => (
                  <li key={index}>
                    {step.title} · {step.durationMinutes} min<p>{step.description}</p>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          {hobieResult?.addition && !hobieDrafting ? (
            <div className="lesson-hobie-proposal">
              <p className="lesson-hobie-provenance">
                One new{' '}
                {hobieResult.addition.document?.assessmentType === 'test'
                  ? 'test'
                  : (hobieResult.addition.resourceKind ?? 'activity')}{' '}
                step
              </p>
              <h3>
                {hobieResult.addition.title} · {hobieResult.addition.durationMinutes} min
              </h3>
              <p>{hobieResult.addition.description}</p>
              {hobieResult.addition.document ? (
                <>
                  <h3>{hobieResult.addition.document.title}</h3>
                  <p>{hobieResult.addition.document.instructions}</p>
                  <ol className="lesson-hobie-step-preview">
                    {hobieResult.addition.document.questions.map((question, index) => (
                      <li key={index}>
                        {question.prompt}
                        {question.options.length ? (
                          <ul>
                            {question.options.map((option, i) => (
                              <li key={i}>{option}</li>
                            ))}
                          </ul>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                </>
              ) : null}
            </div>
          ) : null}
          {generatedSteps && !hobieDrafting ? (
            <div className="lesson-hobie-proposal">
              <p className="lesson-hobie-provenance">Hobie draft · Not applied</p>
              <ol className="lesson-hobie-step-preview">
                {generatedSteps.map((step, index) => (
                  <li key={index}>
                    <strong>
                      {step.title} · {step.durationMinutes} min
                    </strong>
                    <p>{step.description}</p>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          {hobieResult?.question && !hobieReview && !hobieDrafting ? (
            <button type="button" className="secondary" onClick={restartHobie}>
              Edit idea
            </button>
          ) : null}
          {hobieReview || hobieApplying ? (
            <footer className="lesson-hobie-apply-dock" aria-label="Hobie draft actions">
              <span>
                {hobieResult?.addition
                  ? `Adds one ${hobieResult.addition.resourceKind ?? 'activity'} step.`
                  : generatedSteps
                    ? 'Adds these steps to your lesson.'
                    : 'Updates lesson details and adds steps.'}
              </span>
              <button
                className="secondary"
                type="button"
                disabled={hobieApplying}
                onClick={restartHobie}
              >
                New draft
              </button>
              <button
                type="button"
                disabled={blocked.current || hobieApplying}
                onClick={() => void (generatedSteps ? acceptGeneratedSteps() : applyHobie())}
              >
                {hobieApplying
                  ? 'Applying…'
                  : hobieResult?.addition
                    ? `Add ${hobieResult.addition.resourceKind ?? 'step'}`
                    : generatedSteps
                      ? 'Add steps'
                      : 'Apply draft'}
              </button>
            </footer>
          ) : null}
        </section>
      ) : null}
      {(hobieApplied || hobieAdditionNotice) && !hobieFocused ? (
        <aside className="lesson-hobie-applied" role="status">
          <strong>{hobieAdditionNotice ?? 'Draft applied. Edit below.'}</strong>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setHobieApplied(false);
              setHobieAdditionNotice(null);
              setHobieAddedStepId(null);
            }}
          >
            Dismiss
          </button>
        </aside>
      ) : null}
      <section
        className={`lesson-document${hobieApplied ? ' has-hobie-draft' : ''}`}
        hidden={hobieFocused}
      >
        {shareOpen ? (
          <aside className="lesson-share-popover" aria-label="Share lesson">
            <strong>Share lesson</strong>
            <label>
              <input
                type="radio"
                checked={!data.share.enabled}
                onChange={() => void share(false)}
              />
              Private · only me
            </label>
            <label>
              <input type="radio" checked={data.share.enabled} onChange={() => void share(true)} />
              Anyone with link · read-only
            </label>
            {data.share.enabled && data.share.token ? (
              <button
                className="secondary"
                type="button"
                onClick={() =>
                  void navigator.clipboard?.writeText(
                    `${location.origin}/shared/lessons/${data.share.token}`
                  )
                }
              >
                Copy link
              </button>
            ) : null}
            <button className="button-link" type="button" onClick={() => setShareOpen(false)}>
              Done
            </button>
          </aside>
        ) : null}
        <div className="lesson-meta" aria-label="Lesson details">
          <span>Lesson {data.lesson.orderIndex + 1}</span>
          <label className="lesson-duration">
            <span>Duration</span>
            <input
              type="number"
              min="1"
              value={data.lesson.estimatedDurationMinutes ?? ''}
              onChange={(e) =>
                updateLesson({
                  estimatedDurationMinutes: e.target.value ? Number(e.target.value) : null
                })
              }
              onKeyDown={blurOnEscape}
              placeholder="45"
            />
            min
          </label>
        </div>
        <div className="lesson-writing-grid lesson-plan-card-grid">
          <section className="lesson-field-card lesson-field-card-wide">
            <div className="lesson-field-card-heading">
              <p className="eyebrow">Overview</p>
              <span>A short description of this lesson.</span>
            </div>
            <RichField
              fieldId="overview"
              value={rich(data.lesson.description)}
              onChange={(description) => updateLesson({ description })}
              placeholder="Add an overview of this lesson…"
              activeFieldId={activeRichFieldId}
              setActiveFieldId={setActiveRichFieldId}
            />
          </section>
          <section className="lesson-field-card lesson-core-field">
            <div className="lesson-field-card-heading">
              <p className="eyebrow">Learning objective</p>
              <span>What will students be able to do?</span>
            </div>
            <RichField
              fieldId="objective"
              value={rich(data.lesson.lessonPlan.objective)}
              onChange={(objective) => updateLessonPlan({ objective })}
              placeholder="Students will be able to…"
              activeFieldId={activeRichFieldId}
              setActiveFieldId={setActiveRichFieldId}
            />
          </section>
          <section className="lesson-field-card lesson-core-field">
            <div className="lesson-field-card-heading">
              <p className="eyebrow">Materials</p>
              <span>Handouts, supplies, technology…</span>
            </div>
            <RichField
              fieldId="materials"
              value={rich(data.lesson.lessonPlan.materials)}
              onChange={(materials) => updateLessonPlan({ materials })}
              placeholder="Add materials…"
              activeFieldId={activeRichFieldId}
              setActiveFieldId={setActiveRichFieldId}
            />
            <LessonResourceLibrary
              resources={(data.resources ?? []).filter((resource) => resource.kind !== 'video')}
              onUpdate={updateResource}
            />
          </section>
          <section className="lesson-field-card lesson-core-field">
            <div className="lesson-field-card-heading">
              <p className="eyebrow">Student instructions</p>
              <span>What students should do, see, or submit.</span>
            </div>
            <RichField
              fieldId="student-directions"
              value={rich(data.lesson.lessonPlan.studentDirections)}
              onChange={(studentDirections) => updateLessonPlan({ studentDirections })}
              placeholder="Add student instructions…"
              activeFieldId={activeRichFieldId}
              setActiveFieldId={setActiveRichFieldId}
            />
          </section>
          <section className="lesson-field-card lesson-field-card-wide lesson-resources-card">
            <div className="lesson-field-card-heading">
              <p className="eyebrow">Resources</p>
              <span>Add links, or paste a Google Slides deck just for this lesson.</span>
            </div>
            <LessonResourceLibrary resources={data.resources ?? []} onUpdate={updateResource} />
            <div className="lesson-resource-form">
              <label>
                <span className="visually-hidden">Resource label</span>
                <input
                  className="input"
                  value={resourceTitle}
                  onChange={(event) => setResourceTitle(event.target.value)}
                  placeholder="Link label"
                />
              </label>
              <label>
                <span className="visually-hidden">Resource URL</span>
                <input
                  className="input"
                  type="url"
                  value={resourceUrl}
                  onChange={(event) => setResourceUrl(event.target.value)}
                  placeholder="https://…"
                />
              </label>
              <button className="secondary" type="button" onClick={addResource}>
                {isGoogleSlidesUrl(resourceUrl) ? 'Add Lesson Slides' : 'Add link'}
              </button>
            </div>
            {isGoogleSlidesUrl(resourceUrl) ? (
              <p className="unit-slides-detection">
                Google Slides detected. This deck will be available only in this lesson.
              </p>
            ) : null}
            {resourceError ? <p className="notice warning">{resourceError}</p> : null}
            {data.unit.googleSlidesUrl ||
            data.lesson.googleSlidesUrl ||
            data.lesson.lessonPlan.links.length ? (
              <ul className="lesson-resource-list">
                {data.unit.googleSlidesUrl ? (
                  <li className="is-unit-resource">
                    <a href={data.unit.googleSlidesUrl} target="_blank" rel="noreferrer">
                      <strong>Unit Slides</strong>
                      <small>
                        Shared across {data.unit.title} · starts on slide{' '}
                        {data.unit.googleSlidesStartSlide}
                      </small>
                    </a>
                    <button
                      className="button-link"
                      type="button"
                      onClick={() => void removeUnitSlides()}
                    >
                      Remove from unit
                    </button>
                  </li>
                ) : null}
                {data.lesson.googleSlidesUrl ? (
                  <li className="is-unit-resource">
                    <a href={data.lesson.googleSlidesUrl} target="_blank" rel="noreferrer">
                      <strong>Lesson Slides</strong>
                      <small>Starts on slide {data.lesson.googleSlidesStartSlide}</small>
                    </a>
                    <button
                      className="button-link"
                      type="button"
                      onClick={() => void removeLessonSlides()}
                    >
                      Remove from lesson
                    </button>
                  </li>
                ) : null}
                {data.lesson.lessonPlan.links.map((link, index) => (
                  <li key={`${link.url}-${index}`}>
                    <a href={link.url} target="_blank" rel="noreferrer">
                      <strong>{link.title}</strong>
                      <small>{link.url}</small>
                    </a>
                    <button
                      className="button-link"
                      type="button"
                      onClick={() => removeResource(index)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="lesson-empty-state">No resources yet. Add a link when you have one.</p>
            )}
          </section>
        </div>
        <section className="lesson-steps-section" aria-labelledby="lesson-steps-heading">
          <div className="lesson-steps-heading">
            <div>
              <p className="eyebrow">Lesson steps</p>
              <h2 id="lesson-steps-heading">Build the sequence students will follow.</h2>
            </div>
            <div className="profile-actions">
              <button className="add-step" type="button" onClick={() => void addStep()}>
                + Add step
              </button>
            </div>
          </div>
          <div className="lesson-sequence" aria-label="Lesson sequence">
            {data.lesson.segments.map((step, index) => (
              <article
                id={`lesson-step-${step.id}`}
                className={`lesson-step ${hobieAddedStepId === step.id ? 'is-hobie-added' : ''} ${selectedStepId === step.id ? 'is-selected' : ''} ${dragged === step.id ? 'is-dragging' : ''} ${
                  dragOver === step.id && dragged !== step.id ? 'is-drag-target' : ''
                }`}
                key={step.id}
                onFocusCapture={(event) => {
                  if (
                    (event.target as HTMLElement).closest('.step-main') &&
                    (event.target as HTMLElement).matches(
                      'input, select, textarea, [contenteditable="true"]'
                    )
                  )
                    setEditingStepId(step.id);
                }}
                onBlurCapture={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                    setEditingStepId((current) => (current === step.id ? null : current));
                }}
                onPointerDown={(event) => {
                  if (
                    !(event.target as HTMLElement).closest(
                      'button, input, select, [contenteditable="true"], summary'
                    )
                  ) {
                    setSelectedStepId(step.id);
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragged && dragged !== step.id) setDragOver(step.id);
                }}
                onDragLeave={() => {
                  if (dragOver === step.id) setDragOver(null);
                }}
                onDrop={() => {
                  if (!dragged || dragged === step.id) return;
                  const items = [...data.lesson.segments];
                  const from = items.findIndex((s) => s.id === dragged);
                  const [moving] = items.splice(from, 1);
                  const targetIndex = items.findIndex((s) => s.id === step.id);
                  if (!moving || targetIndex < 0) return;
                  items.splice(targetIndex, 0, moving);
                  updateLesson({ segments: items });
                  setDragged(null);
                  setDragOver(null);
                }}
              >
                <div className="step-sequence-rail">
                  <span className="step-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <button
                    className="drag-handle"
                    draggable
                    type="button"
                    aria-label={`Drag to reorder ${step.title}`}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move';
                      setDragged(step.id);
                    }}
                    onDragEnd={() => {
                      setDragged(null);
                      setDragOver(null);
                    }}
                  >
                    ⠿
                  </button>
                </div>
                <div className="step-main">
                  <div className="step-heading-row">
                    <input
                      className="step-title"
                      value={step.title}
                      aria-label={`Step ${index + 1} title`}
                      onFocus={() => setSelectedStepId(step.id)}
                      onChange={(e) => updateStep(step.id, { title: e.target.value })}
                      onKeyDown={blurOnEscape}
                    />
                    <div className="step-metadata">
                      <select
                        value={step.stepType ?? ''}
                        aria-label={`Step ${index + 1} type`}
                        onFocus={() => setSelectedStepId(step.id)}
                        onChange={(e) => updateStep(step.id, { stepType: e.target.value || null })}
                        onKeyDown={blurOnEscape}
                      >
                        <option value="">Add type</option>
                        {types.map((type) => (
                          <option key={type}>{type}</option>
                        ))}
                      </select>
                      <label className="step-duration">
                        <input
                          className="step-minutes"
                          type="number"
                          min="1"
                          value={step.durationMinutes ?? ''}
                          aria-label={`Step ${index + 1} duration in minutes`}
                          onFocus={() => setSelectedStepId(step.id)}
                          onChange={(e) =>
                            updateStep(step.id, {
                              durationMinutes: e.target.value ? Number(e.target.value) : null
                            })
                          }
                          onKeyDown={blurOnEscape}
                          placeholder="—"
                        />
                        min
                      </label>
                    </div>
                  </div>
                  <RichField
                    fieldId={`step-${step.id}`}
                    value={rich(step.description)}
                    onChange={(description) => updateStep(step.id, { description })}
                    placeholder="Describe this step…"
                    activeFieldId={activeRichFieldId}
                    setActiveFieldId={setActiveRichFieldId}
                  />
                </div>
                <LessonResourceTools
                  lessonId={lessonId}
                  step={step}
                  subject={data.course.subject}
                  lessonDurationMinutes={data.lesson.estimatedDurationMinutes}
                  editing={editingStepId === step.id}
                  resources={data.resources ?? []}
                  prepare={prepareResource}
                  onUpdate={updateResource}
                  disabled={!!recovery || conflict || hobieApplying}
                />
                <details className="step-actions">
                  <summary aria-label={`Actions for ${step.title}`}>•••</summary>
                  <div className="step-actions-menu">
                    <button type="button" onClick={() => void duplicate(step)}>
                      Duplicate
                    </button>
                    <button className="danger" type="button" onClick={() => void remove(step.id)}>
                      Delete
                    </button>
                  </div>
                </details>
              </article>
            ))}
          </div>
          {!data.lesson.segments.length ? (
            <p className="lesson-empty-state">
              No steps yet. Add one or auto-generate a draft to begin.
            </p>
          ) : null}
        </section>
        <section className="lesson-field-card lesson-field-card-wide lesson-teacher-notes-card">
          <div className="lesson-field-card-heading">
            <p className="eyebrow">Teacher notes</p>
            <span>Prompts, differentiation, checks for understanding, and reminders.</span>
          </div>
          <RichField
            fieldId="teacher-notes"
            value={rich(data.lesson.lessonPlan.teacherNotes)}
            onChange={(teacherNotes) => updateLessonPlan({ teacherNotes })}
            placeholder="Add teacher notes…"
            activeFieldId={activeRichFieldId}
            setActiveFieldId={setActiveRichFieldId}
          />
        </section>
        {data.unit.googleSlidesUrl ? (
          <UnitSlidesViewer
            url={data.unit.googleSlidesUrl}
            initialSlide={data.unit.googleSlidesStartSlide}
          />
        ) : null}
        {data.lesson.googleSlidesUrl ? (
          <UnitSlidesViewer
            url={data.lesson.googleSlidesUrl}
            initialSlide={data.lesson.googleSlidesStartSlide}
            deckTitle="Lesson Slides"
          />
        ) : null}
        <section className="lesson-field-card lesson-field-card-wide">
          <div className="lesson-field-card-heading">
            <p className="eyebrow">Collaborator comments</p>
            <span>Discuss this shared lesson without changing classroom notes.</span>
          </div>
          {comments.length ? (
            <div className="stack">
              {comments.map((comment) => (
                <div className="course-edit-meeting-row" key={comment.id}>
                  <div>
                    <strong>
                      {comment.author?.fullName ?? comment.author?.email ?? 'Collaborator'}
                    </strong>
                    <span>{comment.body}</span>
                  </div>
                  <time className="muted" dateTime={comment.createdAt}>
                    {new Intl.DateTimeFormat(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit'
                    }).format(new Date(comment.createdAt))}
                  </time>
                </div>
              ))}
            </div>
          ) : (
            <p className="lesson-empty-state">No collaborator comments yet.</p>
          )}
          <label className="stack">
            <span className="visually-hidden">Add a collaborator comment</span>
            <textarea
              className="input"
              rows={3}
              value={commentDraft}
              onChange={(event) => setCommentDraft(event.target.value)}
              placeholder="Ask a question or leave planning context for collaborators…"
            />
          </label>
          {commentError ? <p className="notice warning">{commentError}</p> : null}
          <div className="profile-actions">
            <button
              type="button"
              disabled={commentSaving || !commentDraft.trim()}
              onClick={() => void addComment()}
            >
              {commentSaving ? 'Adding…' : 'Add comment'}
            </button>
          </div>
        </section>
        <aside className="section-context">
          <strong>Sections using this lesson</strong>
          {data.sections.map((section) => (
            <span key={section.id}>
              {section.name} · {section.status?.replaceAll('_', ' ') ?? 'Planned'}
            </span>
          ))}
        </aside>
      </section>
      <div className="lesson-hobie-launcher">
        <button
          ref={hobieTrigger}
          className="lesson-hobie-launch-button"
          type="button"
          aria-expanded={hobieOpen}
          aria-controls="lesson-hobie-panel"
          onClick={() => setHobieOpen((open) => !open)}
        >
          <img src="/teacherdesk-favicon.png" alt="" width="44" height="44" />
          <strong>
            {hobieDrafting ? 'Drafting…' : hobieReview ? 'View draft' : 'Plan with Hobie'}
          </strong>
        </button>
      </div>
    </main>
  );
}
