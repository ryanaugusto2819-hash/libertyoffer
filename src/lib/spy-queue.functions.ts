// Fila do SPY automático: links colados à mão e ofertas capturadas esperando aprovação.
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { cleanSpyLink, detectSpyLinkKind, spyLinkSchema } from './spy-links';

export const addSpyLink = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(v => spyLinkSchema.parse(v)).handler(async ({ data, context }) => {
  const url = cleanSpyLink(data.url);
  const r = await context.supabase.from('spy_jobs').insert({ url, kind: detectSpyLinkKind(url), notes: data.notes, created_by: context.userId }).select('id,kind').single();
  if (r.error) throw new Error(r.error.code === '23505' ? 'Esse link já está na fila.' : r.error.message);
  return r.data;
});

export const getSpyQueue = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const s = context.supabase;
  const [pending, jobs] = await Promise.all([
    s.from('spy_offers').select('id,name,page_name,ad_text,whatsapp_phone,whatsapp_prefill,niche,source,search_term,first_seen_at').eq('review_status', 'pendente').eq('archived', false).order('first_seen_at', { ascending: false }).limit(100),
    s.from('spy_jobs').select('id,url,kind,status,error,spy_offer_id,created_at,finished_at').order('created_at', { ascending: false }).limit(30),
  ]);
  if (pending.error) throw new Error(pending.error.message);
  if (jobs.error) throw new Error(jobs.error.message);
  // Páginas e anúncios ativos de cada oferta pendente (tabela nova; lida sem tipo gerado).
  const ids = pending.data.map(o => o.id);
  const pages = ids.length ? await (s as any).from('spy_offer_pages').select('spy_offer_id,page_name,active_ads,library_url').in('spy_offer_id', ids) : { data: [], error: null };
  if (pages.error) throw new Error(pages.error.message);
  return { pending: pending.data, jobs: jobs.data, pages: (pages.data ?? []) as { spy_offer_id: string; page_name: string; active_ads: number | null; library_url: string }[] };
});

export const reviewSpyOffer = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(v => z.object({ id: z.string().uuid(), decision: z.enum(['aprovada', 'reprovada']) }).parse(v)).handler(async ({ data, context }) => {
  const r = await context.supabase.rpc('review_spy_offer', { target_spy: data.id, decision: data.decision });
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});
