import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';

async function requireAdmin(context: { supabase: any; userId: string }) {
  const r = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (r.error || r.data !== true) throw new Error('Apenas administradores podem usar o MCP');
}
export const listMcpKeys = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const r = await context.supabase.from('mcp_keys').select('id,name,prefix,created_at,last_used_at').is('revoked_at', null).order('created_at', { ascending: false });
  if (r.error) throw new Error(r.error.message);
  return r.data;
});
export const createMcpKey = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ name: z.string().trim().min(1).max(80) }).parse(v)).handler(async ({ data, context }) => {
  await requireAdmin(context);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { KEY_PREFIX, hashKey } = await import('@/lib/mcp/auth.server');
  const { randomBytes } = await import('node:crypto');
  const key = KEY_PREFIX + randomBytes(32).toString('base64url');
  const r = await supabaseAdmin.from('mcp_keys').insert({ user_id: context.userId, name: data.name, prefix: key.slice(0, 12), key_hash: hashKey(key) });
  if (r.error) throw new Error(r.error.message);
  return { key };
});
export const revokeMcpKey = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ data, context }) => {
  await requireAdmin(context);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const r = await supabaseAdmin.from('mcp_keys').update({ revoked_at: new Date().toISOString() }).eq('id', data.id).eq('user_id', context.userId);
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});
