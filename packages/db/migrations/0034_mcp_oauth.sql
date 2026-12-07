CREATE TABLE IF NOT EXISTS "mcp_oauth_clients" (
  "client_id" text PRIMARY KEY,
  "client_name" text NOT NULL,
  "redirect_uris" text[] NOT NULL,
  "grant_types" text[] NOT NULL,
  "response_types" text[] NOT NULL,
  "token_endpoint_auth_method" text NOT NULL DEFAULT 'none',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "mcp_oauth_codes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code_hash" text NOT NULL UNIQUE,
  "client_id" text NOT NULL REFERENCES "mcp_oauth_clients" ("client_id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
  "redirect_uri" text NOT NULL,
  "scopes" text[] NOT NULL,
  "code_challenge" text NOT NULL,
  "code_challenge_method" text NOT NULL CHECK ("code_challenge_method" = 'S256'),
  "resource" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "consumed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "idx_mcp_oauth_codes_expiry"
  ON "mcp_oauth_codes" ("expires_at");

CREATE TABLE IF NOT EXISTS "mcp_oauth_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "token_hash" text NOT NULL UNIQUE,
  "token_type" text NOT NULL CHECK ("token_type" IN ('access', 'refresh')),
  "client_id" text NOT NULL REFERENCES "mcp_oauth_clients" ("client_id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
  "family_id" uuid NOT NULL,
  "scopes" text[] NOT NULL,
  "resource" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "last_used_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "idx_mcp_oauth_tokens_user_client"
  ON "mcp_oauth_tokens" ("user_id", "client_id");
CREATE INDEX IF NOT EXISTS "idx_mcp_oauth_tokens_family"
  ON "mcp_oauth_tokens" ("family_id");
CREATE INDEX IF NOT EXISTS "idx_mcp_oauth_tokens_expiry"
  ON "mcp_oauth_tokens" ("expires_at");
