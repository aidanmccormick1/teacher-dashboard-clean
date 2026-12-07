import type { AppConfig } from '../config.js';

export function getMcpPublicUrl(config: AppConfig): string {
  const configuredUrl =
    config.MCP_PUBLIC_URL ??
    (process.env.RENDER_EXTERNAL_URL
      ? `${process.env.RENDER_EXTERNAL_URL.replace(/\/+$/, '')}/mcp`
      : undefined);
  if (configuredUrl) {
    const url = new URL(configuredUrl);
    if (url.pathname !== '/mcp' || url.search || url.hash) {
      throw new Error(
        'MCP_PUBLIC_URL must point to the /mcp endpoint without a query or fragment.'
      );
    }
    return url.href.replace(/\/+$/, '');
  }
  if (config.NODE_ENV === 'production') {
    throw new Error('MCP_PUBLIC_URL or RENDER_EXTERNAL_URL is required in production.');
  }
  return `http://localhost:${config.API_PORT}/mcp`;
}

export function getMcpIssuerUrl(config: AppConfig): string {
  return new URL(getMcpPublicUrl(config)).origin;
}

export function getAppPublicUrl(config: AppConfig): string {
  const firstAuthorizedParty = config.CLERK_AUTHORIZED_PARTIES.split(',')[0]?.trim();
  return (config.APP_PUBLIC_URL ?? firstAuthorizedParty ?? 'http://localhost:5173').replace(
    /\/+$/,
    ''
  );
}

export function getProtectedResourceMetadataUrl(config: AppConfig): string {
  return new URL('/.well-known/oauth-protected-resource/mcp', getMcpIssuerUrl(config)).href;
}
