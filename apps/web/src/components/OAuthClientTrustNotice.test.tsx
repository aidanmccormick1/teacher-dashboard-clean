import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { OAuthClientTrustNotice } from './OAuthClientTrustNotice.js';

describe('OAuthClientTrustNotice', () => {
  it('shows that the client name is unverified and identifies the callback host', () => {
    const markup = renderToStaticMarkup(
      createElement(OAuthClientTrustNotice, {
        clientName: 'Classroom helper',
        redirectUri: 'https://assistant.example.com/oauth/callback?state=opaque'
      })
    );

    expect(markup).toContain('provided by the app and is not verified');
    expect(markup).toContain('assistant.example.com');
    expect(markup).not.toContain('opaque');
  });

  it('renders untrusted client names as text', () => {
    const markup = renderToStaticMarkup(
      createElement(OAuthClientTrustNotice, {
        clientName: '<script>alert(1)</script>',
        redirectUri: 'https://assistant.example.com/callback'
      })
    );

    expect(markup).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(markup).not.toContain('<script>');
  });
});
