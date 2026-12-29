// Spy da Biblioteca só de Low Ticket: configuração, palavras-chave, buscas e categoria das ofertas SPY.
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { LT_DEFAULT, pickKeywords, type LtConfig, type LtKeyword } from './low-ticket';

export type LtRun = { id: string; origin: string; countries: string[]; sources: string[]; status: string; total: number; done: number; note: string; created_at: string; finished_at: string | null };
export type LtLog = { id: string; run_id: string | null; term: string; country: string; ads_total: number; ads_seen: number; ads_whatsapp: number; pages_new: number; pages_low_ticket: number; pages_scaled: number; offers: number; cost_usd: number; note: string; created_at: string; audited: boolean; details: LtDetail[] };
export type LtDetail = { produto: string; pagina: string; page_id: string; posicao: number; dias: number; anuncios: number; alcance: number | null; decisao: string; motivo: string };
const pais = z.enum(['BR', 'MX']); const fonte = z.enum(['basica', 'inteligente']);
const must = <T,>(r: { data: T; error: { message: string } | null }): NonNullable<T> => { if (r.error) throw new Error(r.error.message); return r.data as NonNullable<T>; };

export const getLowTicket = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const s = context.supabase as any;
  const [cfg, kw, runs, log] = await Promise.all([
    s.from('spy_settings').select('value').eq('key', 'low_ticket').maybeSingle(), s.from('lt_keywords').select('*').order('created_at').limit(1000),
    s.from('lt_runs').select('*').order('created_at', { ascending: false }).limit(10), s.from('lt_search_log').select('*').order('created_at', { ascending: false }).limit(60),
  ]);
  if (cfg.error) throw new Error(cfg.error.message);
  return { config: { ...LT_DEFAULT, ...(cfg.data?.value ?? {}) } as LtConfig, keywords: must(kw) as LtKeyword[], runs: must(runs) as LtRun[], log: must(log) as LtLog[] };
});

export const saveLtConfig = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({
    diario: z.boolean(), paises: z.array(pais).min(1, 'Escolha pelo menos um país'), fontes: z.array(fonte).min(1, 'Escolha pelo menos um tipo de palavra'),
    termos_por_busca: z.coerce.number().int().min(1).max(60), max_anuncios: z.coerce.number().int().min(30).max(3000), br_alcance: z.coerce.number().int().min(0), br_inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    mx_dias: z.coerce.number().int().min(0).max(365), mx_anuncios: z.coerce.number().int().min(1).max(500), gasto_dia_usd: z.coerce.number().min(0).max(50),
    br_dias: z.coerce.number().int().min(0).max(90), palavras_por_rodada: z.coerce.number().int().min(1).max(60), intervalo_horas: z.coerce.number().min(0).max(24), conferir_palavras: z.coerce.number().int().min(0).max(100),
  }).parse(v))
  .handler(async ({ data, context }) => {
    must(await (context.supabase as any).from('spy_settings').upsert({ key: 'low_ticket', value: data, updated_at: new Date().toISOString(), updated_by: context.userId }).select('key').single());
    return { ok: true };
  });

export const addLtKeywords = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ country: pais, terms: z.array(z.string().trim().min(2).max(80)).min(1).max(200) }).parse(v))
  .handler(async ({ data, context }) => {
    const s = context.supabase as any;
    const has = new Set((must(await s.from('lt_keywords').select('term').eq('country', data.country)) as { term: string }[]).map(x => x.term.toLowerCase()));
    const rows: { term: string; country: string }[] = [];
    for (const t of data.terms) if (!has.has(t.toLowerCase())) { has.add(t.toLowerCase()); rows.push({ term: t, country: data.country }); }
    if (rows.length) must(await s.from('lt_keywords').insert(rows).select('id'));
    return { added: rows.length };
  });

export const ltKeywordAction = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ id: z.string().uuid(), action: z.enum(['ativar', 'pausar', 'excluir']) }).parse(v))
  .handler(async ({ data, context }) => {
    const q = (context.supabase as any).from('lt_keywords');
    must(await (data.action === 'excluir' ? q.delete() : q.update({ active: data.action === 'ativar' })).eq('id', data.id).select('id').single());
    return { ok: true };
  });

export const startLtRun = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ paises: z.array(pais).min(1), fontes: z.array(fonte).min(1), ids: z.array(z.string().uuid()).max(60).optional() }).parse(v))
  .handler(async ({ data, context }) => {
    const s = context.supabase as any;
    const [cfg, kw] = await Promise.all([s.from('spy_settings').select('value').eq('key', 'low_ticket').maybeSingle(), s.from('lt_keywords').select('*').limit(1000)]);
    const all = must(kw) as LtKeyword[];
    const queue = (data.ids?.length ? all.filter(k => data.ids!.includes(k.id)) : pickKeywords(all, { paises: data.paises, fontes: data.fontes, limite: { ...LT_DEFAULT, ...(cfg.data?.value ?? {}) }.termos_por_busca, now: new Date(), diaria: false })).map(k => k.id);
    if (!queue.length) throw new Error('Nenhuma palavra disponível com essa escolha. Adicione palavras ou marque outro tipo.');
    const r = await s.from('lt_runs').insert({ origin: 'manual', countries: data.paises, sources: data.fontes, queue, total: queue.length }).select('id').single();
    if (r.error) throw new Error(r.error.code === '23505' ? 'Já existe uma busca rodando. Espere terminar ou cancele.' : r.error.message);
    return { total: queue.length };
  });

export const cancelLtRun = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ id: z.string().uuid() }).parse(v))
  .handler(async ({ data, context }) => {
    must(await (context.supabase as any).from('lt_runs').update({ status: 'cancelada', finished_at: new Date().toISOString() }).eq('id', data.id).eq('status', 'rodando').select('id'));
    return { ok: true };
  });

/** Categoria escolhida à mão: a IA não mexe mais. Vazio = devolve para a IA decidir de novo. */
export const setSpyOperation = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ id: z.string().uuid(), operation: z.enum(['', 'low_ticket', 'nutra']) }).parse(v))
  .handler(async ({ data, context }) => {
    must(await (context.supabase as any).from('spy_offers').update({ operation: data.operation, operation_by: data.operation ? 'manual' : '', operation_reason: '', operation_basis: '', operation_at: new Date().toISOString() }).eq('id', data.id).select('id').single());
    return { ok: true };
  });
