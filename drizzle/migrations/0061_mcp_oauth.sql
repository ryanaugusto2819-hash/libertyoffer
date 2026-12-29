-- Login (OAuth) para conectar o Claude ao MCP sem copiar chave. Só o servidor lê e grava.
CREATE TABLE public.mcp_oauth_codes (
  code_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  client_id text NOT NULL,
  redirect_uri text NOT NULL,
  code_challenge text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.mcp_oauth_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_oauth_codes FROM anon, authenticated;
GRANT ALL ON public.mcp_oauth_codes TO service_role;
-- Conexões por login usam a mesma tabela das chaves, com validade curta e renovação.
ALTER TABLE public.mcp_keys ADD COLUMN client_id text, ADD COLUMN expires_at timestamptz, ADD COLUMN refresh_hash text UNIQUE, ADD COLUMN refresh_expires_at timestamptz;
