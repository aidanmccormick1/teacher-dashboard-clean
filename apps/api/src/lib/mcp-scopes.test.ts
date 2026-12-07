import { describe, expect, it } from 'vitest';

import { requiredMcpScopes } from './mcp-scopes.js';

describe('requiredMcpScopes', () => {
  it('uses read scope for reads, including AI job status', () => {
    expect(requiredMcpScopes('GET', '/v1/ai/jobs/123e4567-e89b-12d3-a456-426614174000')).toEqual([
      'teacheros:read'
    ]);
  });

  it.each([
    ['/v1/schedule/import/correct', 'POST'],
    ['/v1/ai/parse-school-calendar/queue', 'POST'],
    ['/v1/lessons/123e4567-e89b-12d3-a456-426614174000/hobie-draft', 'POST']
  ])('requires AI scope for %s', (path, method) => {
    expect(requiredMcpScopes(method, path)).toEqual(['teacheros:ai']);
  });

  it.each([
    ['/v1/lessons/123e4567-e89b-12d3-a456-426614174000/resources', 'POST'],
    [
      '/v1/lessons/123e4567-e89b-12d3-a456-426614174000/resources/123e4567-e89b-12d3-a456-426614174001/revise',
      'POST'
    ]
  ])('requires both write and AI scopes for %s', (path, method) => {
    expect(requiredMcpScopes(method, path)).toEqual(['teacheros:write', 'teacheros:ai']);
  });

  it('keeps AI job cancellation on write scope and retry on AI scope', () => {
    const jobId = '123e4567-e89b-12d3-a456-426614174000';
    expect(requiredMcpScopes('POST', `/v1/ai/jobs/${jobId}/cancel`)).toEqual(['teacheros:write']);
    expect(requiredMcpScopes('POST', `/v1/ai/jobs/${jobId}/retry`)).toEqual(['teacheros:ai']);
  });

  it('keeps direct resource edits on write scope', () => {
    expect(
      requiredMcpScopes(
        'PATCH',
        '/v1/lessons/123e4567-e89b-12d3-a456-426614174000/resources/123e4567-e89b-12d3-a456-426614174001'
      )
    ).toEqual(['teacheros:write']);
  });

  it('blocks the account reset endpoint from OAuth scopes', () => {
    expect(requiredMcpScopes('POST', '/v1/account/reset')).toBeNull();
  });
});
