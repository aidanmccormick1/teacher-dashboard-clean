export type McpScope = 'teacheros:read' | 'teacheros:write' | 'teacheros:ai';

const uuidPath = '[0-9a-f-]{36}';

function isMcpAiOperation(path: string): boolean {
  if (new RegExp(`^/v1/ai/jobs/${uuidPath}/cancel$`, 'i').test(path)) return false;
  if (path.startsWith('/v1/ai/')) return true;

  return (
    path === '/v1/schedule/import' ||
    path === '/v1/schedule/import/correct' ||
    path === '/v1/school-calendar/import' ||
    new RegExp(`^/v1/lessons/${uuidPath}/hobie-draft$`, 'i').test(path) ||
    new RegExp(`^/v1/lessons/${uuidPath}/resources$`, 'i').test(path) ||
    new RegExp(`^/v1/lessons/${uuidPath}/resources/${uuidPath}/revise$`, 'i').test(path)
  );
}

export function requiredMcpScopes(method: string, path: string): McpScope[] | null {
  if (path === '/v1/account/reset') return null;
  if (method === 'GET' || method === 'HEAD') return ['teacheros:read'];

  const lessonResourcePath = new RegExp(
    `^/v1/lessons/${uuidPath}/resources(?:/${uuidPath}/revise)?$`,
    'i'
  );
  if (method === 'POST' && lessonResourcePath.test(path)) {
    return ['teacheros:write', 'teacheros:ai'];
  }
  if (isMcpAiOperation(path)) return ['teacheros:ai'];
  return ['teacheros:write'];
}
