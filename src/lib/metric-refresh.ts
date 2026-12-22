// Regras puras do botão "Atualizar" (sem servidor, para testar).
export type MetricRefresh = { id: string; status: 'aguardando' | 'processando' | 'concluida' | 'erro'; de: string; ate: string; error: string; created_at: string; finished_at: string | null };

/** Depois desse tempo sem resposta, o pedido é dado como perdido e o botão volta a funcionar. */
export const STALE_MINUTES = 30;
export const isOpen = (r?: Pick<MetricRefresh, 'status'> | null) => r?.status === 'aguardando' || r?.status === 'processando';
export const isStale = (r: Pick<MetricRefresh, 'status' | 'created_at'>, now = Date.now()) => isOpen(r) && now - Date.parse(r.created_at) > STALE_MINUTES * 60_000;

/** Dia no fuso do Brasil, que é o das contas de anúncio e da LEONA. */
export const brazilDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Refaz desde a véspera da última importação, porque aquele dia pode ter entrado incompleto. No máximo 30 dias. */
export function refreshRange(lastImport: string | null, now = new Date()): { de: string; ate: string } {
  const ate = brazilDay(now);
  const floor = addDays(ate, -29);
  const from = lastImport ? addDays(brazilDay(new Date(lastImport)), -1) : floor;
  return { de: from < floor ? floor : from > ate ? ate : from, ate };
}

/** A API devolve quanto 1 real vale em cada moeda; a importação usa quantos reais vale 1 unidade. */
export function toReais(rates: Record<string, unknown>, currencies: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of currencies) { const v = Number(rates[c]); if (c !== 'BRL' && Number.isFinite(v) && v > 0) out[c] = Number((1 / v).toFixed(6)); }
  return out;
}
