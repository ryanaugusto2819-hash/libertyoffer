import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Link } from '@tanstack/react-router';
import { DollarSign, Eye, MousePointerClick, Percent, PlayCircle, Plus, ShoppingBag, Target, TrendingUp, Users, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { currencies, financialMetrics, markCovered } from '@/lib/operations-schemas';
import { changePeriod, chosenRange, inRange, mainCurrency, metricValue, percentMetrics, periods, type MetricKey, type Period, type PeriodChoice } from '@/lib/results';
import { useIsAdmin, useWorkspace } from './workspace';
import { useOperations } from './operations-data';
import { Empty, formatDate } from './common';
import { RefreshMetrics } from './refresh-metrics';

export const cards = [
  { key: 'spend', name: 'Gastos', label: 'Investido em anúncios', icon: DollarSign, tone: 'orange' },
  { key: 'revenue', name: 'Faturamento', label: 'Receita das vendas', icon: TrendingUp, tone: 'success' },
  { key: 'orders', name: 'Vendas', label: 'Pedidos no período', icon: ShoppingBag, tone: 'blue' },
  { key: 'conversion', name: 'Taxa de conversão', label: 'Vendas ÷ leads', icon: Target, tone: 'warning' },
  { key: 'cpl', name: 'CPL', label: 'Gasto ÷ leads', icon: Users, tone: 'orange' },
  { key: 'cpa', name: 'CPA', label: 'Gasto ÷ vendas', icon: Wallet, tone: 'blue' },
  { key: 'roi', name: 'ROI', label: 'Faturamento ÷ investimento', icon: Percent, tone: 'success' },
  { key: 'cpm', name: 'CPM', label: 'Custo por mil impressões', icon: Eye, tone: 'orange' },
  { key: 'hook', name: 'Hook Rate', label: 'Viram 3s ÷ impressões', icon: MousePointerClick, tone: 'blue' },
  { key: 'body', name: 'Body Rate', label: 'Viram 75% ÷ viram 3s', icon: PlayCircle, tone: 'success' },
] as const satisfies readonly { key: MetricKey; name: string; label: string; icon: unknown; tone: string }[];

export function ResultsFilters({ offer, setOffer, country, setCountry }: { offer: string; setOffer: (v: string) => void; country: string; setCountry: (v: string) => void }) {
  const w = useWorkspace();
  const offers = w.offers.filter((o) => (!o.archived || o.id === offer) && (!country || o.country === country));
  const countries = Array.from(new Set(w.offers.map((o) => o.country).filter(Boolean)));
  return <>
    <select aria-label="Filtrar por oferta" value={offer} onChange={(e) => setOffer(e.target.value)}>
      <option value="">Todas as ofertas</option>
      {offers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
    <select aria-label="Filtrar por país" value={country} onChange={(e) => { setCountry(e.target.value); if (offer && e.target.value && w.offers.find((o) => o.id === offer)?.country !== e.target.value) setOffer(''); }}>
      <option value="">Todos os países</option>
      {countries.map((c) => <option key={c}>{c}</option>)}
    </select>
  </>;
}

export function Results({ offer, setOffer, country, setCountry }: { offer: string; setOffer: (v: string) => void; country: string; setCountry: (v: string) => void }) {
  const w = useWorkspace();
  const admin = useIsAdmin();
  const allowed = admin || w.roles.some((r) => r.user_id === w.userId && r.role === 'traffic');
  const filters = <ResultsFilters {...{ offer, setOffer, country, setCountry }} />;
  const byOffer = { title: 'Por oferta', column: 'Oferta', of: (r: { offer_id: string }) => ({ id: r.offer_id, name: w.offers.find((o) => o.id === r.offer_id)?.name ?? 'Oferta' }), selected: offer, select: setOffer };
  return allowed ? <FinancialResults offer={offer} group={byOffer} country={country} filters={filters} admin={admin} /> : <div className="filterbar">{filters}</div>;
}

/** Escolha do período: opções prontas ou duas datas. */
export function PeriodFilter({ value, onChange }: { value: PeriodChoice; onChange: (v: PeriodChoice) => void }) {
  return <>
    <select aria-label="Período" value={value.period} onChange={(e) => onChange(changePeriod(value, e.target.value as Period))}>
      {periods.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
    </select>
    {value.period === 'custom' && <>
      <Input aria-label="Data inicial" className="w-36" type="date" value={value.from} max={value.to || undefined} onChange={(e) => onChange({ ...value, from: e.target.value })} />
      <Input aria-label="Data final" className="w-36" type="date" value={value.to} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} />
    </>}
  </>;
}

export type FinanceRow = NonNullable<ReturnType<typeof useOperations>['data']>['finance'][number];
type Detail = { text: string; code?: string };
type GroupItem = { id: string; name: string; details?: Detail[] };
type Group = { title: string; column: string; detailColumns?: string[]; of: (r: FinanceRow) => GroupItem; selected: string; select: (id: string) => void };
export function formatMetric(key: MetricKey, v: number | null, currency: string) {
  if (v === null) return '—';
  if (key === 'orders') return v.toLocaleString('pt-BR');
  if (key === 'roi') return `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}x`;
  return percentMetrics.has(key) ? `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%` : new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(v);
}

/** history: mostra a tabela dia a dia. match: filtra além da oferta e do país (ex.: um anúncio). */
export function FinancialResults({ offer, country = '', filters, admin, group, match, history = false, initialPeriod = '7d' }: { offer: string; country?: string; filters: React.ReactNode; admin: boolean; group: Group; match?: (r: FinanceRow) => boolean; history?: boolean; initialPeriod?: Period }) {
  const w = useWorkspace();
  const q = useOperations('finance');
  const [range, setRange] = useState<PeriodChoice>({ period: initialPeriod, from: '', to: '' });
  // A moeda escolhida vale só para a oferta atual: outra oferta pode vender em outra moeda.
  const [chosen, setChosen] = useState({ offer: '', currency: '' });
  const [metric, setMetric] = useState<MetricKey>('revenue');

  const { from, to } = chosenRange(range);
  const finance = q.data?.finance ?? [];
  const adsWithSpend = new Set(finance.filter((r) => r.source === 'meta').map((r) => r.external_id ?? ''));
  const scope = markCovered(finance, adsWithSpend).filter((r) => (offer ? r.offer_id === offer : !w.offers.find((o) => o.id === r.offer_id)?.archived) && (!country || w.offers.find((o) => o.id === r.offer_id)?.country === country) && (!match || match(r)));
  const rows = scope.filter((r) => inRange(r.date, { from, to }));
  const currency = (chosen.offer === offer && chosen.currency) || mainCurrency(rows.length ? rows : scope, w.offers.find((o) => o.id === offer)?.currency);
  const money = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(v);
  const num = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const show = (key: MetricKey, v: number | null) => formatMetric(key, v, currency);
  const totals = financialMetrics(rows, currency);
  const ignored = rows.length - totals.count;
  const uncovered = totals.orders - totals.knownOrders;
  const metaLeads = rows.reduce((n, r) => n + (r.source === 'meta' ? r.leads : 0), 0);
  const selected = cards.find((c) => c.key === metric)!;
  const days = Array.from(new Set(rows.map((r) => r.date))).sort().map((date) => ({ date, value: metricValue(rows.filter((r) => r.date === date), currency, metric) }));
  const groups = new Map<string, GroupItem & { rows: typeof rows }>();
  for (const r of rows) { const g = group.of(r); const found = groups.get(g.id); if (found) found.rows.push(r); else groups.set(g.id, { ...g, rows: [r] }); }
  const ranking = [...groups.values()]
    .sort((a, b) => (metricValue(b.rows, currency, metric) ?? -Infinity) - (metricValue(a.rows, currency, metric) ?? -Infinity) || 0);
  const extra = [['Leads', totals.leads.toLocaleString('pt-BR')], ['ROAS', totals.spend ? `${num(totals.roas)}x` : '—'], ['Impressões', totals.impressions.toLocaleString('pt-BR')], ['Investimento total', money(totals.investment)], ['Lucro estimado', money(totals.profit)]];

  return <section className="results" aria-label="Resultados">
    <div className="filterbar">
      {filters}
      <PeriodFilter value={range} onChange={setRange} />
      <select aria-label="Moeda" value={currency} onChange={(e) => setChosen({ offer, currency: e.target.value })}>{currencies.map((c) => <option key={c}>{c}</option>)}</select>
      <div className="ml-auto"><RefreshMetrics /></div>
    </div>

    {q.isError ? <Empty title="Não foi possível carregar os resultados" description={q.error.message} /> : <>
      <div className="metrics-grid results-grid">
        {cards.map((c) => <button type="button" key={c.key} className={`metric-card results-card ${metric === c.key ? 'is-active' : ''}`} aria-pressed={metric === c.key} onClick={() => setMetric(c.key)}>
          <div className="metric-top"><span>{c.name}</span><span className={`metric-icon ${c.tone}`}><c.icon size={18} /></span></div>
          <div className="results-value">{q.isPending ? '…' : show(c.key, metricValue(rows, currency, c.key))}</div>
          <div className="metric-bottom"><span className={`tiny-dot ${c.tone}`} />{c.label}</div>
        </button>)}
      </div>
      {ignored > 0 && <p className="results-note" role="status">{ignored} {ignored === 1 ? 'lançamento está em outra moeda e ficou' : 'lançamentos estão em outra moeda e ficaram'} fora da soma em {currency}.</p>}
      {uncovered > 0 && <p className="results-note" role="status">{uncovered} de {totals.orders} vendas vieram de anúncios sem gasto importado. Elas contam em vendas e faturamento, mas ficam fora de CPA, CPL, ROAS, lucro e ROI.</p>}
      {metaLeads > 0 && <p className="results-note" role="status">{metaLeads} leads são conversas contadas pela Meta. Os outros vêm da LEONA, com parte estimada quando a Meta não conta as conversas do número.</p>}
      {totals.count > 0 && <>
        <dl className="results-extra">{extra.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
        <div className="results-panels">
          <div className="results-panel"><h2>{selected.name} por dia</h2>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={days} margin={{ top: 12, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="date" tickFormatter={formatDate} tickLine={false} axisLine={false} minTickGap={18} tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} />
                <YAxis width={52} tickLine={false} axisLine={false} allowDecimals={metric !== 'orders'} tickFormatter={(v: number) => new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(v) + (percentMetrics.has(metric) ? '%' : metric === 'roi' ? 'x' : '')} tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} />
                <Tooltip cursor={{ fill: 'var(--muted)' }} labelFormatter={(v) => formatDate(String(v))} formatter={(v) => [show(metric, v === null || v === undefined ? null : Number(v)), selected.name]} contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 6, fontSize: 12 }} itemStyle={{ color: 'var(--foreground)' }} />
                <Bar dataKey="value" fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={42} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="results-panel"><h2>{group.title}</h2>
            <div className="table-wrap"><table><thead><tr><th>{group.column}</th>{group.detailColumns?.map((c) => <th key={c} className="results-detail">{c}</th>)}{cards.map((c) => <th key={c.key}>{c.key === 'conversion' ? 'Conversão' : c.name}</th>)}</tr></thead>
              <tbody>{ranking.map((o) => <tr key={o.id}><td><button type="button" className="results-offer" title={group.selected ? 'Ver tudo' : 'Ver só este'} onClick={() => group.select(group.selected ? '' : o.id)}>{o.name}</button></td>{group.detailColumns?.map((c, i) => { const d = o.details?.[i]; return <td key={c} className="results-detail">{d?.text || '—'}{d?.code && d.code !== d.text && <small>{d.code}</small>}</td>; })}{cards.map((c) => <td key={c.key}>{show(c.key, metricValue(o.rows, currency, c.key))}</td>)}</tr>)}</tbody></table></div>
          </div>
          {history && <div className="results-panel"><h2>Histórico por dia</h2>
            <div className="table-wrap"><table><thead><tr><th>Data</th>{cards.map((c) => <th key={c.key}>{c.key === 'conversion' ? 'Conversão' : c.name}</th>)}<th>Leads</th></tr></thead>
              <tbody>{[...days].reverse().map(({ date }) => { const day = rows.filter((r) => r.date === date); return <tr key={date}><td>{formatDate(date)}</td>{cards.map((c) => <td key={c.key}>{show(c.key, metricValue(day, currency, c.key))}</td>)}<td>{financialMetrics(day, currency).leads.toLocaleString('pt-BR')}</td></tr>; })}
                <tr className="results-total"><td>Total</td>{cards.map((c) => <td key={c.key}>{show(c.key, metricValue(rows, currency, c.key))}</td>)}<td>{totals.leads.toLocaleString('pt-BR')}</td></tr></tbody></table></div>
          </div>}
        </div>
      </>}
      {!q.isPending && !rows.length && <div className="results-empty"><div><strong>Nenhum resultado neste período</strong><p>{scope.length ? 'Escolha outro período para ver os resultados já lançados.' : 'Lance gastos, faturamento, vendas e leads para os indicadores aparecerem.'}</p></div>{admin && <Button size="sm" variant="outline" asChild><Link to="/performance"><Plus />Registrar resultados</Link></Button>}</div>}
    </>}
  </section>;
}
