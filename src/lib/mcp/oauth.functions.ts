import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';

/** O administrador clicou em Permitir: cria o código e devolve o endereço de volta ao Claude. */
export const allowMcp = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v) => z.record(z.string(), z.string().max(5000)).parse(v)).handler(async ({ data, context }) => {
  const admin = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (admin.error || admin.data !== true) throw new Error('Apenas administradores podem conectar o Claude.');
  const { getRequest } = await import('@tanstack/react-start/server');
  const { readAuthRequest, backTo } = await import('./oauth');
  const req = readAuthRequest(data, new URL(getRequest().url).origin);
  if (!req.ok) throw new Error(req.error);
  const { createCode } = await import('./oauth.server');
  return { url: backTo(req.data.redirect_uri, { code: await createCode(context.userId, req.data), state: req.data.state }) };
});
