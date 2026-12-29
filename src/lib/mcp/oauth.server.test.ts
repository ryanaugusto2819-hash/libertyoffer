import { createHash } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
// Banco de mentira: guarda as linhas e aplica os filtros usados pelo login.
const t = vi.hoisted(() => ({ rows: {} as Record<string, any[]> }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { from: (name: string) => {
  const f: ((r: any) => boolean)[] = []; let op = 'read'; let value: any; const all = () => (t.rows[name] ??= []);
  const run = () => { const hit = all().filter(r => f.every(x => x(r))); if (op === 'insert') { all().push({ revoked_at: null, ...value }); return []; } if (op === 'delete') t.rows[name] = all().filter(r => !hit.includes(r)); if (op === 'update') hit.forEach(r => Object.assign(r, value)); return hit; };
  const q: any = { select: () => q, insert: (v: any) => { op = 'insert'; value = v; return q; }, update: (v: any) => { op = 'update'; value = v; return q; }, delete: () => { op = 'delete'; return q; },
    eq: (k: string, v: any) => { f.push(r => r[k] === v); return q; }, is: (k: string, v: any) => { f.push(r => (r[k] ?? null) === v); return q; }, lt: (k: string, v: any) => { f.push(r => r[k] < v); return q; }, gt: (k: string, v: any) => { f.push(r => r[k] > v); return q; },
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }), then: (ok: any) => ok({ data: run(), error: null }) };
  return q;
} } }));
import { createCode, token } from './oauth.server';
import { CALLBACKS } from './oauth';
const verifier = 'v'.repeat(50); const base = { client_id: 'c', redirect_uri: CALLBACKS[0]! };
const ask = (o: Record<string, string>) => token(new URLSearchParams(o));
const code = () => createCode('u', { ...base, state: '', code_challenge: createHash('sha256').update(verifier).digest('base64url') });
beforeEach(() => { t.rows = { user_roles: [{ user_id: 'u', role: 'admin' }] }; });
it('troca o código uma vez só, com PKCE certo', async () => {
  const c = await code(); const good = { grant_type: 'authorization_code', code: c, code_verifier: verifier, ...base };
  const r = await ask(good); expect(r.status).toBe(200); expect(String(r.body['access_token'])).toMatch(/^lomcp_/);
  expect(JSON.stringify(t.rows)).not.toContain(String(r.body['access_token']));
  expect((await ask(good)).body).toEqual({ error: 'invalid_grant' });
});
it('recusa verificador, cliente ou volta errados e quem não é admin', async () => {
  for (const wrong of [{ code_verifier: 'x' }, { client_id: 'z' }, { redirect_uri: CALLBACKS[1]! }]) expect((await ask({ grant_type: 'authorization_code', code: await code(), code_verifier: verifier, ...base, ...wrong })).status).toBe(400);
  const c = await code(); t.rows['user_roles'] = []; expect((await ask({ grant_type: 'authorization_code', code: c, code_verifier: verifier, ...base })).status).toBe(400);
});
it('renova e invalida o antigo; revogada não renova', async () => {
  const a = await ask({ grant_type: 'authorization_code', code: await code(), code_verifier: verifier, ...base }); const old = String(a.body['refresh_token']);
  const b = await ask({ grant_type: 'refresh_token', refresh_token: old, client_id: 'c' }); expect(b.status).toBe(200);
  expect((await ask({ grant_type: 'refresh_token', refresh_token: old, client_id: 'c' })).status).toBe(400);
  t.rows['mcp_keys']![0].revoked_at = 'x'; expect((await ask({ grant_type: 'refresh_token', refresh_token: String(b.body['refresh_token']), client_id: 'c' })).status).toBe(400);
});
