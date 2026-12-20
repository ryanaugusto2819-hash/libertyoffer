// Spy pela Biblioteca: nichos (ofertas de exemplo -> palavras-chave da IA -> busca na Biblioteca).
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export type NicheAd = { tipo: 'spy' | 'minha'; id: string; rotulo: string };
export type SpyNiche = { id: string; name: string; instructions: string; example_ads: NicheAd[]; example_offer_ids: string[]; keywords: string[]; keywords_status: string; keywords_note: string; auto_search: boolean; search_requested_at: string | null; last_search_at: string | null; last_search_new: number; created_at: string };
export type SpyNicheLog = { id: string; niche_id: string; keyword: string; pages_found: number; new_offers: number; note: string; created_at: string };

export const getSpyNiches = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const s = context.supabase as any;
  const [n, l] = await Promise.all([s.from('spy_niches').select('*').order('created_at'), s.from('spy_niche_log').select('*').order('created_at', { ascending: false }).limit(300)]);
  if (n.error) throw new Error(n.error.message);
  if (l.error) throw new Error(l.error.message);
  return { niches: (n.data ?? []) as SpyNiche[], log: (l.data ?? []) as SpyNicheLog[] };
});

const nicheInput = z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(2).max(80), instructions: z.string().trim().max(3000).default(''), example_offer_ids: z.array(z.string().uuid()).max(30).default([]), example_ads: z.array(z.object({ tipo: z.enum(['spy', 'minha']), id: z.string().min(1).max(80), rotulo: z.string().max(200) })).max(40).default([]), keywords: z.array(z.string().trim().min(2).max(80)).max(60), auto_search: z.boolean(), gerar_palavras: z.boolean().default(false) });
export const saveSpyNiche = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(v => nicheInput.parse(v)).handler(async ({ data, context }) => {
  const s = context.supabase as any; const { id, gerar_palavras, ...rest } = data; const f = { ...rest, ...(gerar_palavras ? { keywords_status: 'pendente' } : {}) };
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

// Vídeos que podem ser usados para gerar as palavras-chave: anúncios de ofertas SPY ou das minhas ofertas.
export type NicheVideo = { tipo: 'spy' | 'minha'; id: string; rotulo: string; oferta: string; capa: string; alcance: number | null; texto: string };
export const listNicheVideos = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ tipo: z.enum(['spy', 'minha']) }).parse(v))
  .handler(async ({ data, context }): Promise<NicheVideo[]> => {
    const s = context.supabase as any;
    if (data.tipo === 'spy') {
      const [ads, offers] = await Promise.all([
        s.from('spy_library_ads').select('library_ad_id,spy_offer_id,cover_url,reach,body_text,active').neq('video_url', '').order('reach', { ascending: false, nullsFirst: false }).limit(300),
        s.from('spy_offers').select('id,name').eq('archived', false),
      ]);
      if (ads.error) throw new Error(ads.error.message);
      const names: Record<string, string> = Object.fromEntries((offers.data ?? []).map((o: any) => [o.id, o.name]));
      return (ads.data ?? []).filter((a: any) => names[a.spy_offer_id]).map((a: any) => ({ tipo: 'spy' as const, id: a.library_ad_id, rotulo: `${names[a.spy_offer_id]} · anúncio ${a.library_ad_id}`, oferta: names[a.spy_offer_id] ?? '', capa: a.cover_url, alcance: a.reach, texto: (a.body_text ?? '').slice(0, 160) }));
    }
    const [ads, offers] = await Promise.all([
      s.from('offer_ads').select('id,name,offer_id,video_file_id,notes').not('video_file_id', 'is', null).order('created_at', { ascending: false }).limit(300),
      s.from('offers').select('id,name'),
    ]);
    if (ads.error) throw new Error(ads.error.message);
    const names: Record<string, string> = Object.fromEntries((offers.data ?? []).map((o: any) => [o.id, o.name]));
    return (ads.data ?? []).map((a: any) => ({ tipo: 'minha' as const, id: a.video_file_id, rotulo: `${names[a.offer_id] ?? 'Oferta'} · ${a.name}`, oferta: names[a.offer_id] ?? '', capa: '', alcance: null, texto: (a.notes ?? '').slice(0, 160) }));
  });
