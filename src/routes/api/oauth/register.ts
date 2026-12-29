import { createFileRoute } from '@tanstack/react-router';
import { CALLBACKS } from '@/lib/mcp/oauth';
const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
// Registro automático do Claude. Nada é guardado: a segurança está em só aceitar o endereço de volta do Claude, no PKCE e no Permitir do administrador.
export const Route = createFileRoute('/api/oauth/register')({ server: { handlers: { POST: async ({ request }) => {
  const b = await request.json().catch(() => null) as { redirect_uris?: unknown; client_name?: unknown } | null;
  const uris = Array.isArray(b?.redirect_uris) ? b.redirect_uris.filter((u): u is string => typeof u === 'string') : [];
  if (!uris.length || uris.some(u => !CALLBACKS.includes(u))) return Response.json({ error: 'invalid_redirect_uri', error_description: 'Só o Claude pode se conectar.' }, { status: 400, headers });
  return Response.json({ client_id: `claude-${crypto.randomUUID()}`, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: typeof b?.client_name === 'string' ? b.client_name.slice(0, 80) : 'Claude', redirect_uris: uris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }, { status: 201, headers });
} } } });
