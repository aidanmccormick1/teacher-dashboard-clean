import { Buffer } from 'node:buffer';

import { z } from 'zod';

export const maxRedirectUriBytes = 4096;

export const RegistrationSchema = z.object({
  client_name: z.string().trim().min(1).max(120).optional(),
  redirect_uris: z
    .array(z.string().min(1).max(2048))
    .min(1)
    .max(20)
    .refine(
      (uris) =>
        uris.reduce((size, uri) => size + Buffer.byteLength(uri, 'utf8'), 0) <= maxRedirectUriBytes,
      `redirect_uris must total no more than ${maxRedirectUriBytes} UTF-8 bytes`
    ),
  grant_types: z
    .array(z.enum(['authorization_code', 'refresh_token']))
    .max(2)
    .refine((values) => new Set(values).size === values.length)
    .optional(),
  response_types: z.array(z.literal('code')).max(1).optional(),
  token_endpoint_auth_method: z.string().optional()
});
