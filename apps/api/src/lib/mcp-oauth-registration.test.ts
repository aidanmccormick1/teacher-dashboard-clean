import { describe, expect, it } from 'vitest';

import { maxRedirectUriBytes, RegistrationSchema } from './mcp-oauth-registration.js';

const baseRegistration = {
  redirect_uris: ['https://assistant.example.com/oauth/callback']
};

describe('OAuth dynamic client registration schema', () => {
  it('accepts supported bounded grant and response types', () => {
    expect(
      RegistrationSchema.safeParse({
        ...baseRegistration,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code']
      }).success
    ).toBe(true);
  });

  it('rejects oversized and duplicate grant lists', () => {
    expect(
      RegistrationSchema.safeParse({
        ...baseRegistration,
        grant_types: ['authorization_code', 'refresh_token', 'authorization_code']
      }).success
    ).toBe(false);
    expect(
      RegistrationSchema.safeParse({
        ...baseRegistration,
        grant_types: ['authorization_code', 'authorization_code']
      }).success
    ).toBe(false);
  });

  it('rejects unsupported and oversized response types', () => {
    expect(
      RegistrationSchema.safeParse({ ...baseRegistration, response_types: ['token'] }).success
    ).toBe(false);
    expect(
      RegistrationSchema.safeParse({ ...baseRegistration, response_types: ['code', 'code'] })
        .success
    ).toBe(false);
  });

  it('rejects aggregate redirect URI metadata over the storage limit', () => {
    const longUri = `https://assistant.example.com/${'a'.repeat(1500)}`;
    expect(longUri.length).toBeLessThanOrEqual(2048);
    expect(maxRedirectUriBytes).toBe(4096);
    expect(
      RegistrationSchema.safeParse({
        redirect_uris: [longUri, longUri, longUri]
      }).success
    ).toBe(false);
  });
});
