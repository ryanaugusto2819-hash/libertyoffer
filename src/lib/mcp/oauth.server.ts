import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { hashKey, KEY_PREFIX } from './auth.server';
import { ACCESS_SECONDS, CODE_SECONDS, REFRESH_DAYS, type AuthRequest } from './oauth';

const db = () => supabaseAdmin as any;
const secret = (prefix: string) => prefix + randomBytes(32).toString('base64url');
const later = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
const isAdmin = async (userId: string) => !!(await db().from('user_roles').select('role').eq('user_id', userId).eq('role', 'admin').maybeSingle()).data;

export async function createCode(userId: string, a: AuthRequest): Promise<string> {
  const code = secret('loc_');
  await db().from('mcp_oauth_codes').delete().lt('expires_at', new Date().toISOString());
  const r = await db().from('mcp_oauth_codes').insert({ code_hash: hashKey(code), user_id: userId, client_id: a.client_id, redirect_uri: a.redirect_uri, code_challenge: a.code_challenge, expires_at: later(CODE_SECONDS) });
  if (r.error) throw new Error('Não foi possível criar a conexão.');
  return code;
}
const pair = () => {
  const access = secret(KEY_PREFIX), refresh = secret('lor_');
  return { row: { key_hash: hashKey(access), prefix: access.slice(0, 12), expires_at: later(ACCESS_SECONDS), refresh_hash: hashKey(refresh), refresh_expires_at: later(REFRESH_DAYS * 86_400) }, body: { access_token: access, token_type: 'Bearer', expires_in: ACCESS_SECONDS, refresh_token: refresh } };
};
export type TokenResult = { status: number; body: Record<string, unknown> };
const bad = (error: string, status = 400): TokenResult => ({ status, body: { error } });

export async function token(f: URLSearchParams): Promise<TokenResult> {
  const get = (k: string) => f.get(k) ?? '';
  if (get('grant_type') === 'authorization_code') {
    // Apagar e ler no mesmo comando: o código só vale uma vez.
    const r = await db().from('mcp_oauth_codes').delete().eq('code_hash', hashKey(get('code'))).select('*').maybeSingle();
    if (r.error) return bad('server_error', 500);
    const c = r.data;
    const made = Buffer.from(createHash('sha256').update(get('code_verifier')).digest('base64url')); const want = Buffer.from(c?.code_challenge ?? '');
    if (!c || new Date(c.expires_at) < new Date() || c.client_id !== get('client_id') || c.redirect_uri !== get('redirect_uri') || made.length !== want.length || !timingSafeEqual(made, want) || !(await isAdmin(c.user_id))) return bad('invalid_grant');
    const { row, body } = pair();
    const saved = await db().from('mcp_keys').insert({ ...row, user_id: c.user_id, client_id: c.client_id, name: 'Claude (conector)' });
    return saved.error ? bad('server_error', 500) : { status: 200, body };
  }
  if (get('grant_type') === 'refresh_token') {
    const { row, body } = pair();
    // Troca os dois códigos de uma vez; o antigo deixa de valer.
    const r = await db().from('mcp_keys').update(row).eq('refresh_hash', hashKey(get('refresh_token'))).eq('client_id', get('client_id')).is('revoked_at', null).gt('refresh_expires_at', new Date().toISOString()).select('user_id').maybeSingle();
    if (r.error) return bad('server_error', 500);
    if (!r.data || !(await isAdmin(r.data.user_id))) return bad('invalid_grant');
    return { status: 200, body };
  }
  return bad('unsupported_grant_type');
}
