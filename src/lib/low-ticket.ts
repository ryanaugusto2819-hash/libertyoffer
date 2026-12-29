// Regras do spy de Low Ticket (sem banco, para poder testar).
export const OPERATIONS = { low_ticket: 'Low Ticket', nutra: 'Nutracêuticos' } as const;
export type Operation = keyof typeof OPERATIONS;
/** Em Ofertas, a operação sai do tipo do produto: digital = Low Ticket, físico = Nutracêuticos. */
export const operationOfProduct = (type: string): Operation => type === 'physical' ? 'nutra' : 'low_ticket';

export type LtConfig = { diario: boolean; paises: ('BR' | 'MX')[]; fontes: ('basica' | 'inteligente')[]; termos_por_busca: number; max_anuncios: number; br_alcance: number; br_inicio: string; mx_dias: number; mx_anuncios: number; gasto_dia_usd: number };
export const LT_DEFAULT: LtConfig = { diario: false, paises: ['BR', 'MX'], fontes: ['basica', 'inteligente'], termos_por_busca: 12, max_anuncios: 1000, br_alcance: 30000, br_inicio: '2026-10-22', mx_dias: 3, mx_anuncios: 3, gasto_dia_usd: 0.5 };
export type LtKeyword = { id: string; term: string; country: 'BR' | 'MX'; source: 'basica' | 'inteligente'; months: number[]; active: boolean; note: string; searches: number; ads_seen: number; ads_whatsapp: number; pages_new: number; offers_found: number; last_search_at: string | null; created_at: string };

const DAY = 86_400_000;
/** Escolhe as palavras da rodada: 2/3 as que mais rendem ofertas, 1/3 novas ou há mais tempo sem busca.
 *  Palavra com 3+ buscas e nenhuma oferta descansa 14 dias; nenhuma repete em menos de 20 h na busca diária. */
export function pickKeywords(all: LtKeyword[], o: { paises: string[]; fontes: string[]; limite: number; now: Date; diaria: boolean }): LtKeyword[] {
  const month = o.now.getMonth() + 1; const age = (k: LtKeyword) => k.last_search_at ? o.now.getTime() - Date.parse(k.last_search_at) : Infinity;
  const ok = all.filter(k => k.active && o.paises.includes(k.country) && o.fontes.includes(k.source) && (!k.months.length || k.months.includes(month))
    && (!o.diaria || age(k) > 20 * 3_600_000) && !(k.searches >= 3 && !k.offers_found && age(k) < 14 * DAY));
  const out: LtKeyword[] = [];
  const countries = o.paises.filter(p => ok.some(k => k.country === p));
  countries.forEach((p, i) => {
    const quota = Math.floor(o.limite / countries.length) + (i < o.limite % countries.length ? 1 : 0);
    const list = ok.filter(k => k.country === p);
    const best = list.filter(k => k.offers_found > 0).sort((a, b) => b.offers_found / b.searches - a.offers_found / a.searches).slice(0, Math.ceil(quota * 2 / 3));
    // Sazonais primeiro entre as que ainda não foram usadas: a janela delas é curta.
    const rest = list.filter(k => !best.includes(k)).sort((a, b) => (age(b) === age(a) ? 0 : age(b) - age(a)) || b.months.length - a.months.length || a.searches - b.searches);
    out.push(...best, ...rest.slice(0, Math.max(0, quota - best.length)));
  });
  return out;
}
