// Pré-filtro da IA: critérios editáveis e log das decisões.
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export type SpyFilterLog = { id: string; spy_offer_id: string | null; offer_name: string; decision: string; category: string; reason: string; library_ad_id: string; analyzed: string; created_at: string };

export const getSpyFilter = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const s = context.supabase as any;
  const [cfg, log] = await Promise.all([
    s.from('spy_settings').select('value,updated_at').eq('key', 'filtro').maybeSingle(),
    s.from('spy_filter_log').select('*').order('created_at', { ascending: false }).limit(200),
  ]);
  if (cfg.error) throw new Error(cfg.error.message);
  if (log.error) throw new Error(log.error.message);
  const v = (cfg.data?.value ?? {}) as { ativo?: boolean; criterios?: string };
  return { ativo: v.ativo ?? false, criterios: v.criterios ?? '', updated_at: cfg.data?.updated_at ?? null, log: (log.data ?? []) as SpyFilterLog[] };
});

export const saveSpyFilter = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ ativo: z.boolean(), criterios: z.string().trim().min(20, 'Escreva os critérios').max(20000) }).parse(v))
  .handler(async ({ data, context }) => {
    const r = await (context.supabase as any).from('spy_settings').upsert({ key: 'filtro', value: data, updated_at: new Date().toISOString(), updated_by: context.userId }).select('key').single();
    if (r.error) throw new Error(r.error.message);
    return { ok: true };
  });
