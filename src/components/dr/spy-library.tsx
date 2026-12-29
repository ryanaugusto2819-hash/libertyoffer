// Aba "Biblioteca" da oferta SPY: páginas, anúncios ativos com capa e vídeo (tocados direto da Meta) e histórico diário.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { CalendarClock, ChevronDown, ClipboardPlus, Copy, Download, FileText, ExternalLink, LoaderCircle, MessageCircle, Play, TrendingUp, Users, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { getSpyLibrary, transcribeSpyLibraryAd, VALIDADO_POR_DIA, type SpyAudience, type SpyLibraryAd } from '@/lib/spy-library.functions';
import { Button } from '@/components/ui/button';
import { DemandForm } from './demand-form';
import { useIsAdmin } from './workspace';
import { Empty, Modal, errorMessage } from './common';


export function daysRunning(ad: Pick<SpyLibraryAd, 'started_on' | 'ended_on'>): number | null {
  if (!ad.started_on) return null;
  const end = ad.ended_on ? new Date(ad.ended_on + 'T00:00:00').getTime() : Date.now();
  return Math.max(0, Math.floor((end - new Date(ad.started_on + 'T00:00:00').getTime()) / 86_400_000));
}

export function dailyReach(ad: Pick<SpyLibraryAd, 'reach' | 'started_on' | 'ended_on'>): number | null {
  if (ad.reach === null || ad.reach === undefined) return null;
  const d = daysRunning(ad);
  return Math.round(ad.reach / Math.max(1, d ?? 1));
}

// Estimativa de gasto: alcance ÷ 1.000 × CPM de referência (R$ 50). Fica abaixo do real, porque impressões ≥ alcance.
export const CPM_REFERENCIA = 50;
export const spendFromReach = (reach: number) => (reach / 1000) * CPM_REFERENCIA;
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: v >= 1000 ? 0 : 2 });

const fmtDay = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('pt-BR');

// A Meta não deixa o vídeo tocar direto em outro site; o LibertyOffer busca o arquivo e entrega para a tela.
async function fetchCreative(ad: SpyLibraryAd): Promise<Blob> {
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token;
  if (!token) throw new Error('Entre na sua conta.');
  const r = await fetch(`/api/spy-library-video/${ad.id}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { message?: string } | null)?.message || 'Não foi possível carregar o criativo.');
  return r.blob();
}

async function downloadCreative(ad: SpyLibraryAd) {
  const blob = await fetchCreative(ad);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `anuncio-${ad.library_ad_id}.${ad.video_url ? 'mp4' : 'jpg'}`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const num = (n: number) => n.toLocaleString('pt-BR');
const LOCAL_TIPO: Record<string, string> = { COUNTRY: 'país', REGION: 'estado', CITY: 'cidade', MUNICIPALITY: 'município', NEIGHBORHOOD: 'bairro', ZIP: 'CEP', SUBCITY: 'distrito' };

// Público do anúncio ("Transparência por localização" da Biblioteca): alcance, gênero, idade, regiões e alcance por idade.
function Audience({ aud }: { aud: SpyAudience }) {
  const [open, setOpen] = useState(false);
  const faixas = (aud.alcance_por_idade ?? []).map(f => ({ ...f, total: (f.homens ?? 0) + (f.mulheres ?? 0) + (f.outros ?? 0) }));
  const max = Math.max(1, ...faixas.map(f => f.total));
  const incl = (aud.locais ?? []).filter(l => !l.excluido); const excl = (aud.locais ?? []).filter(l => l.excluido);
  if (!aud.genero && !faixas.length && !incl.length) return null;
  const idade = aud.idade_min ? `${aud.idade_min}–${aud.idade_max ?? '65+'} anos` : '';
  const chip = 'rounded-full bg-muted px-2 py-0.5';
  return <div className="grid gap-2 text-xs">
    <div className="flex flex-wrap items-center gap-1.5">
      <Users size={13} className="muted" />
      {aud.genero && <span className={chip}>{aud.genero}</span>}
      {idade && <span className={chip}>{idade}</span>}
      {incl.slice(0, 2).map(l => <span key={l.nome} className={chip}>{l.nome}</span>)}
      {incl.length > 2 && <span className={`${chip} muted`}>+{incl.length - 2}</span>}
    </div>
    {(faixas.length > 0 || (aud.locais ?? []).length > 0) && <button type="button" className="inline-flex items-center gap-1 justify-self-start muted hover:text-foreground" onClick={() => setOpen(v => !v)}>
      <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />{open ? 'Esconder público' : 'Ver público por idade e regiões'}</button>}
    {open && <div className="grid gap-2 rounded-md border p-2">
      {faixas.length > 0 && <div className="grid gap-1">{faixas.map(f => <div key={f.faixa} className="grid grid-cols-[44px_1fr_auto] items-center gap-2">
        <span className="muted">{f.faixa}</span>
        <span className="h-2 rounded-full bg-muted overflow-hidden"><span className="block h-full rounded-full bg-primary" style={{ width: `${(f.total / max) * 100}%` }} /></span>
        <span className="tabular-nums" title={[f.mulheres !== null && `Mulheres ${num(f.mulheres)}`, f.homens !== null && `Homens ${num(f.homens)}`, f.outros !== null && `Outros ${num(f.outros)}`].filter(Boolean).join(' · ')}>{num(f.total)}</span>
      </div>)}</div>}
      {incl.length > 0 && <p><span className="muted">Incluiu:</span> {incl.map(l => `${l.nome}${LOCAL_TIPO[l.tipo] ? ` (${LOCAL_TIPO[l.tipo]})` : ''}`).join('; ')}</p>}
      {excl.length > 0 && <p><span className="muted">Excluiu:</span> {excl.map(l => l.nome).join('; ')}</p>}
    </div>}
  </div>;
}

// Transcrição do vídeo: cria na primeira vez, depois só abre o texto salvo.
function TranscriptButton({ ad }: { ad: SpyLibraryAd }) {
  const run = useServerFn(transcribeSpyLibraryAd); const qc = useQueryClient();
  const [text, setText] = useState(ad.transcript ?? ''); const [busy, setBusy] = useState(false); const [open, setOpen] = useState(false);
  const click = async () => {
    if (text) { setOpen(true); return; }
    setBusy(true);
    try { const r = await run({ data: { id: ad.id } }); setText(r.text); setOpen(true); void qc.invalidateQueries({ queryKey: ['spy-library'] }); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return <>
    <Button size="sm" variant={text ? 'secondary' : 'outline'} disabled={busy} onClick={click}>{busy ? <LoaderCircle className="animate-spin" /> : <FileText />}{busy ? 'Transcrevendo…' : text ? 'Ver transcrição' : 'Transcrever criativo'}</Button>
    <Modal open={open} onOpenChange={setOpen} title="Transcrição do criativo" description={`Anúncio ${ad.library_ad_id}`}>
      <p className="max-h-[55vh] overflow-y-auto whitespace-pre-wrap rounded-xl border bg-muted/40 p-4 text-sm leading-relaxed">{text}</p>
      <div className="mt-3 flex justify-end"><Button size="sm" onClick={async () => { try { await navigator.clipboard.writeText(text); toast.success('Transcrição copiada'); } catch { toast.error('Não foi possível copiar'); } }}><Copy />Copiar texto</Button></div>
    </Modal>
  </>;
}

// Cria uma demanda com este anúncio já anexado como referência (o vídeo é copiado, porque o link da Meta vence).
function DemandFromAd({ ad }: { ad: SpyLibraryAd }) {
  const [open, setOpen] = useState(false); const [loading, setLoading] = useState(false); const [reference, setReference] = useState<File[]>([]);
  const start = async () => {
    setOpen(true); if (reference.length || (!ad.video_url && !ad.cover_url)) return;
    setLoading(true);
    try { const blob = await fetchCreative(ad); setReference([new File([blob], `anuncio-${ad.library_ad_id}.${ad.video_url ? 'mp4' : 'jpg'}`, { type: blob.type || (ad.video_url ? 'video/mp4' : 'image/jpeg') })]); }
    catch (e) { toast.error(`Não consegui trazer o vídeo: ${errorMessage(e)}`); } finally { setLoading(false); }
  };
  return <><Button size="sm" onClick={start}><ClipboardPlus />Criar demanda</Button>
    {open && <DemandForm open setOpen={setOpen} preset={{ title: `Ref. ${ad.title || ad.library_ad_id}`.slice(0, 200), reference, loading, brief: { task: 'referencia', keep: ['estrutura', 'ritmo'], source: { library_ad_id: ad.library_ad_id, url: `https://www.facebook.com/ads/library/?id=${ad.library_ad_id}`, transcript: (ad.transcript ?? '').slice(0, 20_000), body: ad.body_text.slice(0, 10_000) } } }} />}</>;
}

function AdCard({ ad }: { ad: SpyLibraryAd }) {
  const [playing, setPlaying] = useState(''); const [loading, setLoading] = useState(false); const [playError, setPlayError] = useState(''); const [broken, setBroken] = useState(false);
  const play = async () => {
    if (!ad.video_url || loading) return;
    setLoading(true); setPlayError('');
    try { setPlaying(URL.createObjectURL(await fetchCreative(ad))); } catch (e) { setPlayError(errorMessage(e)); } finally { setLoading(false); }
  }; const [busy, setBusy] = useState(false); const [more, setMore] = useState(false);
  const admin = useIsAdmin(); const days = daysRunning(ad);
  const perDay = dailyReach(ad);
  const libraryLink = `https://www.facebook.com/ads/library/?id=${ad.library_ad_id}`;
  return <article style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 760px' }} className={`rounded-md border overflow-hidden grid ${ad.is_origin ? 'border-emerald-500' : ''}`}>
    <div className="relative bg-black aspect-[9/16] max-h-[420px] w-full">
      {playing
        ? <video src={playing} poster={ad.cover_url || undefined} controls autoPlay playsInline className="h-full w-full object-contain" />
        : ad.cover_url && !broken
          ? <button type="button" className="group h-full w-full" onClick={play} aria-label={ad.video_url ? 'Reproduzir vídeo' : 'Capa do anúncio'}>
              <img src={ad.cover_url} alt={`Capa do anúncio ${ad.library_ad_id}`} referrerPolicy="no-referrer" loading="lazy" className="h-full w-full object-cover" onError={() => setBroken(true)} />
              {ad.video_url && <span className="absolute inset-0 grid place-items-center"><span className="rounded-full bg-black/60 p-3 text-white group-hover:bg-black/80">{loading ? <LoaderCircle size={28} className="animate-spin" /> : <Play size={28} />}</span></span>}
              {playError && <span className="absolute inset-x-2 bottom-2 rounded bg-black/80 p-2 text-xs text-white">{playError}</span>}
            </button>
          : <div className="h-full w-full grid place-items-center p-4 text-center text-sm text-white/80">{broken ? 'O link da Meta venceu. Ele é renovado na próxima atualização diária.' : 'Sem capa ainda.'}</div>}
      {ad.is_origin && <span className="absolute left-2 top-2 rounded bg-emerald-600 px-2 py-0.5 text-xs text-white">Anúncio de origem</span>}
      {ad.active && perDay !== null && perDay >= VALIDADO_POR_DIA && <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-orange-500 px-2 py-0.5 text-[11px] font-bold text-white shadow-[0_0_14px_rgba(249,115,22,0.85)]"><span className="absolute inset-0 animate-ping rounded-full bg-orange-500/40" /><span className="relative">VALIDADO</span></span>}
    </div>
    <div className="p-3 grid gap-3 text-sm">
      {/* Números em destaque */}
      <div className="rounded-lg bg-muted/60 p-3 grid gap-2">
        <div>
          <p className="muted text-[11px] uppercase tracking-wide inline-flex items-center gap-1"><Users size={12} />Alcance</p>
          <p className="text-3xl font-bold leading-none tabular-nums mt-1">{ad.reach !== null ? num(ad.reach) : '—'}</p>
          <p className="muted text-[11px] mt-0.5">{ad.reach !== null ? 'pessoas alcançadas' : ad.impressions_text ? `${ad.impressions_text} impressões` : 'sem dado ainda'}</p>
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-border/60 pt-2">
          <div>
            <p className="muted text-[11px] uppercase tracking-wide inline-flex items-center gap-1"><CalendarClock size={12} />{ad.active ? 'Rodando há' : 'Rodou'}</p>
            <p className="text-lg font-bold leading-tight tabular-nums">{days ?? '—'} <span className="text-xs font-normal muted">{days === 1 ? 'dia' : 'dias'}</span></p>
          </div>
          <div>
            <p className="muted text-[11px] uppercase tracking-wide inline-flex items-center gap-1"><TrendingUp size={12} />Média por dia</p>
            <p className="text-lg font-bold leading-tight tabular-nums">{perDay !== null ? num(perDay) : '—'} <span className="text-xs font-normal muted">pessoas</span></p>
          </div>
        </div>
        <div className="flex items-end justify-between gap-2 border-t border-border/60 pt-2" title={`Estimativa: alcance ÷ 1.000 × R$ ${CPM_REFERENCIA} de CPM de referência`}>
          <div>
            <p className="muted text-[11px] uppercase tracking-wide inline-flex items-center gap-1"><Wallet size={12} />Gasto estimado</p>
            <p className="text-lg font-bold leading-tight tabular-nums">{ad.reach !== null ? brl(spendFromReach(ad.reach)) : '—'}</p>
          </div>
          <p className="muted text-[11px] text-right">{perDay !== null ? <>{brl(spendFromReach(perDay))}<span>/dia</span></> : ''}<br />CPM ref. R$ {CPM_REFERENCIA}</p>
        </div>
      </div>
      {/* Status */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${ad.active ? 'bg-emerald-500/15 text-emerald-500' : 'bg-muted muted'}`}><span className={`h-1.5 w-1.5 rounded-full ${ad.active ? 'bg-emerald-500' : 'bg-muted-foreground'}`} />{ad.active ? 'Ativo' : 'Parou'}</span>
        {ad.variations && ad.variations > 1 ? <span className="rounded-full bg-muted px-2 py-0.5">{ad.variations} variações</span> : null}
      </div>
      <p className="muted text-xs -mt-1">Início {ad.started_on ? fmtDay(ad.started_on) : '—'}{ad.ended_on ? ` · fim ${fmtDay(ad.ended_on)}` : ''}{ad.reach !== null && ad.impressions_text ? ` · ${ad.impressions_text} impressões` : ''}</p>
      <Audience aud={ad.demographics ?? {}} />
      {/* Texto do anúncio */}
      {ad.body_text && <div className="grid gap-1 border-t border-border/60 pt-2">
        <p className={`whitespace-pre-wrap break-words text-[13px] leading-snug ${more ? '' : 'line-clamp-3'}`}>{ad.body_text}</p>
        {ad.body_text.length > 120 && <button type="button" className="text-xs muted hover:text-foreground justify-self-start" onClick={() => setMore(v => !v)}>{more ? 'ver menos' : 'ver texto completo'}</button>}
      </div>}
      {(ad.cta_text || ad.title) && <div className="inline-flex items-center gap-1.5 justify-self-start rounded-md border px-2 py-1 text-xs">
        <MessageCircle size={13} className="text-emerald-500" />{ad.cta_text || 'Botão'}{ad.title ? <span className="muted">· {ad.title}</span> : null}
      </div>}
      {/* Ações */}
      {admin && <DemandFromAd ad={ad} />}
      {ad.video_url && <TranscriptButton ad={ad} />}
      <div className="grid grid-cols-[1fr_auto] gap-2">
        {(ad.video_url || ad.cover_url) ? <Button size="sm" variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { await downloadCreative(ad); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}>{busy ? <LoaderCircle className="animate-spin" /> : <Download />}Baixar criativo</Button> : <span />}
        <a href={libraryLink} target="_blank" rel="noreferrer" title="Ver na Biblioteca" className="inline-flex items-center justify-center gap-1 rounded-md border px-3 text-xs hover:bg-muted">Biblioteca<ExternalLink size={12} /></a>
      </div>
    </div>
  </article>;
}

function Kpi({ icon: Icon, label, value, sub, hero = false }: { icon: typeof Users; label: string; value: string; sub: string; hero?: boolean }) {
  return <div className={`relative overflow-hidden rounded-2xl border p-4 ${hero ? 'bg-gradient-to-br from-primary/20 via-primary/5 to-transparent border-primary/30' : 'bg-card'}`}>
    <div className="flex items-center justify-between"><p className="muted text-xs font-medium">{label}</p><span className={`grid h-7 w-7 place-items-center rounded-lg ${hero ? 'bg-primary/20 text-primary' : 'bg-muted muted'}`}><Icon size={14} /></span></div>
    <p className="mt-2 text-[28px] font-bold leading-none tracking-tight tabular-nums">{value}</p>
    <p className="muted mt-1.5 text-xs">{sub}</p>
  </div>;
}

function Card({ title, hint, children, className = '' }: { title: string; hint?: string | undefined; children: React.ReactNode; className?: string }) {
  return <section className={`rounded-2xl border bg-card p-4 grid gap-3 content-start ${className}`}>
    <div className="flex items-baseline justify-between gap-2"><h3 className="text-sm font-semibold">{title}</h3>{hint && <span className="muted text-[11px]">{hint}</span>}</div>
    {children}
  </section>;
}

// Barras verticais simples (uma série, uma cor); o valor aparece ao passar o mouse.
function Bars({ data }: { data: { label: string; value: number; tip: string }[] }) {
  const max = Math.max(1, ...data.map(d => d.value));
  return <div className="grid gap-1">
    <div className="flex h-28 items-end gap-1.5">{data.map(d => <div key={d.label} title={d.tip} className="group relative flex h-full flex-1 items-end">
      <div className="w-full rounded-t-[4px] bg-primary/80 group-hover:bg-primary transition-colors" style={{ height: `${Math.max(d.value ? 6 : 2, (d.value / max) * 100)}%`, opacity: d.value ? 1 : 0.25 }} />
      <span className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 rounded bg-foreground px-1.5 py-0.5 text-[10px] text-background opacity-0 group-hover:opacity-100 whitespace-nowrap">{d.tip}</span>
    </div>)}</div>
    <div className="flex gap-1.5">{data.map(d => <span key={d.label} className="muted flex-1 text-center text-[10px]">{d.label}</span>)}</div>
  </div>;
}

function Spark({ values, labels }: { values: number[]; labels: string[] }) {
  if (values.length < 2) return <p className="muted text-xs">O gráfico aparece a partir do 2º dia de atualização.</p>;
  const W = 300, H = 70, max = Math.max(...values), min = Math.min(...values), span = Math.max(1, max - min);
  const pts: [number, number][] = values.map((v, i) => [(i / (values.length - 1)) * W, H - 6 - ((v - min) / span) * (H - 12)]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return <svg viewBox={`0 0 ${W} ${H}`} className="h-20 w-full text-primary" preserveAspectRatio="none">
    <path d={`${line} L${W},${H} L0,${H} Z`} fill="currentColor" opacity="0.12" />
    <path d={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="3" fill="currentColor"><title>{`${labels[i]}: ${values[i]} anúncios ativos`}</title></circle>)}
  </svg>;
}

type SortKey = 'perDay' | 'reach' | 'oldest' | 'newest';
const SORTS: Record<SortKey, string> = { perDay: 'Maior média por dia', reach: 'Maior alcance', oldest: 'Rodando há mais tempo', newest: 'Mais novos' };

export function SpyLibraryPanel({ offerId }: { offerId: string }) {
  const get = useServerFn(getSpyLibrary);
  const q = useQuery({ queryKey: ['spy-library', offerId], queryFn: () => get({ data: { id: offerId } }) });
  const [onlyActive, setOnlyActive] = useState(true);
  const [sort, setSort] = useState<SortKey>('perDay');
  if (q.isPending) return <Empty title="Carregando dashboard…" />;
  if (q.isError) return <Empty title="Não foi possível carregar a Biblioteca" description={q.error.message} />;
  const { pages, ads, daily } = q.data;
  if (!pages.length && !ads.length) return <Empty title="Biblioteca ainda não encontrada" description="Quando a página do anunciante for achada, o dashboard e os anúncios aparecem aqui e são atualizados 1x por dia." />;

  const activeAds = ads.filter(a => a.active);
  const reachActive = activeAds.reduce((n, a) => n + (a.reach ?? 0), 0);
  const perDayActive = activeAds.reduce((n, a) => n + (dailyReach(a) ?? 0), 0);
  const ages = activeAds.map(a => daysRunning(a)).filter((d): d is number => d !== null);
  const oldest = ages.length ? Math.max(...ages) : null;
  const updated = ads.map(a => a.last_seen_at).filter(Boolean).sort().at(-1);

  // Lançamento de criativos: anúncios ativos por semana de início (últimas 8 semanas)
  const weeks = Array.from({ length: 8 }, (_, i) => 7 - i);
  const launches = weeks.map(w => {
    const n = ages.filter(d => Math.floor(d / 7) === w).length;
    const label = w === 0 ? 'esta' : `-${w}s`;
    return { label, value: n, tip: `${n} anúncio${n === 1 ? '' : 's'} ${w === 0 ? 'nesta semana' : `há ${w} semana${w === 1 ? '' : 's'}`}` };
  });

  // Público somado dos anúncios ativos
  const ageSum: Record<string, number> = {}; const genders: Record<string, number> = {}; const regions: Record<string, number> = {};
  let minAge = 99, maxAge = 0;
  for (const a of activeAds) {
    const d = a.demographics ?? {};
    for (const f of d.alcance_por_idade ?? []) ageSum[f.faixa] = (ageSum[f.faixa] ?? 0) + (f.homens ?? 0) + (f.mulheres ?? 0) + (f.outros ?? 0);
    if (d.genero) genders[d.genero] = (genders[d.genero] ?? 0) + (a.reach ?? 1);
    if (d.idade_min) { minAge = Math.min(minAge, d.idade_min); maxAge = Math.max(maxAge, d.idade_max ?? 65); }
    for (const l of (d.locais ?? []).filter(l => !l.excluido)) regions[l.nome] = (regions[l.nome] ?? 0) + 1;
  }
  const ageBars = Object.entries(ageSum).sort(([x], [y]) => (x === 'Unknown' ? 1 : 0) - (y === 'Unknown' ? 1 : 0) || x.localeCompare(y)).map(([k, value]) => { const label = k === 'Unknown' ? 'N/I' : k; return { label, value, tip: `${k === 'Unknown' ? 'Idade não informada' : label}: ${num(value)} pessoas` }; });
  const topGender = Object.entries(genders).sort((x, y) => y[1] - x[1])[0]?.[0];
  const topRegions = Object.entries(regions).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([n]) => n);

  const top = [...activeAds].filter(a => dailyReach(a) !== null).sort((a, b) => (dailyReach(b) ?? 0) - (dailyReach(a) ?? 0)).slice(0, 3);
  const dailyAsc = [...daily].reverse();

  const sorters: Record<SortKey, (a: SpyLibraryAd, b: SpyLibraryAd) => number> = {
    perDay: (a, b) => (dailyReach(b) ?? -1) - (dailyReach(a) ?? -1),
    reach: (a, b) => (b.reach ?? -1) - (a.reach ?? -1),
    oldest: (a, b) => (daysRunning(b) ?? -1) - (daysRunning(a) ?? -1),
    newest: (a, b) => (daysRunning(a) ?? 1e9) - (daysRunning(b) ?? 1e9),
  };
  const list = [...ads].filter(a => !onlyActive || a.active).sort((a, b) => Number(b.is_origin) - Number(a.is_origin) || sorters[sort](a, b));

  return <div className="grid gap-5">
    <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(165px,1fr))]">
      <Kpi hero icon={Users} label="Alcance dos anúncios ativos" value={reachActive ? num(reachActive) : '—'} sub="pessoas alcançadas" />
      <Kpi hero icon={TrendingUp} label="Média de alcance por dia" value={perDayActive ? num(perDayActive) : '—'} sub="pessoas/dia somando os ativos" />
      <Kpi icon={Wallet} label="Gasto estimado dos ativos" value={reachActive ? brl(spendFromReach(reachActive)) : '—'} sub={perDayActive ? `≈ ${brl(spendFromReach(perDayActive))}/dia · CPM ref. R$ ${CPM_REFERENCIA}` : `CPM de referência R$ ${CPM_REFERENCIA}`} />
      <Kpi icon={CalendarClock} label="Oferta ativa há" value={oldest !== null ? `${oldest}d` : '—'} sub="pelo anúncio ativo mais antigo" />
      <Kpi icon={Play} label="Anúncios ativos" value={String(activeAds.length)} sub={`${pages.length} página${pages.length === 1 ? '' : 's'} · ${ads.length} encontrados`} />
    </div>

    <div className="grid gap-3 lg:grid-cols-3">
      <Card title="Lançamento de criativos" hint="anúncios ativos por semana de início"><Bars data={launches} /></Card>
      <Card title="Público" hint={updated ? `atualizado ${new Date(updated).toLocaleDateString('pt-BR')}` : undefined}>
        <div className="flex flex-wrap gap-1.5 text-xs">
          {topGender && <span className="rounded-full bg-primary/15 text-primary px-2.5 py-1">{topGender}</span>}
          {maxAge > 0 && <span className="rounded-full bg-muted px-2.5 py-1">{minAge}–{maxAge} anos</span>}
          {topRegions.map(r => <span key={r} className="rounded-full bg-muted px-2.5 py-1">{r}</span>)}
        </div>
        {ageBars.length ? <Bars data={ageBars} /> : <p className="muted text-xs">Alcance por idade aparece depois da atualização diária.</p>}
      </Card>
      <Card title="Criativos que mais escalam" hint="média de alcance por dia">
        {!top.length ? <p className="muted text-xs">Sem dados de alcance ainda.</p> : <ul className="grid gap-2">{top.map((a, i) => <li key={a.id} className="flex items-center gap-3">
          <span className="muted w-4 text-xs">{i + 1}</span>
          {a.cover_url ? <img src={a.cover_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-12 w-9 rounded-md object-cover bg-muted" /> : <span className="h-12 w-9 rounded-md bg-muted" />}
          <div className="min-w-0 flex-1"><p className="text-sm font-semibold tabular-nums">{num(dailyReach(a) ?? 0)}<span className="muted text-xs font-normal">/dia</span></p>
            <p className="muted text-xs">{num(a.reach ?? 0)} pessoas · {daysRunning(a) ?? '—'} dias{a.is_origin ? ' · origem' : ''}</p></div>
        </li>)}</ul>}
      </Card>
    </div>

    <div className="grid gap-3 lg:grid-cols-[2fr_1fr]">
      <Card title="Anúncios ativos por dia" hint={dailyAsc.length ? `${dailyAsc.length} dia${dailyAsc.length === 1 ? '' : 's'} de histórico` : undefined}>
        <Spark values={dailyAsc.map(d => d.active_ads)} labels={dailyAsc.map(d => fmtDay(d.day))} />
      </Card>
      <Card title="Páginas do anunciante">
        <ul className="grid gap-2">{pages.map(p => <li key={p.page_id} className="flex items-center justify-between gap-2 text-sm">
          <span className="min-w-0 truncate font-medium">{p.page_name || p.page_id}</span>
          <a href={p.library_url || `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&view_all_page_id=${p.page_id}`} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs hover:bg-muted/70">{p.active_ads ?? '—'} ativos<ExternalLink size={11} /></a>
        </li>)}</ul>
      </Card>
    </div>

    <section className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Criativos <span className="muted text-sm font-normal">({list.length})</span></h2>
        <div className="flex items-center gap-2 text-sm">
          <select value={sort} onChange={e => setSort(e.target.value as SortKey)} className="rounded-lg border bg-card px-2.5 py-1.5 text-sm">{(Object.keys(SORTS) as SortKey[]).map(k => <option key={k} value={k}>{SORTS[k]}</option>)}</select>
          <label className="inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5"><input type="checkbox" checked={onlyActive} onChange={e => setOnlyActive(e.target.checked)} />Só ativos</label>
        </div>
      </div>
      {!list.length ? <p className="muted text-sm">Nenhum anúncio {onlyActive ? 'ativo ' : ''}encontrado.</p>
        : <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(230px,1fr))]">{list.map(a => <AdCard key={a.id} ad={a} />)}</div>}
      <p className="muted text-xs">Capas e vídeos tocam direto da Meta; os links são renovados na atualização diária.</p>
    </section>
  </div>;
}
