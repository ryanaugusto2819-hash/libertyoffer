// Spy pela Biblioteca: nichos (ofertas de exemplo -> palavras-chave da IA -> busca na Biblioteca).
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export type SpyNiche = { id: string; name: string; example_offer_ids: string[]; keywords: string[]; keywords_status: string; keywords_note: string; auto_search: boolean; search_requested_at: string | null; last_search_at: string | null; last_search_new: number; created_at: string };
export type SpyNicheLog = { id: string; niche_id: string; keyword: string; pages_found: number; new_offers: number; note: string; created_at: string };

export const getSpyNiches = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const s = context.supabase as any;
  const [n, l] = await Promise.all([s.from('spy_niches').select('*').order('created_at'), s.from('spy_niche_log').select('*').order('created_at', { ascending: false }).limit(300)]);
  if (n.error) throw new Error(n.error.message);
  if (l.error) throw new Error(l.error.message);
  return { niches: (n.data ?? []) as SpyNiche[], log: (l.data ?? []) as SpyNicheLog[] };
});

const nicheInput = z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(2).max(80), example_offer_ids: z.array(z.string().uuid()).max(30), keywords: z.array(z.string().trim().min(2).max(80)).max(60), auto_search: z.boolean() });
export const saveSpyNiche = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(v => nicheInput.parse(v)).handler(async ({ data, context }) => {
  const s = context.supabase as any; const { id, ...f } = data;
  const r = await (id ? s.from('spy_niches').update({ ...f, updated_at: new Date().toISOString() }).eq('id', id) : s.from('spy_niches').insert({ ...f, created_by: context.userId })).select('id').single();
  if (r.error) throw new Error(r.error.message);
  return r.data as { id: string };
});

export const spyNicheAction = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ id: z.string().uuid(), action: z.enum(['gerar_palavras', 'buscar', 'excluir']) }).parse(v))
  .handler(async ({ data, context }) => {
    const s = context.supabase as any;
    const r = data.action === 'excluir' ? await s.from('spy_niches').delete().eq('id', data.id)
      : await s.from('spy_niches').update(data.action === 'gerar_palavras' ? { keywords_status: 'pendente' } : { search_requested_at: new Date().toISOString() }).eq('id', data.id);
    if (r.error) throw new Error(r.error.message);
    return { ok: true };
  });
