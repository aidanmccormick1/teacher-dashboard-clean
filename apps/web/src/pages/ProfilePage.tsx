import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import type { ProfileResponse } from '@teacheros/contracts';

import { ApiError, useApiClient } from '../lib/api.js';
import { useAppAuth } from '../lib/auth.js';

type ProfileForm = {
  fullName: string;
  preferredName: string;
  workEmail: string;
  phone: string;
  role: 'teacher' | 'admin';
  schoolName: string;
  district: string;
  state: string;
  subjects: string;
  grades: string;
};

const PROFILE_STORAGE_KEY = 'teacheros_profile_draft_v1';
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3001').replace(
  /\/+$/,
  ''
);
const emptyProfile: ProfileForm = {
  fullName: '',
  preferredName: '',
  workEmail: '',
  phone: '',
  role: 'teacher',
  schoolName: '',
  district: '',
  state: '',
  subjects: '',
  grades: ''
};

function splitList(value: string) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}
function roleLabel(role: ProfileForm['role']) {
  return role === 'admin' ? 'Administrator' : 'Teacher';
}
function isGeneratedPlaceholderEmail(email: string | null | undefined) {
  return Boolean(email?.endsWith('@placeholder.local'));
}
function loadDraft(email: string | null): ProfileForm {
  try {
    return {
      ...emptyProfile,
      workEmail: isGeneratedPlaceholderEmail(email) ? '' : (email ?? ''),
      ...(JSON.parse(
        window.localStorage.getItem(PROFILE_STORAGE_KEY) ?? '{}'
      ) as Partial<ProfileForm>)
    };
  } catch {
    return { ...emptyProfile, workEmail: isGeneratedPlaceholderEmail(email) ? '' : (email ?? '') };
  }
}
function mergeApiProfile(current: ProfileForm, profile: ProfileResponse): ProfileForm {
  return {
    ...current,
    fullName: profile.user.fullName ?? current.fullName,
    workEmail:
      profile.profile?.workEmail ??
      (isGeneratedPlaceholderEmail(profile.user.email) ? current.workEmail : profile.user.email),
    phone: profile.profile?.phone ?? current.phone,
    role: profile.profile?.role ?? current.role,
    schoolName: profile.school?.name ?? current.schoolName,
    district: profile.school?.district ?? current.district,
    state: profile.school?.state ?? current.state,
    subjects: profile.profile?.subjects.join(', ') ?? current.subjects,
    grades: profile.profile?.grades.join(', ') ?? current.grades
  };
}

type McpConnection = {
  clientId: string;
  clientName: string;
  connectedAt: string;
  lastUsedAt: string | null;
  scopes: string[];
};

function formatConnectionDate(value: string | null) {
  if (!value) return 'Not used yet';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Not used yet'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function buildAssistantSetupInstructions(endpoint: string) {
  return [
    'Help me connect TeacherOS to this AI assistant as a remote MCP server.',
    `TeacherOS MCP URL: ${endpoint}`,
    '',
    'For ChatGPT on the web, open Plugins, select +, choose Add custom MCP server, enter this public HTTPS URL, choose OAuth, then create the plugin and scan its tools. If the URL is localhost, explain that ChatGPT needs a Secure MCP Tunnel.',
    'Let me sign in directly to TeacherOS. Do not ask me to share passwords, MFA codes, authorization codes, or access tokens.',
    'At the TeacherOS approval screen, explain the permissions. Read access is required. Do not approve writing or AI drafting unless I choose them. Writing can delete content and manage collaborators. AI drafting sends prompts and relevant lesson or schedule context to my configured provider; drafts are not saved automatically.',
    'OpenAI’s current guide does not list ChatGPT Plus for custom MCP connections. Pro supports read and fetch; Business and Enterprise/Edu support full MCP. Check my plan and workspace permissions before treating a plan restriction as a server error.',
    'After connection, verify with a read-only request first. Ask before any write action.',
    'Official ChatGPT guide: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt'
  ].join('\n');
}

function AiConnectionsSection() {
  const api = useApiClient();
  const [connections, setConnections] = useState<McpConnection[]>([]);
  const [endpoint, setEndpoint] = useState(`${API_BASE_URL}/mcp`);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [revokingClientId, setRevokingClientId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [setupGuideOpen, setSetupGuideOpen] = useState(false);
  const [setupCopyMessage, setSetupCopyMessage] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void api
      .feedbackRequest<{ endpoint?: string; connections: McpConnection[] }>('/v1/mcp/connections')
      .then((result) => {
        if (!cancelled) {
          setConnections(result.connections);
          if (result.endpoint) setEndpoint(result.endpoint);
        }
      })
      .catch((err) => {
        if (!cancelled)
          setLoadError(err instanceof ApiError ? err.message : 'Could not load AI connections.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  const copyEndpoint = async () => {
    try {
      await navigator.clipboard.writeText(endpoint);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setActionMessage('Copy is unavailable in this browser. Select the endpoint and copy it.');
    }
  };

  const copyAssistantSetupInstructions = async () => {
    try {
      await navigator.clipboard.writeText(buildAssistantSetupInstructions(endpoint));
      setSetupCopyMessage('Instructions copied. Paste them into your AI assistant.');
    } catch {
      setSetupCopyMessage(
        'Copy is unavailable here. Open the preview below to select and copy the text.'
      );
    }
  };

  const revoke = async (connection: McpConnection) => {
    if (!window.confirm(`Disconnect ${connection.clientName} from TeacherOS?`)) return;
    setRevokingClientId(connection.clientId);
    setActionMessage(null);
    try {
      await api.feedbackRequest(`/v1/mcp/connections/${encodeURIComponent(connection.clientId)}`, {
        method: 'DELETE'
      });
      setConnections((current) => current.filter((item) => item.clientId !== connection.clientId));
      setActionMessage(`${connection.clientName} was disconnected.`);
    } catch (err) {
      setActionMessage(
        err instanceof ApiError ? err.message : `Could not disconnect ${connection.clientName}.`
      );
    } finally {
      setRevokingClientId(null);
    }
  };

  return (
    <article className="card stack profile-section mcp-profile-section">
      <div className="section-heading">
        <div>
          <p className="eyebrow">AI access</p>
          <h2>AI connections</h2>
          <p>Connect ChatGPT or another MCP-compatible assistant to your TeacherOS workspace.</p>
        </div>
      </div>

      <div className="mcp-endpoint-card">
        <div>
          <strong>TeacherOS MCP server</strong>
          <p>Use this address in your AI client. Sign in to TeacherOS when it asks to connect.</p>
          <code>{endpoint}</code>
        </div>
        <button className="secondary" type="button" onClick={() => void copyEndpoint()}>
          {copied ? 'Copied' : 'Copy address'}
        </button>
      </div>

      {actionMessage ? (
        <p className="notice" role="status" aria-live="polite">
          {actionMessage}
        </p>
      ) : null}
      {loadError ? (
        <p className="notice warning" role="alert">
          {loadError}
        </p>
      ) : null}
      {loading ? (
        <p className="muted" role="status">
          Loading connected assistants…
        </p>
      ) : null}
      {!loading && !loadError && connections.length === 0 ? (
        <p className="mcp-connections-empty">
          No AI assistants are connected. Your TeacherOS workspace stays private until you approve a
          connection request.
        </p>
      ) : null}
      {connections.length > 0 ? (
        <ul className="mcp-connections-list" aria-label="Connected AI assistants">
          {connections.map((connection) => {
            const canWrite = connection.scopes.includes('teacheros:write');
            const canUseAi = connection.scopes.includes('teacheros:ai');
            const persistent = connection.scopes.includes('offline_access');
            return (
              <li key={connection.clientId} className="mcp-connection-row">
                <div className="mcp-connection-copy">
                  <strong>{connection.clientName}</strong>
                  <span>{canWrite ? 'Can add and manage content' : 'Read access only'}</span>
                  {canUseAi ? (
                    <small>Can send prompts to TeacherOS AI for draft generation</small>
                  ) : null}
                  <small>Last used: {formatConnectionDate(connection.lastUsedAt)}</small>
                  <small>
                    Connected:{' '}
                    {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(
                      new Date(connection.connectedAt)
                    )}
                    {persistent ? ' · Can refresh access' : ' · Access expires after one hour'}
                  </small>
                </div>
                <button
                  className="secondary mcp-disconnect-button"
                  type="button"
                  disabled={revokingClientId === connection.clientId}
                  onClick={() => void revoke(connection)}
                >
                  {revokingClientId === connection.clientId ? 'Disconnecting…' : 'Disconnect'}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      <footer className="mcp-setup-footer">
        <div>
          <strong>Need help connecting?</strong>
          <p>Follow the steps for ChatGPT or another AI assistant.</p>
        </div>
        <button
          className="secondary mcp-guide-toggle"
          type="button"
          aria-expanded={setupGuideOpen}
          aria-controls="mcp-setup-guide"
          onClick={() => setSetupGuideOpen((open) => !open)}
        >
          {setupGuideOpen ? 'Hide setup steps' : 'Show setup steps'}
        </button>
      </footer>

      <section
        className="mcp-setup-guide"
        id="mcp-setup-guide"
        aria-labelledby="mcp-guide-title"
        hidden={!setupGuideOpen}
      >
        <div className="mcp-setup-guide-header">
          <div>
            <p className="eyebrow">Connection guide</p>
            <h3 id="mcp-guide-title">Connect TeacherOS to ChatGPT</h3>
          </div>
          <button
            className="secondary mcp-guide-copy"
            type="button"
            onClick={() => void copyAssistantSetupInstructions()}
          >
            Copy instructions for an AI assistant
          </button>
        </div>
        {setupCopyMessage ? (
          <p className="mcp-setup-copy-status" role="status" aria-live="polite">
            {setupCopyMessage}
          </p>
        ) : null}
        <details className="mcp-prompt-preview">
          <summary>Preview the copied instructions</summary>
          <pre>{buildAssistantSetupInstructions(endpoint)}</pre>
        </details>
        <ol>
          <li>Copy the TeacherOS MCP address above.</li>
          <li>
            In ChatGPT on the web, open <strong>Plugins</strong>, select <strong>+</strong>, then
            choose <strong>Add custom MCP server</strong>. Enter the public HTTPS address and choose
            OAuth for authentication. ChatGPT cannot connect directly to localhost; use a supported
            Secure MCP Tunnel for a local server.
          </li>
          <li>
            Create the connection and follow the sign-in prompt to approve it in TeacherOS. Read
            access is required. Writing can add, edit, archive, restore, or delete content and
            manage collaborators. AI drafting sends prompts and relevant lesson or schedule context
            to your configured provider. Choose writing and AI drafting separately. AI drafts are
            returned for review and are not saved automatically.
          </li>
          <li>
            Add the new app to a ChatGPT conversation and try a read request first. ChatGPT may ask
            you to confirm write actions.
          </li>
        </ol>
        <p className="mcp-setup-note">
          Using another AI client? Add this address as a remote MCP server, choose OAuth, and follow
          its sign-in prompt to approve access in TeacherOS.
        </p>
        <p className="mcp-setup-note">
          OpenAI&apos;s current guide does not list Plus for custom MCP connections. Pro supports
          read and fetch; Business and Enterprise/Edu support full MCP. Workspace permissions can
          also restrict who may add custom servers.
        </p>
        <a
          className="mcp-guide-link"
          href="https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt"
          target="_blank"
          rel="noreferrer"
        >
          Read ChatGPT’s official connection guide <span aria-hidden="true">↗</span>
        </a>
      </section>
    </article>
  );
}

export function ProfilePage() {
  const auth = useAppAuth();
  const api = useApiClient();
  const navigate = useNavigate();
  const [form, setForm] = useState<ProfileForm>(() => loadDraft(auth.email));
  const [, setSaving] = useState(false);
  const [, setSaved] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [localAdminTestLoading, setLocalAdminTestLoading] = useState(false);
  const [localAdminTestMessage, setLocalAdminTestMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(form));
  }, [form]);
  useEffect(() => {
    let cancelled = false;
    void api
      .getProfile()
      .then((profile) => {
        if (!cancelled) setForm((current) => mergeApiProfile(current, profile));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [api]);

  const update = <TKey extends keyof ProfileForm>(key: TKey, value: ProfileForm[TKey]) => {
    setSaved(false);
    setForm((current) => ({ ...current, [key]: value }));
  };
  const subjects = useMemo(() => splitList(form.subjects), [form.subjects]);
  const grades = useMemo(() => splitList(form.grades), [form.grades]);
  const schoolLine = [form.district, form.state].filter(Boolean).join(' · ');
  const canSave = Boolean(
    form.fullName.trim() &&
    form.schoolName.trim() &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.workEmail.trim())
  );
  const save = useCallback(async () => {
    if (!canSave) return;
    try {
      setSaving(true);
      setError(null);
      await api.updateProfile({
        fullName: form.fullName.trim(),
        phone: form.phone.trim() || null,
        workEmail: form.workEmail.trim(),
        role: form.role,
        schoolName: form.schoolName.trim(),
        district: form.district.trim() || null,
        state: form.state.trim() || null,
        subjects,
        grades
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  }, [api, canSave, form, grades, subjects]);

  useEffect(() => {
    if (!canSave) return;

    const timer = window.setTimeout(() => {
      void save();
    }, 700);
    return () => window.clearTimeout(timer);
  }, [canSave, save]);

  const resetAccount = async () => {
    const confirmation = window.prompt(
      'This permanently erases your classes, plans, calendar, notes, and settings. Your sign-in account will remain. Type RESET to continue.'
    );
    if (confirmation !== 'RESET') return;

    try {
      setResetting(true);
      setError(null);
      await api.resetAccount();
      // Retain the active sign-in session, but remove all account-specific
      // browser drafts and UI state before beginning onboarding again.
      for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
        const key = window.localStorage.key(index);
        if (key?.startsWith('teacheros_') && key !== 'teacheros_dev_session') {
          window.localStorage.removeItem(key);
        }
      }
      navigate('/onboarding', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reset your account.');
      setResetting(false);
    }
  };

  const changeLocalAdminTestRole = async (role: 'admin' | 'teacher') => {
    const confirmation =
      role === 'admin'
        ? 'Enable temporary administrator test mode? Administrator mode is for school-wide operations and does not teach classes by default. Your existing classes and course ownership will stay in place. Continue?'
        : 'Return this local test account to teacher mode? This only changes the local test role. Continue?';
    if (!window.confirm(confirmation)) return;

    try {
      setLocalAdminTestLoading(true);
      setLocalAdminTestMessage(null);
      setError(null);
      const result = await api.setLocalAdminTestRole(role);
      setForm((current) => ({ ...current, role: result.role }));
      setLocalAdminTestMessage(result.message);
      if (role === 'admin') navigate('/admin', { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not change the local administrator test role.'
      );
    } finally {
      setLocalAdminTestLoading(false);
    }
  };

  return (
    <div className="profile-page stack">
      <section className="paper-hero profile-hero">
        <div>
          <p className="eyebrow">Your profile</p>
          <h1>Your school & teaching profile</h1>
        </div>
        <button
          className="secondary profile-signout"
          type="button"
          disabled={signingOut}
          onClick={() => {
            setSigningOut(true);
            setError(null);
            void auth.signOut().catch(() => {
              setError('Could not sign out. Please try again.');
              setSigningOut(false);
            });
          }}
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </section>
      {error ? <p className="notice warning">{error}</p> : null}
      <section className="profile-grid">
        <article className="card profile-overview-card">
          <div>
            <p className="eyebrow">At a glance</p>
            <h2>{form.schoolName || 'Your school'}</h2>
            <p>{schoolLine || 'Add your district and state'}</p>
          </div>
          <div className="profile-overview-details">
            <strong>{form.preferredName || form.fullName || 'Your name'}</strong>
            <span>{roleLabel(form.role)}</span>
            {subjects.length ? <span>{subjects.join(' · ')}</span> : <span>Add your subjects</span>}
          </div>
        </article>
        <article className="card stack profile-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">You</p>
              <h2>Teacher details</h2>
              <p>How your school and teaching role appear in the platform.</p>
            </div>
          </div>
          <div className="profile-form-grid">
            <label>
              Full name
              <input
                className="input"
                value={form.fullName}
                onChange={(event) => update('fullName', event.target.value)}
                placeholder="Aidan McCormick"
              />
            </label>
            <label>
              Preferred name
              <input
                className="input"
                value={form.preferredName}
                onChange={(event) => update('preferredName', event.target.value)}
                placeholder=""
              />
            </label>
            <label>
              Work email <span className="field-required">Required</span>
              <input
                className="input"
                type="email"
                value={form.workEmail}
                onChange={(event) => update('workEmail', event.target.value)}
                placeholder="teacher@school.edu"
                required
              />
              <span className="field-help">
                Used for collaborator invitations and shared curriculum.
              </span>
            </label>
            <label>
              Phone <span className="field-optional">Optional</span>
              <input
                className="input"
                value={form.phone}
                onChange={(event) => update('phone', event.target.value)}
              />
            </label>
            <label>
              Role
              <select
                className="input"
                value={form.role}
                disabled={form.role !== 'admin'}
                onChange={(event) => update('role', event.target.value as ProfileForm['role'])}
              >
                <option value="teacher">Teacher</option>
                {form.role === 'admin' ? <option value="admin">Administrator</option> : null}
              </select>
              {form.role === 'teacher' ? (
                <span className="field-help">
                  Administrator access is granted through school claim review.{' '}
                  <Link to="/admin/request-access">Request access</Link>
                </span>
              ) : null}
            </label>
          </div>
          {import.meta.env.DEV ? (
            <div className="local-admin-test-control stack">
              <div>
                <p className="eyebrow">Local test only</p>
                <h3>Administrator workspace</h3>
                <p>
                  Inspect the school-wide workspace without changing the production claim-review
                  rules. Your existing classes and course ownership remain available in the Teaching
                  workspace.
                </p>
              </div>
              {localAdminTestMessage ? (
                <p className="notice success" role="status">
                  {localAdminTestMessage}
                </p>
              ) : null}
              <button
                className="secondary"
                type="button"
                disabled={localAdminTestLoading}
                onClick={() =>
                  void changeLocalAdminTestRole(form.role === 'admin' ? 'teacher' : 'admin')
                }
              >
                {localAdminTestLoading
                  ? 'Updating local role…'
                  : form.role === 'admin'
                    ? 'Return to teacher test mode'
                    : 'Enable administrator test mode'}
              </button>
            </div>
          ) : null}
        </article>
        <AiConnectionsSection />
        <article className="card stack profile-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">School</p>
              <h2>Your teaching location</h2>
              <p>This is the shared school context used for your calendar and planning.</p>
            </div>
            <Link to="/school">School calendar</Link>
          </div>
          <div className="profile-form-grid">
            <label>
              School name
              <input
                className="input"
                value={form.schoolName}
                onChange={(event) => update('schoolName', event.target.value)}
                placeholder="School name"
              />
            </label>
            <label>
              District <span className="field-optional">Optional</span>
              <input
                className="input"
                value={form.district}
                onChange={(event) => update('district', event.target.value)}
              />
            </label>
            <label>
              State
              <input
                className="input"
                value={form.state}
                onChange={(event) => update('state', event.target.value)}
                placeholder="CA"
              />
            </label>
          </div>
        </article>
        <article className="card stack profile-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Teaching</p>
              <h2>What you teach</h2>
              <p>Use commas to add more than one subject or grade.</p>
            </div>
            <Link to="/courses">Courses</Link>
          </div>
          <div className="profile-form-grid">
            <label>
              Subjects
              <input
                className="input"
                value={form.subjects}
                onChange={(event) => update('subjects', event.target.value)}
                placeholder="Math, Algebra, Advisory"
              />
            </label>
            <label>
              Grade levels
              <input
                className="input"
                value={form.grades}
                onChange={(event) => update('grades', event.target.value)}
                placeholder="8, 9, 10"
              />
            </label>
          </div>
          {subjects.length || grades.length ? (
            <div className="tag-list">
              {[...subjects, ...grades.map((grade) => `Grade ${grade}`)].map((tag) => (
                <span key={tag}>{tag}</span>
              ))}
            </div>
          ) : null}
        </article>
        <article className="card stack profile-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Danger zone</p>
              <h2>Start over</h2>
              <p>
                Permanently erase your classes, curriculum, schedule, school calendar, notes,
                generated planning history, and settings. Your sign-in account stays active.
              </p>
            </div>
            <button type="button" disabled={resetting} onClick={() => void resetAccount()}>
              {resetting ? 'Resetting…' : 'Reset all data'}
            </button>
          </div>
        </article>
      </section>
    </div>
  );
}
