import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { manualTagsSchema } from './spy-tags';

const input = z.object({ id: z.string().uuid(), operation: z.enum(['', 'low_ticket', 'nutra']).optional(), tags: manualTagsSchema });
// Uma gravação só: categoria (quando mudou) e etiquetas à mão. A permissão (admin/spy) é conferida pelo banco.
export const saveSpyTags = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(v => input.parse(v)).handler(async ({ data, context }) => {
  const op = data.operation === undefined ? {} : { operation: data.operation, operation_by: data.operation ? 'manual' : '', operation_reason: '', operation_basis: '', operation_at: new Date().toISOString() };
  const r = await (context.supabase as any).from('spy_offers').update({ manual_tags: data.tags, ...op }).eq('id', data.id).select('id').maybeSingle();
  if (r.error) throw new Error(r.error.message);
  if (!r.data) throw new Error('Sem permissão para mudar as etiquetas.');
  return { ok: true };
});
