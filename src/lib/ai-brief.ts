// Briefing de cada criativo para a IA de edição (coluna demand_items.ai_brief).
import { z } from 'zod';

export const briefTasks = ['traduzir', 'referencia', 'gancho', 'bruto', 'variacoes'] as const;
export type BriefTask = (typeof briefTasks)[number];
export const TASKS: Record<BriefTask, { title: string; text: string }> = {
  referencia: { title: 'Criar a partir de uma referência', text: 'Um anúncio novo, seu, no estilo do vídeo' },
  traduzir: { title: 'Traduzir um anúncio', text: 'Narração, legenda e textos em outro idioma' },
  gancho: { title: 'Trocar o gancho', text: 'Nova abertura, mantendo o resto' },
  bruto: { title: 'Editar vídeo bruto', text: 'Cortes, legenda, música e ritmo' },
  variacoes: { title: 'Fazer variações', text: 'Várias versões do mesmo anúncio' },
};
export const KEEP = { estrutura: 'Estrutura', ritmo: 'Ritmo dos cortes', legenda: 'Estilo da legenda', gancho: 'Gancho', musica: 'Tipo de música' } as const;
export type KeepKey = keyof typeof KEEP;
export const VOICES = { nova: 'Narração nova', original: 'Manter o áudio', sem: 'Sem voz' } as const;
export const SCRIPTS = { ia: 'A IA escreve', meu: 'Já tenho o roteiro' } as const;

const text = (max: number) => z.string().trim().max(max).default('');
export const aiBriefSchema = z.object({
  task: z.enum(briefTasks).nullable().default(null),
  keep: z.array(z.enum(Object.keys(KEEP) as [KeepKey, ...KeepKey[]])).default([]),
  country: z.string().trim().max(60).default(''),
  price: text(200), guarantee: text(200), cta: text(300),
  script: z.enum(['ia', 'meu']).default('ia'), must: text(2000), avoid: text(2000),
  voice: z.enum(['nova', 'original', 'sem']).default('nova'), voice_name: text(120),
  duration: text(40), versions: z.number().int().min(1).max(20).default(1), captions: z.boolean().default(true),
  max_credits: z.number().int().min(0).max(100_000).nullable().default(null),
  source: z.object({ library_ad_id: z.string().max(40), url: z.string().max(500), transcript: z.string().max(20_000).default(''), body: z.string().max(10_000).default('') }).nullable().default(null),
});
export type AiBrief = z.output<typeof aiBriefSchema>;
export const emptyBrief = (): AiBrief => aiBriefSchema.parse({});
export const readBrief = (v: unknown): AiBrief => { const r = aiBriefSchema.safeParse(v ?? {}); return r.success ? r.data : emptyBrief(); };

export const languageOf = (country: string) => /m[eé]xico/i.test(country) ? 'Espanhol (México)' : /espanha/i.test(country) ? 'Espanhol (Espanha)' : 'Português';
const SYMBOL: Record<string, string> = { BRL: 'R$', MXN: 'MXN $', EUR: '€', USD: 'US$', ARS: 'ARS $', ZAR: 'R' };
/** Preço da oferta já com a moeda; vazio quando a oferta não tem preço. */
export const offerPrice = (o: { currency: string; sale_price: number | string }) => Number(o.sale_price) > 0 ? `${SYMBOL[o.currency] ?? o.currency} ${Number(o.sale_price).toLocaleString('pt-BR')}` : '';

/** O que falta para a IA conseguir começar (não impede salvar a demanda). */
export function briefMissing(b: AiBrief, has: { reference: boolean; material: boolean }): string[] {
  const out: string[] = [];
  if (!b.task) out.push('o que fazer');
  if (b.task === 'referencia' && !has.reference) out.push('o vídeo de referência');
  if (b.task === 'bruto' && !has.material) out.push('o vídeo para editar');
  if ((b.task === 'traduzir' || b.task === 'gancho' || b.task === 'variacoes') && !has.reference && !has.material) out.push('o vídeo do anúncio');
  if (!b.price) out.push('o preço');
  return out;
}
