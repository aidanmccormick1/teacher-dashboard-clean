import { createHash } from 'node:crypto';

import fp from 'fastify-plugin';
import { eq } from 'drizzle-orm';
import { createClerkClient, verifyToken } from '@clerk/backend';

import { db, testAccounts } from '@teacheros/db';

import { requiredMcpScopes } from '../lib/mcp-scopes.js';
import {
  getMcpAuthChallenge,
  getMcpTokenPrincipal,
  touchMcpAccessToken
} from '../routes/mcp-oauth.js';

const pilotToken = 'teacher-dashboard-pilot-2026';
const clerkEmailCache = new Map<string, { email: string; expiresAt: number }>();

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

async function resolveClerkEmail(
  claims: Record<string, unknown>,
  clerkUserId: string,
  clerkSecretKey: string | undefined
): Promise<string | null> {
  const claimEmail = [claims.email, claims.email_address].find(
    (value): value is string => typeof value === 'string' && value.includes('@')
  );
  if (claimEmail) return claimEmail;
  if (!clerkSecretKey) return null;

  const cached = clerkEmailCache.get(clerkUserId);
  if (cached && cached.expiresAt > Date.now()) return cached.email;

  try {
    const clerk = createClerkClient({ secretKey: clerkSecretKey });
    const user = await clerk.users.getUser(clerkUserId);
    const primary = user.emailAddresses.find(
      (address) => address.id === user.primaryEmailAddressId
    );
    const email = primary?.emailAddress ?? user.emailAddresses[0]?.emailAddress ?? null;
    if (email) clerkEmailCache.set(clerkUserId, { email, expiresAt: Date.now() + 5 * 60_000 });
    return email;
  } catch {
    // A valid session remains valid even if Clerk's user lookup is temporarily
    // unavailable. Onboarding will still require the teacher's work email.
    return null;
  }
}

export const authPlugin = fp(async (app) => {
  app.decorateRequest('principal', null);
  app.decorateRequest('mcpTokenScopes', null);
  app.decorateRequest('authenticatedWithMcpToken', false);

  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '/';
    const devAuthEnabled = app.config.NODE_ENV === 'test' || app.config.DEV_AUTH_ENABLED;
    if (
      request.method === 'OPTIONS' ||
      path.startsWith('/health') ||
      path.startsWith('/docs') ||
      path === '/mcp' ||
      path.startsWith('/mcp/') ||
      path.startsWith('/oauth/') ||
      path.startsWith('/.well-known/') ||
      (devAuthEnabled && path.startsWith('/v1/test-auth')) ||
      (request.method === 'GET' &&
        (/^\/v1\/public\/(?:lessons|curriculum)\/[0-9a-f-]{36}$/i.test(path) ||
          /^\/v1\/public\/(?:lessons|curriculum)\/[0-9a-f-]{36}\/resources\/[0-9a-f-]{36}\/pdf$/i.test(
            path
          )))
    )
      return;

    const authHeader = request.headers.authorization;
    const devUser = request.headers['x-dev-user-id'];
    const devEmail = request.headers['x-dev-user-email'];

    if (!authHeader) {
      if (devAuthEnabled && typeof devUser === 'string' && devUser.length > 0) {
        request.principal = {
          clerkUserId: devUser,
          email: typeof devEmail === 'string' ? devEmail : null
        };
        return;
      }

      reply.code(401).send({ error: 'Missing Authorization header', requestId: request.id });
      return;
    }

    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      reply.code(401).send({ error: 'Invalid Authorization header', requestId: request.id });
      return;
    }

    if (token.startsWith('teacheros_at_')) {
      if (path.startsWith('/v1/mcp')) {
        reply.code(403).send({ error: 'OAuth access tokens cannot manage MCP connections.' });
        return;
      }

      const record = await getMcpTokenPrincipal(token, app.config);
      if (!record) {
        reply
          .header('WWW-Authenticate', getMcpAuthChallenge(app.config))
          .code(401)
          .send({ error: 'Invalid or expired MCP access token', requestId: request.id });
        return;
      }

      const requiredScopes = requiredMcpScopes(request.method, path);
      if (!requiredScopes) {
        reply.code(403).send({ error: 'This action is not available through an MCP connection.' });
        return;
      }
      const missingScopes = requiredScopes.filter((scope) => !record.scopes.includes(scope));
      if (missingScopes.length > 0) {
        const scopeList = missingScopes.join(' ');
        const scopeDescription = missingScopes.join(' and ');
        const permissionWord = missingScopes.length === 1 ? 'permission' : 'permissions';
        reply
          .header(
            'WWW-Authenticate',
            getMcpAuthChallenge(app.config, scopeList, 'insufficient_scope')
          )
          .code(403)
          .send({ error: `This connection requires the ${scopeDescription} ${permissionWord}.` });
        return;
      }

      request.principal = { clerkUserId: record.clerkUserId, email: record.email };
      request.mcpTokenScopes = record.scopes;
      request.authenticatedWithMcpToken = true;
      await touchMcpAccessToken(record.id);
      return;
    }

    if (devAuthEnabled && token === pilotToken) {
      request.principal = {
        clerkUserId: 'pilot-teacher-demo',
        email: 'teacher.test@example.com'
      };
      return;
    }

    if (devAuthEnabled && token.startsWith('test_')) {
      const [account] = await db
        .select({ username: testAccounts.username, email: testAccounts.email })
        .from(testAccounts)
        .where(eq(testAccounts.sessionTokenHash, hashToken(token)))
        .limit(1);

      if (account) {
        request.principal = {
          clerkUserId: `test-account:${account.username}`,
          email: account.email
        };
        return;
      }
    }

    const clerkJwtKey = app.config.CLERK_JWT_KEY;

    if (!app.config.CLERK_SECRET_KEY && !clerkJwtKey) {
      reply
        .code(500)
        .send({ error: 'Clerk token verification is not configured', requestId: request.id });
      return;
    }

    try {
      const tokenClaims = await verifyToken(token, {
        secretKey: app.config.CLERK_SECRET_KEY,
        jwtKey: clerkJwtKey,
        authorizedParties: app.config.CLERK_AUTHORIZED_PARTIES.split(',').map((value) =>
          value.trim()
        )
      });

      const clerkUserId = tokenClaims.sub;
      request.principal = {
        clerkUserId,
        email: await resolveClerkEmail(tokenClaims, clerkUserId, app.config.CLERK_SECRET_KEY)
      };
    } catch {
      reply.code(401).send({ error: 'Invalid authentication token', requestId: request.id });
    }
  });
});
