// Login do MCP. A chave identifica um usuário, e tudo roda com uma sessão dele: valem as mesmas permissões do app.
import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/integrations/supabase/client.server';

export const KEY_PREFIX = 'lomcp_';
export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');
const URL_ = () => (process.env['SUPABASE_URL'] || import.meta.env['VITE_SUPABASE_URL']) as string;
const KEY_ = () => (process.env['SUPABASE_PUBLISHABLE_KEY'] || import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY']) as string;
const noStore = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

export const userClient = (token: string) => createClient(URL_(), KEY_(), { auth: noStore, global: { headers: { Authorization: `Bearer ${token}` } } });

type Session = { token: string; expires: number };
const sessions = new Map<string, Promise<Session>>();

async function openSession(userId: string): Promise<Session> {
  const user = await supabaseAdmin.auth.admin.getUserById(userId);
  const email = user.data.user?.email;
  if (user.error || !email) throw new Error('Usuário da chave não encontrado.');
  // Gera o código de acesso no servidor, sem enviar e-mail, e troca por uma sessão normal do usuário.
  const link = await supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw new Error(link.error.message);
  const pub = createClient(URL_(), KEY_(), { auth: noStore });
  const r = await pub.auth.verifyOtp({ type: 'magiclink', token_hash: link.data.properties.hashed_token });
  if (r.error || !r.data.session) throw new Error(r.error?.message ?? 'Não foi possível abrir a sessão.');
  return { token: r.data.session.access_token, expires: (r.data.session.expires_at ?? 0) * 1000 };
}

async function sessionFor(userId: string): Promise<string> {
  const current = await sessions.get(userId)?.catch(() => undefined);
  if (current && current.expires > Date.now() + 120_000) return current.token;
  const opening = openSession(userId);
  sessions.set(userId, opening);
  opening.catch(() => sessions.delete(userId));
  return (await opening).token;
}

/** Aceita a chave do MCP ou a sessão normal do app. Devolve null quando não autorizado. */
export async function authenticate(request: Request): Promise<{ userId: string; token: string; keyId: string | null } | null> {
  const header = request.headers.get('authorization') ?? '';
  const secret = /^bearer /i.test(header) ? header.slice(7).trim() : (request.headers.get('x-api-key') ?? '').trim();
  if (!secret) return null;
  if (secret.startsWith(KEY_PREFIX)) {
    const { data: key } = await supabaseAdmin.from('mcp_keys').select('id,user_id,expires_at').eq('key_hash', hashKey(secret)).is('revoked_at', null).maybeSingle();
    if (!key || (key.expires_at && new Date(key.expires_at) < new Date())) return null;
    // Quem perdeu a função de administrador perde também o MCP.
    const role = await supabaseAdmin.from('user_roles').select('role').eq('user_id', key.user_id).eq('role', 'admin').maybeSingle();
    if (!role.data) return null;
    await supabaseAdmin.from('mcp_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id);
    return { userId: key.user_id, token: await sessionFor(key.user_id), keyId: key.id };
  }
  if (secret.split('.').length !== 3) return null;
  const client = userClient(secret);
  const user = await client.auth.getUser(secret);
  if (user.error || !user.data.user) return null;
  const admin = await client.rpc('has_role', { _user_id: user.data.user.id, _role: 'admin' });
  return admin.data === true ? { userId: user.data.user.id, token: secret, keyId: null } : null;
}
