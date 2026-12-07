import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

import { db, mcpOAuthClients, mcpOAuthCodes, mcpOAuthTokens, users } from '@teacheros/db';
import type { AppConfig } from '../config.js';
import { RegistrationSchema } from '../lib/mcp-oauth-registration.js';
import {
  getAppPublicUrl,
  getMcpIssuerUrl,
  getMcpPublicUrl,
  getProtectedResourceMetadataUrl
} from '../lib/mcp-urls.js';
import { ensureUserFromPrincipal } from '../services/user-service.js';

const accessScope = 'teacheros:read';
const writeScope = 'teacheros:write';
const aiScope = 'teacheros:ai';
const offlineScope = 'offline_access';
const supportedScopes = [accessScope, writeScope, aiScope, offlineScope] as const;
const accessTokenLifetimeSeconds = 60 * 60;
const refreshTokenLifetimeSeconds = 60 * 60 * 24 * 30;
const authorizationCodeLifetimeMs = 5 * 60_000;

const AuthorizationRequestSchema = z.object({
  client_id: z.string().min(1).max(512),
  redirect_uri: z.string().min(1).max(2048),
  response_type: z.literal('code'),
  code_challenge: z.string().min(43).max(128),
  code_challenge_method: z.literal('S256'),
  resource: z.string().url(),
  scope: z.string().max(512).optional().default(''),
  state: z.string().min(1).max(1024)
});
const AuthorizationSchema = AuthorizationRequestSchema.extend({
  approved_scopes: z.array(z.enum(supportedScopes)).min(1).max(4)
});

const TokenRequestSchema = z.discriminatedUnion('grant_type', [
  z.object({
    grant_type: z.literal('authorization_code'),
    client_id: z.string().min(1).max(512),
    code: z.string().min(1).max(512),
    redirect_uri: z.string().min(1).max(2048),
    code_verifier: z.string().min(43).max(128),
    resource: z.string().url()
  }),
  z.object({
    grant_type: z.literal('refresh_token'),
    client_id: z.string().min(1).max(512),
    refresh_token: z.string().min(1).max(512),
    resource: z.string().url(),
    scope: z.string().max(512).optional()
  })
]);

const RevokeSchema = z.object({
  token: z.string().min(1).max(512),
  token_type_hint: z.enum(['access_token', 'refresh_token']).optional(),
  client_id: z.string().min(1).max(512)
});

type OAuthTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function mint(prefix: 'teacheros_at_' | 'teacheros_rt_' | 'teacheros_ac_'): string {
  return `${prefix}${randomBytes(32).toString('base64url')}`;
}

function parseScopes(scope: string): string[] | null {
  const values = [...new Set(scope.split(/\s+/).filter(Boolean))];
  return values.every((value) =>
    supportedScopes.includes(value as (typeof supportedScopes)[number])
  )
    ? values
    : null;
}

function validRedirectUri(value: string): boolean {
  try {
    const uri = new URL(value);
    const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(uri.hostname);
    return (
      !uri.username &&
      !uri.password &&
      !uri.hash &&
      (uri.protocol === 'https:' || (uri.protocol === 'http:' && localHost))
    );
  } catch {
    return false;
  }
}

function safeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

function metadata(config: AppConfig) {
  const issuer = getMcpIssuerUrl(config);
  return {
    issuer,
    authorization_endpoint: `${getAppPublicUrl(config)}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [...supportedScopes]
  };
}

function resourceMetadata(config: AppConfig) {
  return {
    resource: getMcpPublicUrl(config),
    authorization_servers: [getMcpIssuerUrl(config)],
    scopes_supported: [...supportedScopes]
  };
}

function tokenError(reply: FastifyReply, message: string) {
  reply.header('cache-control', 'no-store').header('pragma', 'no-cache');
  return reply.code(400).send({ error: message });
}

async function createTokenPair(
  tx: OAuthTransaction,
  input: {
    clientId: string;
    userId: string;
    familyId: string;
    scopes: string[];
    refreshScopes?: string[];
    resource: string;
    includeRefresh: boolean;
    connectedAt?: Date;
  }
) {
  const accessToken = mint('teacheros_at_');
  const now = new Date();
  await tx.insert(mcpOAuthTokens).values({
    tokenHash: hash(accessToken),
    tokenType: 'access',
    clientId: input.clientId,
    userId: input.userId,
    familyId: input.familyId,
    scopes: input.scopes,
    resource: input.resource,
    expiresAt: new Date(now.getTime() + accessTokenLifetimeSeconds * 1000)
  });

  let refreshToken: string | undefined;
  if (input.includeRefresh) {
    refreshToken = mint('teacheros_rt_');
    await tx.insert(mcpOAuthTokens).values({
      tokenHash: hash(refreshToken),
      tokenType: 'refresh',
      clientId: input.clientId,
      userId: input.userId,
      familyId: input.familyId,
      scopes: input.refreshScopes ?? input.scopes,
      resource: input.resource,
      expiresAt: new Date(now.getTime() + refreshTokenLifetimeSeconds * 1000),
      ...(input.connectedAt ? { createdAt: input.connectedAt } : {})
    });
  }

  return { accessToken, refreshToken };
}

function tokenResponse(
  reply: FastifyReply,
  result: { accessToken: string; refreshToken?: string; scopes: string[] }
) {
  reply.header('cache-control', 'no-store').header('pragma', 'no-cache');
  return reply.send({
    access_token: result.accessToken,
    token_type: 'Bearer',
    expires_in: accessTokenLifetimeSeconds,
    ...(result.refreshToken ? { refresh_token: result.refreshToken } : {}),
    scope: result.scopes.join(' ')
  });
}

function addFormParser(app: FastifyInstance) {
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (request, body, done) => {
      const form = new URLSearchParams(body as string);
      const parsed: Record<string, string> = {};
      for (const [key, value] of form) {
        if (Object.hasOwn(parsed, key)) {
          done(new Error(`Duplicate form value: ${key}`));
          return;
        }
        parsed[key] = value;
      }
      done(null, parsed);
    }
  );
}

export async function mcpOAuthRoutes(app: FastifyInstance) {
  addFormParser(app);

  app.get('/.well-known/oauth-authorization-server', async (_request, reply) => {
    reply.header('cache-control', 'public, max-age=300').send(metadata(app.config));
  });

  app.get('/.well-known/oauth-protected-resource', async (_request, reply) => {
    reply.header('cache-control', 'public, max-age=300').send(resourceMetadata(app.config));
  });

  app.get('/.well-known/oauth-protected-resource/mcp', async (_request, reply) => {
    reply.header('cache-control', 'public, max-age=300').send(resourceMetadata(app.config));
  });

  app.get('/oauth/authorize-info', async (request, reply) => {
    const parsed = AuthorizationRequestSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid authorization request.' });
    const input = parsed.data;
    const requestedScopes = parseScopes(input.scope || accessScope);
    const [client] = await db
      .select({
        clientName: mcpOAuthClients.clientName,
        redirectUris: mcpOAuthClients.redirectUris,
        grantTypes: mcpOAuthClients.grantTypes
      })
      .from(mcpOAuthClients)
      .where(eq(mcpOAuthClients.clientId, input.client_id))
      .limit(1);
    if (
      !client ||
      !client.redirectUris.includes(input.redirect_uri) ||
      !validRedirectUri(input.redirect_uri) ||
      !requestedScopes ||
      input.resource !== getMcpPublicUrl(app.config) ||
      !/^[A-Za-z0-9._~-]{43,128}$/.test(input.code_challenge)
    ) {
      return reply
        .code(400)
        .send({ error: 'This MCP authorization request is invalid or expired.' });
    }
    return reply.header('cache-control', 'no-store').send({
      clientName: client.clientName,
      redirectUri: input.redirect_uri,
      scopes: requestedScopes,
      refreshSupported: client.grantTypes.includes('refresh_token')
    });
  });

  app.post(
    '/oauth/register',
    { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const parsed = RegistrationSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: 'invalid_client_metadata' });

      const grantTypes = parsed.data.grant_types ?? ['authorization_code', 'refresh_token'];
      const responseTypes = parsed.data.response_types ?? ['code'];
      if (
        parsed.data.token_endpoint_auth_method &&
        parsed.data.token_endpoint_auth_method !== 'none'
      ) {
        return reply.code(400).send({ error: 'invalid_client_metadata' });
      }
      if (
        grantTypes.some((grant) => !['authorization_code', 'refresh_token'].includes(grant)) ||
        !grantTypes.includes('authorization_code') ||
        responseTypes.length !== 1 ||
        responseTypes[0] !== 'code' ||
        parsed.data.redirect_uris.some((uri) => !validRedirectUri(uri))
      ) {
        return reply.code(400).send({ error: 'invalid_client_metadata' });
      }

      const clientId = `teacheros_client_${randomBytes(24).toString('base64url')}`;
      const clientName = parsed.data.client_name ?? 'MCP client';
      await db.insert(mcpOAuthClients).values({
        clientId,
        clientName,
        redirectUris: [...new Set(parsed.data.redirect_uris)],
        grantTypes,
        responseTypes,
        tokenEndpointAuthMethod: 'none'
      });

      return reply.code(201).send({
        client_id: clientId,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: clientName,
        redirect_uris: [...new Set(parsed.data.redirect_uris)],
        grant_types: grantTypes,
        response_types: responseTypes,
        token_endpoint_auth_method: 'none'
      });
    }
  );

  app.post('/v1/mcp/oauth/authorize', async (request, reply) => {
    const parsed = AuthorizationSchema.safeParse(request.body);
    if (!parsed.success || !request.principal) {
      return reply
        .code(parsed.success ? 401 : 400)
        .send({ error: 'Invalid authorization request.' });
    }

    const input = parsed.data;
    const requestedScopes = parseScopes(input.scope || accessScope);
    const [client] = await db
      .select({
        redirectUris: mcpOAuthClients.redirectUris,
        grantTypes: mcpOAuthClients.grantTypes
      })
      .from(mcpOAuthClients)
      .where(eq(mcpOAuthClients.clientId, input.client_id))
      .limit(1);
    if (
      !client ||
      !client.redirectUris.includes(input.redirect_uri) ||
      !validRedirectUri(input.redirect_uri) ||
      !requestedScopes ||
      (input.approved_scopes.includes(offlineScope) &&
        !client.grantTypes.includes('refresh_token')) ||
      input.resource !== getMcpPublicUrl(app.config) ||
      !/^[A-Za-z0-9._~-]{43,128}$/.test(input.code_challenge)
    ) {
      return reply
        .code(400)
        .send({ error: 'This MCP authorization request is invalid or expired.' });
    }

    const approvedScopes = [...new Set(input.approved_scopes)];
    if (
      !approvedScopes.includes(accessScope) ||
      approvedScopes.some((scope) => !requestedScopes.includes(scope)) ||
      ((approvedScopes.includes(writeScope) || approvedScopes.includes(aiScope)) &&
        !approvedScopes.includes(accessScope))
    ) {
      return reply.code(400).send({ error: 'Choose a valid set of TeacherOS permissions.' });
    }

    const user = await ensureUserFromPrincipal(request.principal);
    const code = mint('teacheros_ac_');
    await db.insert(mcpOAuthCodes).values({
      codeHash: hash(code),
      clientId: input.client_id,
      userId: user.id,
      redirectUri: input.redirect_uri,
      scopes: approvedScopes,
      codeChallenge: input.code_challenge,
      codeChallengeMethod: 'S256',
      resource: input.resource,
      expiresAt: new Date(Date.now() + authorizationCodeLifetimeMs)
    });

    const redirect = new URL(input.redirect_uri);
    redirect.searchParams.set('code', code);
    redirect.searchParams.set('state', input.state);
    return reply.send({ redirect_url: redirect.href });
  });

  app.post('/oauth/token', async (request, reply) => {
    if (request.headers.authorization) return tokenError(reply, 'invalid_client');
    const parsed = TokenRequestSchema.safeParse(request.body);
    if (!parsed.success) return tokenError(reply, 'invalid_request');

    const input = parsed.data;
    const [client] = await db
      .select({ clientId: mcpOAuthClients.clientId, grantTypes: mcpOAuthClients.grantTypes })
      .from(mcpOAuthClients)
      .where(eq(mcpOAuthClients.clientId, input.client_id))
      .limit(1);
    if (!client) return tokenError(reply, 'invalid_client');
    if (input.resource !== getMcpPublicUrl(app.config)) return tokenError(reply, 'invalid_target');
    if (!client.grantTypes.includes(input.grant_type))
      return tokenError(reply, 'unauthorized_client');

    if (input.grant_type === 'authorization_code') {
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(input.code_verifier)) {
        return tokenError(reply, 'invalid_grant');
      }

      const challenge = createHash('sha256').update(input.code_verifier).digest('base64url');
      const issued = await db.transaction(async (tx) => {
        const [authorization] = await tx
          .select()
          .from(mcpOAuthCodes)
          .where(eq(mcpOAuthCodes.codeHash, hash(input.code)))
          .for('update')
          .limit(1);

        if (
          !authorization ||
          authorization.clientId !== input.client_id ||
          authorization.redirectUri !== input.redirect_uri ||
          authorization.resource !== input.resource ||
          authorization.expiresAt <= new Date() ||
          authorization.consumedAt ||
          !safeEqual(authorization.codeChallenge, challenge)
        ) {
          return null;
        }

        await tx
          .update(mcpOAuthCodes)
          .set({ consumedAt: new Date() })
          .where(eq(mcpOAuthCodes.id, authorization.id));
        const pair = await createTokenPair(tx, {
          clientId: authorization.clientId,
          userId: authorization.userId,
          familyId: randomUUID(),
          scopes: authorization.scopes,
          resource: authorization.resource,
          includeRefresh: authorization.scopes.includes(offlineScope)
        });
        return { ...pair, scopes: authorization.scopes };
      });

      if (!issued) return tokenError(reply, 'invalid_grant');
      return tokenResponse(reply, issued);
    }

    const requestedScopes = input.scope === undefined ? null : parseScopes(input.scope);
    if (input.scope !== undefined && !requestedScopes) return tokenError(reply, 'invalid_scope');
    const result = await db.transaction(async (tx) => {
      const tokenHash = hash(input.refresh_token);
      const [refresh] = await tx
        .select()
        .from(mcpOAuthTokens)
        .where(
          and(eq(mcpOAuthTokens.tokenHash, tokenHash), eq(mcpOAuthTokens.tokenType, 'refresh'))
        )
        .for('update')
        .limit(1);

      if (!refresh) return null;
      if (refresh.revokedAt) {
        await tx
          .update(mcpOAuthTokens)
          .set({ revokedAt: new Date() })
          .where(
            and(eq(mcpOAuthTokens.familyId, refresh.familyId), isNull(mcpOAuthTokens.revokedAt))
          );
        return null;
      }

      const scopes = requestedScopes ?? refresh.scopes;
      if (
        refresh.clientId !== input.client_id ||
        refresh.resource !== input.resource ||
        refresh.expiresAt <= new Date() ||
        !scopes.includes(accessScope) ||
        !scopes.every((scope) => refresh.scopes.includes(scope))
      ) {
        return null;
      }

      const [revoked] = await tx
        .update(mcpOAuthTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(mcpOAuthTokens.id, refresh.id), isNull(mcpOAuthTokens.revokedAt)))
        .returning({ id: mcpOAuthTokens.id });
      if (!revoked) return null;

      const pair = await createTokenPair(tx, {
        clientId: refresh.clientId,
        userId: refresh.userId,
        familyId: refresh.familyId,
        scopes,
        resource: refresh.resource,
        includeRefresh: true,
        refreshScopes: refresh.scopes,
        connectedAt: refresh.createdAt
      });
      return { ...pair, scopes };
    });

    if (!result) return tokenError(reply, 'invalid_grant');
    return tokenResponse(reply, result);
  });

  app.post('/oauth/revoke', async (request, reply) => {
    if (request.headers.authorization) return reply.code(401).send();
    const parsed = RevokeSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(200).send();

    const tokenHash = hash(parsed.data.token);
    const [token] = await db
      .select({ id: mcpOAuthTokens.id, familyId: mcpOAuthTokens.familyId })
      .from(mcpOAuthTokens)
      .where(
        and(
          eq(mcpOAuthTokens.tokenHash, tokenHash),
          eq(mcpOAuthTokens.clientId, parsed.data.client_id),
          isNull(mcpOAuthTokens.revokedAt)
        )
      )
      .limit(1);

    if (token) {
      await db
        .update(mcpOAuthTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(mcpOAuthTokens.familyId, token.familyId), isNull(mcpOAuthTokens.revokedAt)));
    }
    return reply.code(200).send();
  });

  app.get('/v1/mcp/connections', async (request, reply) => {
    if (!request.principal) return reply.code(401).send({ error: 'Authentication required.' });
    const user = await ensureUserFromPrincipal(request.principal);
    const tokenRows = await db
      .select({
        clientId: mcpOAuthClients.clientId,
        clientName: mcpOAuthClients.clientName,
        createdAt: mcpOAuthTokens.createdAt,
        lastUsedAt: mcpOAuthTokens.lastUsedAt,
        scopes: mcpOAuthTokens.scopes
      })
      .from(mcpOAuthTokens)
      .innerJoin(mcpOAuthClients, eq(mcpOAuthTokens.clientId, mcpOAuthClients.clientId))
      .where(
        and(
          eq(mcpOAuthTokens.userId, user.id),
          isNull(mcpOAuthTokens.revokedAt),
          gt(mcpOAuthTokens.expiresAt, new Date())
        )
      );
    const connectionMap = new Map<
      string,
      {
        clientId: string;
        clientName: string;
        connectedAt: Date;
        lastUsedAt: Date | null;
        scopes: Set<string>;
      }
    >();
    for (const row of tokenRows) {
      const connection = connectionMap.get(row.clientId);
      if (!connection) {
        connectionMap.set(row.clientId, {
          clientId: row.clientId,
          clientName: row.clientName,
          connectedAt: row.createdAt,
          lastUsedAt: row.lastUsedAt,
          scopes: new Set(row.scopes)
        });
        continue;
      }
      if (row.createdAt < connection.connectedAt) connection.connectedAt = row.createdAt;
      if (row.lastUsedAt && (!connection.lastUsedAt || row.lastUsedAt > connection.lastUsedAt)) {
        connection.lastUsedAt = row.lastUsedAt;
      }
      for (const scope of row.scopes) connection.scopes.add(scope);
    }
    const connections = [...connectionMap.values()].map((connection) => ({
      ...connection,
      scopes: [...connection.scopes].sort()
    }));
    return reply.send({ endpoint: getMcpPublicUrl(app.config), connections });
  });

  app.delete('/v1/mcp/connections/:clientId', async (request, reply) => {
    if (!request.principal) return reply.code(401).send({ error: 'Authentication required.' });
    const { clientId } = request.params as { clientId: string };
    const user = await ensureUserFromPrincipal(request.principal);
    const revoked = await db
      .update(mcpOAuthTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(mcpOAuthTokens.userId, user.id),
          eq(mcpOAuthTokens.clientId, clientId),
          isNull(mcpOAuthTokens.revokedAt)
        )
      )
      .returning({ id: mcpOAuthTokens.id });
    return reply.send({ revoked: revoked.length > 0 });
  });
}

export async function getMcpTokenPrincipal(token: string, config: AppConfig) {
  const [record] = await db
    .select({
      id: mcpOAuthTokens.id,
      userId: mcpOAuthTokens.userId,
      scopes: mcpOAuthTokens.scopes,
      resource: mcpOAuthTokens.resource,
      tokenType: mcpOAuthTokens.tokenType,
      revokedAt: mcpOAuthTokens.revokedAt,
      expiresAt: mcpOAuthTokens.expiresAt,
      clerkUserId: users.clerkUserId,
      email: users.email
    })
    .from(mcpOAuthTokens)
    .innerJoin(users, eq(mcpOAuthTokens.userId, users.id))
    .where(eq(mcpOAuthTokens.tokenHash, hash(token)))
    .limit(1);

  if (
    !record ||
    record.tokenType !== 'access' ||
    record.revokedAt ||
    record.expiresAt <= new Date() ||
    record.resource !== getMcpPublicUrl(config)
  ) {
    return null;
  }

  return {
    id: record.id,
    userId: record.userId,
    scopes: record.scopes,
    clerkUserId: record.clerkUserId,
    email: record.email
  };
}

export async function touchMcpAccessToken(id: string) {
  await db.update(mcpOAuthTokens).set({ lastUsedAt: new Date() }).where(eq(mcpOAuthTokens.id, id));
}

export function getMcpAuthChallenge(
  config: AppConfig,
  scope?: string,
  error: 'invalid_token' | 'insufficient_scope' | null = 'invalid_token'
): string {
  return [
    'Bearer',
    ...(error ? [`error="${error}"`] : []),
    `resource_metadata="${getProtectedResourceMetadataUrl(config)}"`,
    ...(scope ? [`scope="${scope}"`] : [])
  ].join(' ');
}
