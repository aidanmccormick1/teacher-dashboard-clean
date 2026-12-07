import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { ApiError, useApiClient } from '../lib/api.js';
import { useAppAuth } from '../lib/auth.js';
import { OAuthClientTrustNotice } from '../components/OAuthClientTrustNotice.js';

type AuthorizationInfo = {
  clientName: string;
  redirectUri: string;
  scopes: string[];
  refreshSupported: boolean;
};

const READ_SCOPE = 'teacheros:read';
const WRITE_SCOPE = 'teacheros:write';
const AI_SCOPE = 'teacheros:ai';
const OFFLINE_SCOPE = 'offline_access';

export function OAuthAuthorizePage() {
  const api = useApiClient();
  const auth = useAppAuth();
  const [searchParams] = useSearchParams();
  const queryString = useMemo(() => searchParams.toString(), [searchParams]);
  const request = useMemo(() => new URLSearchParams(queryString), [queryString]);
  const [info, setInfo] = useState<AuthorizationInfo | null>(null);
  const [fullAccess, setFullAccess] = useState(false);
  const [allowAiDrafting, setAllowAiDrafting] = useState(false);
  const [persistentAccess, setPersistentAccess] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api
      .feedbackRequest<AuthorizationInfo>(`/oauth/authorize-info?${queryString}`)
      .then((result) => {
        if (cancelled) return;
        if (!result.scopes.includes(READ_SCOPE)) {
          setError('This request is missing the required TeacherOS read permission.');
          return;
        }
        setInfo(result);
        setPersistentAccess(false);
      })
      .catch((err) => {
        if (!cancelled)
          setError(
            err instanceof ApiError
              ? err.message
              : 'This connection request could not be checked. Close this window and try again.'
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, queryString]);

  const requestedScopes = useMemo(() => new Set(info?.scopes ?? []), [info?.scopes]);

  const cancel = () => {
    if (!info) return;
    const destination = new URL(info.redirectUri);
    destination.searchParams.set('error', 'access_denied');
    destination.searchParams.set('error_description', 'The TeacherOS connection was declined.');
    const state = request.get('state');
    if (state) destination.searchParams.set('state', state);
    window.location.assign(destination.href);
  };

  const authorize = async () => {
    if (!info || saving) return;
    setSaving(true);
    setError(null);
    const approvedScopes = [READ_SCOPE];
    if (fullAccess && requestedScopes.has(WRITE_SCOPE)) approvedScopes.push(WRITE_SCOPE);
    if (allowAiDrafting && requestedScopes.has(AI_SCOPE)) approvedScopes.push(AI_SCOPE);
    if (persistentAccess && requestedScopes.has(OFFLINE_SCOPE)) approvedScopes.push(OFFLINE_SCOPE);

    try {
      const result = await api.feedbackRequest<{ redirect_url: string }>(
        '/v1/mcp/oauth/authorize',
        {
          method: 'POST',
          body: JSON.stringify({
            client_id: request.get('client_id'),
            redirect_uri: request.get('redirect_uri'),
            response_type: request.get('response_type'),
            code_challenge: request.get('code_challenge'),
            code_challenge_method: request.get('code_challenge_method'),
            resource: request.get('resource'),
            scope: request.get('scope') ?? '',
            state: request.get('state'),
            approved_scopes: approvedScopes
          })
        }
      );
      window.location.assign(result.redirect_url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not connect this AI client.');
      setSaving(false);
    }
  };

  return (
    <main className="mcp-consent-page">
      <section className="card mcp-consent-card" aria-labelledby="mcp-consent-title">
        <header className="mcp-consent-header">
          <p className="eyebrow">TeacherOS connection</p>
          <h1 id="mcp-consent-title">Connect an AI assistant</h1>
          <p className="muted">
            Choose what {info?.clientName ?? 'this AI assistant'} can do in your TeacherOS
            workspace.
          </p>
          {info ? (
            <OAuthClientTrustNotice clientName={info.clientName} redirectUri={info.redirectUri} />
          ) : null}
        </header>

        {loading ? (
          <p className="mcp-consent-status" role="status" aria-live="polite">
            Checking the connection request…
          </p>
        ) : null}

        {error ? (
          <div className="notice warning" role="alert">
            {error}
          </div>
        ) : null}

        {!loading && info ? (
          <>
            <div className="mcp-consent-account">
              <span className="mcp-consent-account-mark" aria-hidden="true">
                T
              </span>
              <div>
                <strong>{auth.email ?? 'Signed in to TeacherOS'}</strong>
                <span>TeacherOS workspace</span>
              </div>
            </div>

            <div className="mcp-permission-list">
              <div className="mcp-permission-row">
                <span className="mcp-permission-indicator" aria-hidden="true">
                  ✓
                </span>
                <div>
                  <strong>Read your workspace</strong>
                  <p>Profile, schedule, courses, lessons, calendar, notes, and notifications.</p>
                </div>
                <span className="mcp-permission-required">Required</span>
              </div>

              {requestedScopes.has(WRITE_SCOPE) ? (
                <label className="mcp-permission-row mcp-permission-choice">
                  <input
                    type="checkbox"
                    checked={fullAccess}
                    onChange={(event) => setFullAccess(event.target.checked)}
                  />
                  <span>
                    <strong>Add and manage content</strong>
                    <p>
                      Create and edit courses, units, lessons, class notes, and schedules. This also
                      allows deleting content and sending collaborator invitations.
                    </p>
                  </span>
                </label>
              ) : null}

              {requestedScopes.has(AI_SCOPE) ? (
                <label className="mcp-permission-row mcp-permission-choice">
                  <input
                    type="checkbox"
                    checked={allowAiDrafting}
                    onChange={(event) => setAllowAiDrafting(event.target.checked)}
                  />
                  <span>
                    <strong>Use TeacherOS AI drafting</strong>
                    <p>
                      Send prompts and relevant schedule or lesson context to TeacherOS’s configured
                      AI provider. Generated drafts are returned for review and are not saved.
                    </p>
                  </span>
                </label>
              ) : null}

              {requestedScopes.has(OFFLINE_SCOPE) && info.refreshSupported ? (
                <label className="mcp-permission-row mcp-permission-choice">
                  <input
                    type="checkbox"
                    checked={persistentAccess}
                    onChange={(event) => setPersistentAccess(event.target.checked)}
                  />
                  <span>
                    <strong>Keep this connection active</strong>
                    <p>Allow the assistant to refresh its TeacherOS access while you are away.</p>
                  </span>
                </label>
              ) : null}
            </div>

            <p className="mcp-consent-note">
              TeacherOS still checks your workspace permissions for every action. You can disconnect
              this assistant at any time from your profile.
            </p>

            <div className="mcp-consent-actions">
              <button className="secondary" type="button" disabled={saving} onClick={cancel}>
                Cancel
              </button>
              <button type="button" disabled={saving} onClick={() => void authorize()}>
                {saving ? 'Connecting…' : 'Connect to TeacherOS'}
              </button>
            </div>
          </>
        ) : null}

        {!loading && !info ? (
          <div className="mcp-consent-footer">
            <Link to="/profile">Return to TeacherOS</Link>
          </div>
        ) : null}
      </section>
    </main>
  );
}
