// Biblioteca de Anúncios de uma oferta SPY: páginas, anúncios (com capa e vídeo da Meta) e histórico diário.
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export type SpyLibraryAd = {
  id: string; page_id: string; library_ad_id: string; title: string; snapshot_url: string; started_on: string | null; ended_on: string | null;
  active: boolean; is_origin: boolean; body_text: string; cta_text: string; link_url: string; display_format: string; platforms: string[];
  impressions_text: string; impressions_index: number | null; cover_url: string; video_url: string; variations: number | null; last_seen_at: string | null;
  reach: number | null; demographics: SpyAudience;
};
export type SpyAudience = { genero?: string; idade_min?: number | null; idade_max?: number | null; locais?: { nome: string; tipo: string; excluido: boolean }[]; alcance_por_idade?: { faixa: string; homens: number | null; mulheres: number | null; outros: number | null }[] };
export type SpyLibraryPage = { page_id: string; page_name: string; library_url: string; active_ads: number | null; currency: string; updated_at: string };
export type SpyLibraryDay = { day: string; active_ads: number; pages: number };

export const getSpyLibrary = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).inputValidator(v => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ data, context }) => {
  const s = context.supabase as any;  // tabelas novas, lidas sem tipo gerado
  const [pages, ads, daily] = await Promise.all([
    s.from('spy_offer_pages').select('page_id,page_name,library_url,active_ads,currency,updated_at').eq('spy_offer_id', data.id).order('active_ads', { ascending: false, nullsFirst: false }),
    s.from('spy_library_ads').select('id,page_id,library_ad_id,title,snapshot_url,started_on,ended_on,active,is_origin,body_text,cta_text,link_url,display_format,platforms,impressions_text,impressions_index,cover_url,video_url,variations,last_seen_at,reach,demographics').eq('spy_offer_id', data.id).order('started_on', { ascending: true, nullsFirst: false }).limit(500),
    s.from('spy_offer_daily').select('day,active_ads,pages').eq('spy_offer_id', data.id).order('day', { ascending: false }).limit(60),
  ]);
  for (const r of [pages, ads, daily]) if (r.error) throw new Error(r.error.message);
  return { pages: pages.data as SpyLibraryPage[], ads: ads.data as SpyLibraryAd[], daily: daily.data as SpyLibraryDay[] };
});
