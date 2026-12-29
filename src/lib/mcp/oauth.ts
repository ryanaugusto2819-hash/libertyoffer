// Regras do login do MCP (OAuth 2.1, cliente público com PKCE). Sem banco: dá para testar.
/** Só o Claude pode receber o código de acesso. */
export const CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
export const ACCESS_SECONDS = 8 * 3600;
export const REFRESH_DAYS = 60;
export const CODE_SECONDS = 300;

export const resourceDoc = (origin: string) => ({ resource: `${origin}/api/mcp`, authorization_servers: [origin], bearer_methods_supported: ['header'], resource_name: 'LibertyOffer' });
export const serverDoc = (origin: string) => ({
  issuer: origin, authorization_endpoint: `${origin}/conectar`, token_endpoint: `${origin}/api/oauth/token`, registration_endpoint: `${origin}/api/oauth/register`,
  response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
});
export type AuthRequest = { client_id: string; redirect_uri: string; code_challenge: string; state: string };
/** Confere o pedido de conexão. Devolve o motivo quando não vale. */
export function readAuthRequest(q: Record<string, unknown>, origin: string): { ok: true; data: AuthRequest } | { ok: false; error: string } {
  const s = (k: string) => typeof q[k] === 'string' ? q[k] as string : '';
  if (!CALLBACKS.includes(s('redirect_uri'))) return { ok: false, error: 'Este pedido não veio do Claude.' };
  if (s('response_type') !== 'code' || !s('client_id') || s('client_id').length > 200) return { ok: false, error: 'Pedido de conexão incompleto.' };
  if (s('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(s('code_challenge'))) return { ok: false, error: 'Pedido de conexão sem a proteção exigida.' };
  if (s('resource') && s('resource').replace(/\/$/, '') !== `${origin}/api/mcp`) return { ok: false, error: 'Este pedido é para outro servidor.' };
  return { ok: true, data: { client_id: s('client_id'), redirect_uri: s('redirect_uri'), code_challenge: s('code_challenge'), state: s('state').slice(0, 4000) } };
}
export function backTo(redirect: string, params: Record<string, string>) {
  const u = new URL(redirect); for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v); return u.toString();
}
