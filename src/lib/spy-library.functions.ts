// Biblioteca de Anúncios de uma oferta SPY: páginas, anúncios (com capa e vídeo da Meta) e histórico diário.
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export type SpyLibraryAd = {
  id: string; page_id: string; library_ad_id: string; title: string; snapshot_url: string; started_on: string | null; ended_on: string | null;
  active: boolean; is_origin: boolean; body_text: string; cta_text: string; link_url: string; display_format: string; platforms: string[];
  impressions_text: string; impressions_index: number | null; cover_url: string; video_url: string; variations: number | null; last_seen_at: string | null;
  reach: number | null; demographics: SpyAudience; transcript: string | null;
};
export type SpyAudience = { genero?: string; idade_min?: number | null; idade_max?: number | null; locais?: { nome: string; tipo: string; excluido: boolean }[]; alcance_por_idade?: { faixa: string; homens: number | null; mulheres: number | null; outros: number | null }[] };
export type SpyLibraryPage = { page_id: string; page_name: string; library_url: string; active_ads: number | null; currency: string; updated_at: string };
export type SpyLibraryDay = { day: string; active_ads: number; pages: number };

export const getSpyLibrary = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).inputValidator(v => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ data, context }) => {
  const s = context.supabase as any;  // tabelas novas, lidas sem tipo gerado
  const [pages, ads, daily] = await Promise.all([
    s.from('spy_offer_pages').select('page_id,page_name,library_url,active_ads,currency,updated_at').eq('spy_offer_id', data.id).order('active_ads', { ascending: false, nullsFirst: false }),
    s.from('spy_library_ads').select('id,page_id,library_ad_id,title,snapshot_url,started_on,ended_on,active,is_origin,body_text,cta_text,link_url,display_format,platforms,impressions_text,impressions_index,cover_url,video_url,variations,last_seen_at,reach,demographics,transcript').eq('spy_offer_id', data.id).order('started_on', { ascending: true, nullsFirst: false }).limit(500),
    s.from('spy_offer_daily').select('day,active_ads,pages').eq('spy_offer_id', data.id).order('day', { ascending: false }).limit(60),
  ]);
  for (const r of [pages, ads, daily]) if (r.error) throw new Error(r.error.message);
  return { pages: pages.data as SpyLibraryPage[], ads: ads.data as SpyLibraryAd[], daily: daily.data as SpyLibraryDay[] };
});

// Transcreve o vídeo de um anúncio e guarda o texto nele.
export const transcribeSpyLibraryAd = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(v => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ data, context }) => {
  const s = context.supabase as any;
  const roles = await s.from('user_roles').select('role').eq('user_id', context.userId);
  if (roles.error) throw new Error(roles.error.message);
  if (!(roles.data as { role: string }[]).some(r => r.role === 'admin' || r.role === 'spy')) throw new Error('Só administradores e a equipe de SPY podem transcrever.');
  const ad = await s.from('spy_library_ads').select('id,library_ad_id,video_url,transcript').eq('id', data.id).single();
  if (ad.error) throw new Error(ad.error.message);
  if (ad.data.transcript) return { text: ad.data.transcript as string };
  const { transcribeLibraryAd } = await import('./library-transcript.server');
  const r = await transcribeLibraryAd(s, ad.data);
  if (r.motivo) throw new Error(r.motivo[0]!.toUpperCase() + r.motivo.slice(1) + '.');
  return { text: r.text };
});

// Resumo de cada oferta para os cards da Central de SPY: capa do anúncio de origem, tempo ativa, anúncios e alcance.
export type SpyOfferSummary = { cover_url: string; started_on: string | null; active_ads: number; total_reach: number; reach_per_day: number; new_ads: number; validated_ads: number; updated_at: string | null; late_pages: number; pages: number };
/** Anúncio com 5.000+ de alcance por dia ganha o rótulo VALIDADO. */
export const VALIDADO_POR_DIA = 5_000;
export const DIAS_ATRASO = 2;

// O banco devolve no máximo 1.000 linhas por pedido: busca em partes até o fim.
const PARTE = 1000;
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null; count?: number | null }>): Promise<{ data: T[]; error: { message: string } | null }> {
  const first = await page(0, PARTE - 1);
  if (first.error) return { data: [], error: first.error };
  const starts = Array.from({ length: Math.max(0, Math.ceil((first.count ?? 0) / PARTE) - 1) }, (_, i) => (i + 1) * PARTE);
  const rest = await Promise.all(starts.map(n => page(n, n + PARTE - 1)));
  return { data: [first, ...rest].flatMap(r => r.data ?? []), error: rest.find(r => r.error)?.error ?? null };
}

export const getSpyLibrarySummaries = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const s = context.supabase as any;
  const [ads, pages, offers] = await Promise.all([
    allRows((a, b) => s.from('spy_library_ads').select('spy_offer_id,is_origin,cover_url,started_on,ended_on,active,reach,created_at', { count: 'exact' }).order('id').range(a, b)),
    allRows((a, b) => s.from('spy_offer_pages').select('spy_offer_id,active_ads,updated_at', { count: 'exact' }).order('spy_offer_id').order('page_id').range(a, b)),
    s.from('spy_offers').select('id,ads_seen_at').limit(5000),
  ]);
  for (const r of [ads, pages, offers]) if (r.error) throw new Error(r.error.message);
  const seen: Record<string, string> = Object.fromEntries((offers.data as { id: string; ads_seen_at: string }[]).map(o => [o.id, o.ads_seen_at]));
  const now = Date.now();
  const days = (start: string | null, end: string | null) => start ? Math.max(1, Math.floor(((end ? new Date(end + 'T00:00:00').getTime() : now) - new Date(start + 'T00:00:00').getTime()) / 86_400_000)) : 1;
  type Acc = SpyOfferSummary & { _rank: number; _counted: number };
  const out: Record<string, Acc> = {};
  const get = (id: string) => (out[id] ??= { cover_url: '', started_on: null, active_ads: 0, total_reach: 0, reach_per_day: 0, new_ads: 0, validated_ads: 0, updated_at: null, late_pages: 0, pages: 0, _rank: -1, _counted: 0 });
  for (const a of ads.data as { spy_offer_id: string; is_origin: boolean; cover_url: string; started_on: string | null; ended_on: string | null; active: boolean; reach: number | null; created_at: string }[]) {
    const o = get(a.spy_offer_id);
    if (a.started_on && (!o.started_on || a.started_on < o.started_on)) o.started_on = a.started_on;
    o.total_reach += a.reach ?? 0;
    if (a.active) {
      o._counted += 1;
      const perDay = (a.reach ?? 0) / days(a.started_on, a.ended_on);
      o.reach_per_day += perDay;
      if (perDay >= VALIDADO_POR_DIA) o.validated_ads += 1;
    }
    const vist = seen[a.spy_offer_id];
    if (vist && a.created_at > vist) o.new_ads += 1;
    const rank = !a.cover_url ? -1 : a.is_origin ? 1e15 : (a.active ? 1e12 : 0) + (a.reach ?? 0);
    if (rank > o._rank) { o._rank = rank; o.cover_url = a.cover_url; }
  }
  const fromPages: Record<string, number> = {};
  for (const p of pages.data as { spy_offer_id: string; active_ads: number | null; updated_at: string }[]) fromPages[p.spy_offer_id] = (fromPages[p.spy_offer_id] ?? 0) + (p.active_ads ?? 0);
  const result: Record<string, SpyOfferSummary> = {};
  for (const [id, o] of Object.entries(out)) { const { _rank, _counted, ...rest } = o; result[id] = { ...rest, reach_per_day: Math.round(o.reach_per_day), active_ads: Math.max(_counted, fromPages[id] ?? 0) }; }
  for (const [id, n] of Object.entries(fromPages)) result[id] ??= { cover_url: '', started_on: null, active_ads: n, total_reach: 0, reach_per_day: 0, new_ads: 0, validated_ads: 0, updated_at: null, late_pages: 0, pages: 0 };
  // Última atualização da oferta e quantas páginas dela ficaram para trás (mais de 2 dias).
  for (const p of pages.data as { spy_offer_id: string; updated_at: string }[]) {
    const o = result[p.spy_offer_id]; if (!o) continue;
    o.pages += 1;
    if (!o.updated_at || p.updated_at > o.updated_at) o.updated_at = p.updated_at;
    if (now - new Date(p.updated_at).getTime() > DIAS_ATRASO * 86_400_000) o.late_pages += 1;
  }
  return result;
});

// Informações da oferta preenchidas pela IA (e o preço visto no funil).
export type SpyOfferInfo = { product_type: string; unique_mechanism: string; problem_mechanism: string; ai_description: string; ai_info_at: string | null; funnel_price: string };
export const getSpyOfferInfo = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).inputValidator(v => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ data, context }): Promise<SpyOfferInfo> => {
  const r = await (context.supabase as any).from('spy_offers').select('product_type,unique_mechanism,problem_mechanism,ai_description,ai_info_at,funnel_price').eq('id', data.id).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return r.data ?? { product_type: '', unique_mechanism: '', problem_mechanism: '', ai_description: '', ai_info_at: null, funnel_price: '' };
});
