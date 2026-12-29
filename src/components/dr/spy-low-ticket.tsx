// Spy da Biblioteca só de Low Ticket: buscar agora (Brasil/México), palavras básicas e inteligentes, filtros e histórico.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { FileText, LoaderCircle, Pause, Play, Plus, Save, Search, Sparkles, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { addLtKeywords, cancelLtRun, getLowTicket, ltKeywordAction, saveLtConfig, startLtRun } from '@/lib/low-ticket.functions';
import type { LtLog } from '@/lib/low-ticket.functions';
import type { LtConfig, LtKeyword } from '@/lib/low-ticket';
import { Modal, Empty, errorMessage } from './common';

type Pais = 'BR' | 'MX'; type Fonte = 'basica' | 'inteligente';
const PAIS: Record<string, string> = { BR: 'Brasil', MX: 'México' };
const FONTE: Record<string, string> = { basica: 'Básicas', inteligente: 'Inteligentes' };
const n = (v: number) => v.toLocaleString('pt-BR');
const usd = (v: number) => `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const flip = <T,>(list: T[], v: T) => list.includes(v) ? list.filter(x => x !== v) : [...list, v];
const pill = (on: boolean) => `rounded-full border px-3 py-1.5 text-xs font-medium ${on ? 'border-primary bg-primary/15 text-primary' : 'muted hover:text-foreground'}`;

function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: Record<string, string>; value: T[]; onChange: (v: T[]) => void }) {
  return <div className="flex flex-wrap items-center gap-1.5"><span className="muted w-20 text-xs">{label}</span>{Object.entries(options).map(([k, l]) => <button key={k} type="button" aria-pressed={value.includes(k as T)} className={pill(value.includes(k as T))} onClick={() => onChange(flip(value, k as T))}>{l}</button>)}</div>;
}

function ConfigForm({ config }: { config: LtConfig }) {
  const [f, setF] = useState(config); const [busy, setBusy] = useState(false); const save = useServerFn(saveLtConfig); const qc = useQueryClient();
  const num = (k: 'br_dias' | 'palavras_por_rodada' | 'intervalo_horas' | 'conferir_palavras' | 'br_alcance' | 'mx_dias' | 'mx_anuncios' | 'termos_por_busca' | 'max_anuncios' | 'gasto_dia_usd', label: string, step = 1) => <label className="grid gap-1 text-xs"><span className="muted">{label}</span><Input type="number" min="0" step={step} value={f[k]} onChange={e => setF({ ...f, [k]: Number(e.target.value) })} /></label>;
  return <form className="grid gap-4" onSubmit={async e => { e.preventDefault(); setBusy(true); try { await save({ data: f }); await qc.invalidateQueries({ queryKey: ['low-ticket'] }); toast.success('Filtros salvos'); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); } }}>
    <label className="flex items-center justify-between gap-3 rounded-xl border p-3"><span><span className="text-sm font-medium">Buscar sozinho 1 vez por dia</span><span className="muted block text-xs">O computador com o robô precisa estar ligado.</span></span><input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={f.diario} onChange={e => setF({ ...f, diario: e.target.checked })} /></label>
    <Choice<Pais> label="Países" options={PAIS} value={f.paises} onChange={paises => setF({ ...f, paises })} />
    <Choice<Fonte> label="Palavras" options={FONTE} value={f.fontes} onChange={fontes => setF({ ...f, fontes })} />
    <section className="grid gap-2 rounded-xl border p-3"><h3 className="text-sm font-semibold">Escala mínima no Brasil</h3><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{num('br_alcance', 'Alcance total da página')}{num('br_dias', 'Dias no ar para medir')}<label className="grid gap-1 text-xs"><span className="muted">Anúncios iniciados a partir de</span><Input type="date" required value={f.br_inicio} onChange={e => setF({ ...f, br_inicio: e.target.value })} /></label></div></section>
    <section className="grid gap-2 rounded-xl border p-3"><h3 className="text-sm font-semibold">Escala mínima no México</h3><div className="grid grid-cols-2 gap-3">{num('mx_dias', 'Dias ativo')}{num('mx_anuncios', 'Anúncios ativos na página')}</div></section>
    <section className="grid gap-2 rounded-xl border p-3"><h3 className="text-sm font-semibold">Tamanho e custo</h3><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{num('termos_por_busca', 'Palavras por dia')}{num('palavras_por_rodada', 'Palavras por rodada')}{num('intervalo_horas', 'Horas entre rodadas', 0.5)}{num('conferir_palavras', 'Primeiras palavras em conferência')}{num('max_anuncios', 'Anúncios lidos por palavra')}{num('gasto_dia_usd', 'Limite de IA por dia (US$)', 0.05)}</div></section>
    <div className="flex justify-end"><Button disabled={busy}><Save />{busy ? 'Salvando…' : 'Salvar filtros'}</Button></div>
  </form>;
}

function Keywords({ keywords }: { keywords: LtKeyword[] }) {
  const [country, setCountry] = useState<Pais>('BR'); const [source, setSource] = useState<Fonte>('basica'); const [text, setText] = useState(''); const [busy, setBusy] = useState(false);
  const add = useServerFn(addLtKeywords); const act = useServerFn(ltKeywordAction); const qc = useQueryClient();
  const list = keywords.filter(k => k.country === country && k.source === source).sort((a, b) => b.offers_found - a.offers_found || Number(b.active) - Number(a.active) || a.term.localeCompare(b.term));
  const run = async (id: string, action: 'ativar' | 'pausar' | 'excluir') => { try { await act({ data: { id, action } }); await qc.invalidateQueries({ queryKey: ['low-ticket'] }); } catch (e) { toast.error(errorMessage(e)); } };
  return <div className="grid gap-3">
    <div className="flex flex-wrap gap-1.5">{(['BR', 'MX'] as const).map(c => <button key={c} type="button" className={pill(country === c)} onClick={() => setCountry(c)}>{PAIS[c]}</button>)}<span className="mx-1 w-px bg-border" />{(['basica', 'inteligente'] as const).map(s => <button key={s} type="button" className={pill(source === s)} onClick={() => setSource(s)}>{FONTE[s]} · {keywords.filter(k => k.country === country && k.source === s).length}</button>)}</div>
    {source === 'basica' ? <form className="grid gap-2" onSubmit={async e => { e.preventDefault(); const terms = text.split(/[\n,;]/).map(t => t.trim()).filter(t => t.length >= 2); if (!terms.length) return; setBusy(true); try { const r = await add({ data: { country, terms } }); setText(''); await qc.invalidateQueries({ queryKey: ['low-ticket'] }); toast.success(r.added ? `${r.added} palavra${r.added === 1 ? '' : 's'} adicionada${r.added === 1 ? '' : 's'}` : 'Essas palavras já estavam na lista'); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); } }}>
      <Textarea aria-label="Novas palavras-chave" rows={2} value={text} onChange={e => setText(e.target.value)} placeholder="Separe por vírgula ou uma por linha. Não precisa escrever .api, o robô coloca." /><div className="flex justify-end"><Button size="sm" disabled={busy || !text.trim()}><Plus />Adicionar</Button></div></form>
      : <p className="muted text-xs">A IA cria estas palavras a partir das transcrições das ofertas de Low Ticket que você não recusou e dos anúncios bons que ela encontra.</p>}
    {!list.length ? <Empty title={source === 'inteligente' ? 'Nenhuma palavra inteligente ainda' : 'Nenhuma palavra nesta lista'} /> : <ul className="grid max-h-80 gap-1 overflow-y-auto">{list.map(k => <li key={k.id} className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${k.active ? '' : 'opacity-50'}`}>
      <span className="min-w-0 flex-1 truncate" title={k.note}>{k.term}{k.months.length > 0 && <span className="muted ml-2 text-xs">sazonal</span>}</span>
      <span className="muted shrink-0 text-xs tabular-nums">{k.searches ? `${k.offers_found} oferta${k.offers_found === 1 ? '' : 's'} em ${k.searches} busca${k.searches === 1 ? '' : 's'}` : 'ainda não usada'}</span>
      <Button size="icon" variant="ghost" title={k.active ? 'Pausar' : 'Ativar'} aria-label={`${k.active ? 'Pausar' : 'Ativar'} ${k.term}`} onClick={() => run(k.id, k.active ? 'pausar' : 'ativar')}>{k.active ? <Pause /> : <Play />}</Button>
      <Button size="icon" variant="ghost" title="Excluir" aria-label={`Excluir ${k.term}`} onClick={() => { if (window.confirm(`Excluir "${k.term}"?`)) void run(k.id, 'excluir'); }}><Trash2 /></Button>
    </li>)}</ul>}
  </div>;
}

const DECISAO: Record<string, string> = { low_ticket: 'Entrou', descartada: 'Não é digital', sem_escala: 'Sem escala', sem_dados: 'Falta medir', nova_demais: 'Nova demais, mede depois', ja_no_spy: 'Já estava na Central' };
/** Cada produto digital que apareceu em cada palavra e o que aconteceu com ele. */
function LogDetails({ log }: { log: LtLog[] }) {
  const rows = log.filter(l => l.details?.length).slice(0, 12);
  if (!rows.length) return null;
  return <div className="grid gap-1.5"><h3 className="text-sm font-semibold">O que aconteceu com cada produto</h3>{rows.map(l => <details key={l.id} className="rounded-lg border px-3 py-2 text-xs"><summary className="cursor-pointer font-medium">{l.term} · {PAIS[l.country]} <span className="muted">({l.details.length})</span></summary>
    <ul className="mt-2 grid gap-1.5">{l.details.map(d => <li key={d.page_id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5"><a className="min-w-0 flex-1 truncate font-medium underline-offset-2 hover:underline" target="_blank" rel="noreferrer" href={`https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&media_type=all&search_type=page&view_all_page_id=${d.page_id}`}>{d.produto || d.pagina}</a><span className="muted tabular-nums">{d.dias} dias · {d.anuncios} anúncios{d.alcance !== null && ` · ${n(d.alcance)} de alcance`}</span><span className="font-semibold">{DECISAO[d.decisao] ?? d.decisao}</span></li>)}</ul></details>)}</div>;
}

function Panel() {
  const get = useServerFn(getLowTicket); const start = useServerFn(startLtRun); const cancel = useServerFn(cancelLtRun); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['low-ticket'], queryFn: () => get(), refetchInterval: 15_000 });
  const [tab, setTab] = useState<'buscar' | 'palavras' | 'filtros'>('buscar'); const [paises, setPaises] = useState<Pais[]>(['BR', 'MX']); const [fontes, setFontes] = useState<Fonte[]>(['basica', 'inteligente']); const [busy, setBusy] = useState(false);
  if (q.isPending) return <Empty title="Carregando…" />;
  if (q.isError) return <Empty title="Não foi possível carregar" description={q.error.message} />;
  const { config, keywords, runs, log } = q.data; const running = runs.find(r => r.status === 'rodando');
  const spent = log.filter(l => Date.now() - Date.parse(l.created_at) < 86_400_000).reduce((s, l) => s + Number(l.cost_usd), 0);
  const act = async (fn: () => Promise<string>) => { setBusy(true); try { const m = await fn(); await qc.invalidateQueries({ queryKey: ['low-ticket'] }); toast.success(m); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } };
  return <div className="grid gap-4">
    <div className="flex flex-wrap gap-1.5">{([['buscar', 'Buscar'], ['palavras', `Palavras-chave · ${keywords.length}`], ['filtros', 'Filtros e automático']] as const).map(([k, l]) => <button key={k} type="button" className={pill(tab === k)} onClick={() => setTab(k)}>{l}</button>)}</div>
    {tab === 'filtros' ? <ConfigForm config={config} /> : tab === 'palavras' ? <Keywords keywords={keywords} /> : <>
      {running ? <section className="grid gap-2 rounded-xl border bg-primary/5 p-3"><div className="flex items-center gap-2 text-sm font-medium"><LoaderCircle size={16} className="animate-spin" />Buscando em {running.countries.map(c => PAIS[c]).join(' e ')}: {running.done} de {running.total} palavras<Button className="ml-auto" size="sm" variant="outline" disabled={busy} onClick={() => act(async () => { await cancel({ data: { id: running.id } }); return 'Busca cancelada'; })}><X />Cancelar</Button></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${running.total ? (running.done / running.total) * 100 : 0}%` }} /></div></section>
        : <section className="grid gap-3 rounded-xl border p-3"><Choice<Pais> label="Onde" options={PAIS} value={paises} onChange={setPaises} /><Choice<Fonte> label="Palavras" options={FONTE} value={fontes} onChange={setFontes} />
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="muted text-xs">Pesquisa “.api + palavra”. {config.diario ? 'Busca diária ligada.' : 'Busca diária desligada.'}</span><Button disabled={busy || !paises.length || !fontes.length} onClick={() => act(async () => { const r = await start({ data: { paises, fontes } }); return `Busca com ${r.total} palavras na fila do robô`; })}><Search />Buscar agora</Button></div></section>}
      <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Últimas palavras pesquisadas</h3><span className="muted text-xs">IA nas últimas 24 h: {usd(spent)} de {usd(config.gasto_dia_usd)}</span></div>
      {!log.length ? <Empty title="Nenhuma busca ainda" description="As ofertas encontradas entram na Central como Pendente, já na categoria Low Ticket." /> : <div className="table-wrap max-h-96 overflow-auto"><table><thead><tr><th>Palavra</th><th>Anúncios lidos</th><th>WhatsApp</th><th>Páginas novas</th><th>Low ticket</th><th>Com escala</th><th>Ofertas</th><th>IA</th></tr></thead><tbody>{log.map(l => <tr key={l.id} title={l.note}><td><span className="font-medium">{l.term}</span><span className="muted block text-xs">{PAIS[l.country]} · {when(l.created_at)}</span>{l.note && <span className="muted block max-w-52 truncate text-xs">{l.note}</span>}</td><td className="tabular-nums">{n(l.ads_seen)}{l.ads_total > l.ads_seen && <span className="muted"> de {n(l.ads_total)}</span>}</td><td className="tabular-nums">{n(l.ads_whatsapp)}</td><td className="tabular-nums">{n(l.pages_new)}</td><td className="tabular-nums">{n(l.pages_low_ticket)}</td><td className="tabular-nums">{n(l.pages_scaled)}</td><td className="font-semibold tabular-nums">{n(l.offers)}</td><td className="tabular-nums">{usd(Number(l.cost_usd))}</td></tr>)}</tbody></table></div>}
      <LogDetails log={log} />
      <p className="muted inline-flex items-start gap-1.5 text-xs"><Sparkles size={13} className="mt-0.5 shrink-0" />Páginas já avaliadas não gastam IA de novo. As que ainda não têm escala são medidas de novo a cada 5 dias, sem precisar pesquisar outra vez.</p>
    </>}
  </div>;
}

export function SpyLowTicketButton() {
  const [open, setOpen] = useState(false);
  return <><Button variant="outline" onClick={() => setOpen(true)}><FileText />Spy Low Ticket</Button><Modal open={open} onOpenChange={setOpen} title="Spy Low Ticket" description="Encontra na Biblioteca de Anúncios produtos digitais vendidos pelo WhatsApp.">{open && <Panel />}</Modal></>;
}
