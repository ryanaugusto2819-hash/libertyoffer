import { useEffect, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, ArrowUpRight, Archive, Pencil, Layers3, ExternalLink, Trash2, Flame, FlaskConical, Zap, Users, TrendingUp, CalendarClock, Megaphone, Wallet, LoaderCircle, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { deleteSpyOffer, saveSpyOffer, setSpyOfferStatus } from '@/lib/operations.functions';
import { reviewSpyOffer, markSpyOfferSeen } from '@/lib/spy-queue.functions';
import { spyOfferSchema, isSpyResearchOffer } from '@/lib/operations-schemas';
import { offerStatuses } from '@/lib/dr-schemas';
import { SpyLibraryPanel, daysRunning, CPM_REFERENCIA } from './spy-library';
import { SpyFunnelPanel } from './spy-funnel';
import { SpyCloneButton } from './spy-clone';
import { SpyOfferInfoPanel } from './spy-info';
import { SpyFilterButton } from './spy-filter';
import { SpyNichesButton } from './spy-niches';
import { SpyLowTicketButton } from './spy-low-ticket';
import { OperationBadge, OperationTabs, SourceBadge, SpyOperationControl, useOperationFilter, type OperationFilter } from './operation';
import { updatedLabel } from '@/lib/spy-updated';
import { SpyTagsButton } from './spy-tags';
import { readTags, resolveTags } from '@/lib/spy-tags';
import { getSpyLibrarySummaries, type SpyOfferSummary } from '@/lib/spy-library.functions';
import { refreshWorkspace } from '@/lib/workspace-refresh';
import { fileUrl } from '@/lib/dr.functions';
import { useWorkspace, useIsAdmin } from './workspace';
import { useOperations } from './operations-data';
import { PageHeader, Empty, Modal, Field, Status, errorMessage } from './common';
import { SpyAds } from './spy';
import { FilePanel } from './uploads';
import { SpyCoverGenerator, SpyCoverImage } from './spy-cover';
import { SpyQueueActions } from './spy-queue';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';

const blank = { name: '', product: '', niche: '', country: '', language: 'Português', library_url: '', sales_url: '', whatsapp_url: '', notes: '', archived: false };
type SpyOffer = typeof blank & { id?: string };
function useCanWrite() {
  const w = useWorkspace();
  return useIsAdmin() || w.roles.some(r => r.user_id === w.userId && r.role === 'spy');
}
function SpyStatusControl({offer}:{offer:NonNullable<ReturnType<typeof useOperations>['data']>['spyOffers'][number]}) {
  const canWrite=useCanWrite(); const save=useServerFn(setSpyOfferStatus); const qc=useQueryClient(); const navigate=useNavigate(); const [busy,setBusy]=useState(false);
  return <div className="flex flex-wrap items-center gap-2 mt-3"><Status value={offer.status}/>{canWrite && <select className="min-w-0 flex-1" aria-label={`Status de ${offer.name}`} value={offer.status} disabled={busy || !!offer.operational_offer_id} onChange={async e=>{
    const status=e.target.value as typeof offerStatuses[number];
    if(status==='Em teste'&&!window.confirm('Mover esta oferta para Ofertas com o status Em Teste? Os anúncios e anexos serão preservados.'))return;
    setBusy(true); try {const result=await save({data:{id:offer.id,status}}); await Promise.all([qc.invalidateQueries({queryKey:['operations','spy']}),result.offerId?refreshWorkspace(qc,'offers'):Promise.resolve()]); toast.success(result.offerId?'Oferta movida para Ofertas · Em Teste':'Status atualizado'); if(result.offerId)await navigate({to:'/ofertas/$id',params:{id:result.offerId}});}catch(error){toast.error(errorMessage(error));}finally{setBusy(false);}
  }}>{offerStatuses.map(status=><option key={status} value={status}>{status==='Em teste'?'Em Teste':status}</option>)}</select>}</div>;
}
const REVIEW: Record<string, [string, string]> = {
  pendente: ['Pendente', 'bg-sky-500/15 text-sky-400 border-sky-500/30'],
  aprovada: ['Monitorando', 'bg-primary text-primary-foreground border-primary'],
  reprovada: ['Recusada', 'bg-red-500/15 text-red-400 border-red-500/30'],
};
/** Status da oferta SPY: Pendente → Monitorando (aprovada). Recusar APAGA a oferta do sistema. */
function SpyReviewControl({ offer }: { offer: NonNullable<ReturnType<typeof useOperations>['data']>['spyOffers'][number] }) {
  const admin = useIsAdmin(); const review = useServerFn(reviewSpyOffer); const remove = useServerFn(deleteSpyOffer); const qc = useQueryClient(); const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const cur = (offer as any).review_status ?? 'aprovada';
  const [label, cls] = REVIEW[cur] ?? REVIEW['aprovada']!;
  if (!admin) return <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${cls}`}>{label}</span>;
  return <select aria-label={`Status de ${offer.name}`} disabled={busy} value={cur} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${cls}`} onChange={async e => {
    const v = e.target.value;
    setBusy(true);
    try {
      if (v === 'reprovada') {
        if (!window.confirm(`Recusar "${offer.name}"? A oferta será APAGADA do sistema (anúncios, Biblioteca, funil e arquivos).`)) return;
        await remove({ data: { id: offer.id, confirmation_name: offer.name } });
        toast.success('Oferta recusada e apagada');
        await qc.invalidateQueries({ queryKey: ['operations', 'spy'] });
        await navigate({ to: '/spy' });
        return;
      }
      await review({ data: { id: offer.id, decision: v as 'pendente' | 'aprovada' } });
      await qc.invalidateQueries({ queryKey: ['operations', 'spy'] });
      toast.success(v === 'aprovada' ? 'Oferta em monitoramento' : 'Oferta voltou para pendente');
    } catch (error) { toast.error(errorMessage(error)); } finally { setBusy(false); }
  }}>
    <option value="pendente">Pendente</option><option value="aprovada">Monitorando</option><option value="reprovada">{cur === 'reprovada' ? 'Recusada' : 'Recusar (apagar)'}</option>
  </select>;
}
/** Lixeira do card: exclui a oferta SPY do sistema (anúncios, Biblioteca, funil e arquivos). Só admin. */
function DeleteSpyOfferButton({ id, name }: { id: string; name: string }) {
  const admin = useIsAdmin(); const remove = useServerFn(deleteSpyOffer); const qc = useQueryClient(); const [busy, setBusy] = useState(false);
  if (!admin) return null;
  return <button type="button" title="Excluir oferta" aria-label={`Excluir ${name}`} disabled={busy} onClick={async () => {
    if (!window.confirm(`Excluir "${name}"?\n\nA oferta será apagada do sistema junto com os anúncios, a Biblioteca, o funil do WhatsApp e os arquivos. Não dá para desfazer.`)) return;
    setBusy(true);
    try { await remove({ data: { id, confirmation_name: name } }); await qc.invalidateQueries({ queryKey: ['operations', 'spy'] }); await qc.invalidateQueries({ queryKey: ['spy-library-summaries'] }); toast.success('Oferta excluída'); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-red-500/10 hover:text-red-500 disabled:opacity-50">
    {busy ? <LoaderCircle size={15} className="animate-spin" /> : <Trash2 size={15} />}
  </button>;
}
function SeenOnOpen({ id }: { id: string }) {
  const mark = useServerFn(markSpyOfferSeen); const qc = useQueryClient();
  useEffect(() => { mark({ data: { id } }).then(() => qc.invalidateQueries({ queryKey: ['spy-library-summaries'] })).catch(() => {}); }, [id]);
  return null;
}
function SpyOfferForm({ open, setOpen, offer }: { open: boolean; setOpen: (v: boolean) => void; offer?: SpyOffer }) {
  const [form, setForm] = useState<SpyOffer>(offer ?? blank);
  const [busy, setBusy] = useState(false);
  const save = useServerFn(saveSpyOffer);
  const qc = useQueryClient();
  const navigate = useNavigate();
  return <Modal open={open} onOpenChange={setOpen} title={offer ? 'Editar oferta SPY' : 'Nova oferta SPY'}>
    <form className="form-grid" onSubmit={async e => {
      e.preventDefault(); setBusy(true);
      try {
        const saved = await save({ data: spyOfferSchema.parse(form) });
        await qc.invalidateQueries({ queryKey: ['operations', 'spy'] });
        setOpen(false);
        toast.success(offer ? 'Oferta atualizada' : 'Oferta SPY cadastrada');
        if (!offer) await navigate({ to: '/spy/$id', params: { id: saved.id } });
      } catch (error) { toast.error(errorMessage(error)); } finally { setBusy(false); }
    }}>
      {(['name', 'product', 'niche', 'country', 'language', 'library_url', 'sales_url', 'whatsapp_url'] as const).map(key => <Field key={key} label={{ name: 'Nome da oferta *', product: 'Produto', niche: 'Nicho', country: 'País', language: 'Idioma', library_url: 'Biblioteca de anúncios', sales_url: 'Página de vendas', whatsapp_url: 'WhatsApp' }[key]}>
        <Input required={key === 'name'} maxLength={key === 'name' ? 160 : key.endsWith('url') ? 1000 : 200} type={key.endsWith('url') ? 'url' : 'text'} value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} />
      </Field>)}
      <Field label="Observações" wide><Textarea maxLength={5000} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></Field>
      <div className="form-footer"><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button><Button disabled={busy}>{busy ? 'Salvando…' : 'Salvar oferta'}</Button></div>
    </form>
  </Modal>;
}
export function ResearchCover({ file }: { file: ReturnType<typeof useWorkspace>['files'][number] | undefined }) {
  const getUrl = useServerFn(fileUrl);
  const q = useQuery({ queryKey: ['file-url', file?.id], enabled: !!file, queryFn: () => file ? getUrl({ data: { id: file.id, download: false } }) : Promise.resolve(null), staleTime: 480000 });
  if (q.data && file?.mime_type.startsWith('image')) return <img className="offer-image" src={q.data} alt="Anúncio da oferta pesquisada" />;
  if (q.data && file?.mime_type.startsWith('video')) return <video className="offer-image" src={q.data} muted preload="metadata" playsInline />;
  return <div className="offer-image empty-product"><Layers3 size={34} /><span>Pesquisa de oferta</span></div>;
}
// Card da Central: capa do anúncio de origem + tempo ativa, anúncios, alcance total e média por dia.
function SpyLibraryCover({ url, alt, fallback }: { url: string; alt: string; fallback: React.ReactNode }) {
  const [broken, setBroken] = useState(false);
  if (!url || broken) return <>{fallback}</>;
  return <img className="offer-image" src={url} alt={alt} referrerPolicy="no-referrer" loading="lazy" onError={() => setBroken(true)} />;
}
// Status automático pela Biblioteca: alcance total da oferta acima do limite = ESCALADA, abaixo = EM TESTE.
export const LIMITE_ESCALADA = 30_000;
function scaleStatus(sum: SpyOfferSummary | undefined): 'escalada' | 'teste' | null {
  if (!sum || sum.total_reach <= 0) return null;
  return sum.total_reach >= LIMITE_ESCALADA ? 'escalada' : 'teste';
}
/** Etiquetas da oferta: automáticas, com o que foi escolhido à mão por cima. */
function offerTags(o: any, sum: SpyOfferSummary | undefined) {
  return resolveTags(readTags(o.manual_tags), { scale: scaleStatus(sum), operation: o.operation ?? '', source: o.source ?? '', validatedAds: sum?.validated_ads ?? 0 });
}
function ScaleBadge({ status }: { status: 'escalada' | 'teste' | null }) {
  if (!status) return <span className="rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white/80">SEM DADOS</span>;
  return status === 'escalada'
    ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-1 text-[11px] font-bold tracking-wide text-white shadow"><Flame size={12} />ESCALADA</span>
    : <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-1 text-[11px] font-bold tracking-wide text-black shadow"><FlaskConical size={12} />EM TESTE</span>;
}
/** Quando a Biblioteca desta oferta foi lida pela última vez. Fica laranja se passou de 2 dias ou se alguma página ficou para trás. */
function UpdatedAt({ sum }: { sum: SpyOfferSummary | undefined }) {
  if (!sum) return null;
  const { text, days } = updatedLabel(sum.updated_at); const some = sum.late_pages > 0 && sum.late_pages < sum.pages;
  const late = days === null || days > 2 || sum.late_pages > 0;
  return <span title={sum.updated_at ? `Última leitura da Biblioteca: ${new Date(sum.updated_at).toLocaleString('pt-BR')}` : 'O robô ainda não leu a Biblioteca desta oferta'} className={`inline-flex items-center gap-1 text-xs ${late ? 'font-semibold text-amber-500' : 'muted'}`}><RefreshCw size={12} />{text}{some && ` · ${sum.late_pages} de ${sum.pages} páginas atrasada${sum.late_pages === 1 ? '' : 's'}`}</span>;
}
function SpyOfferStats({ sum }: { sum: SpyOfferSummary | undefined }) {
  const days = sum?.started_on ? daysRunning({ started_on: sum.started_on, ended_on: null }) : null;
  const perDay = sum && sum.total_reach > 0 ? Math.round(sum.total_reach / Math.max(1, days ?? 0)) : null;
  const n = (v: number) => v.toLocaleString('pt-BR');
  const items: [typeof Users, string, string, boolean][] = [
    [Users, 'Alcance total', sum && sum.total_reach > 0 ? n(sum.total_reach) : '—', true],
    [TrendingUp, 'Alcance/dia', perDay !== null ? n(perDay) : '—', true],
    [CalendarClock, 'Ativa há', days !== null ? `${days} ${days === 1 ? 'dia' : 'dias'}` : '—', false],
    [Megaphone, 'Anúncios ativos', sum ? n(sum.active_ads) : '—', false],
  ];
  return <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border">{items.map(([Icon, label, value, hero]) => <div key={label} className="bg-card px-3 py-2">
    <p className="muted inline-flex items-center gap-1 text-[10.5px] font-medium uppercase tracking-wide"><Icon size={11} />{label}</p>
    <p className={`font-bold leading-tight tabular-nums ${hero ? 'text-lg' : 'text-base'}`}>{value}</p>
  </div>)}</div>;
}
export function SpyOffers() {
  const q = useOperations('spy'); const w = useWorkspace(); const canWrite = useCanWrite(); const isAdmin = useIsAdmin();
  const [open, setOpen] = useState(false); const [search, setSearch] = useState(''); const [archived, setArchived] = useState(false); const [legacy, setLegacy] = useState(false); const [scale, setScale] = useState<'todas' | 'escalada' | 'teste'>('todas'); const [review, setReview] = useState<'ativas' | 'pendente' | 'aprovada' | 'reprovada'>('ativas'); const [sort, setSort] = useState<'reach' | 'perDay' | 'ads' | 'spend' | 'recent'>('recent');
  const [operation, setOperation] = useOperationFilter('spy');
  const inOperation = (o: any, k: OperationFilter) => k === 'todas' || (k === 'sem' ? !o.operation : o.operation === k);
  const listed = (q.data?.spyOffers ?? []).filter(o => isSpyResearchOffer(o) && (review === 'reprovada' ? o.archived : !o.archived) && (review === 'ativas' || review === 'reprovada' || (o as any).review_status === review) && `${o.name} ${o.product} ${o.niche} ${o.country}`.toLowerCase().includes(search.toLowerCase()));
  const offers = listed.filter(o => inOperation(o, operation));
  const reviewCount = (k: string) => (q.data?.spyOffers ?? []).filter(o => isSpyResearchOffer(o) && !o.archived && inOperation(o, operation) && (o as any).review_status === k).length;
  const ungrouped = q.data?.spy.filter(r => !r.spy_offer_id && !r.archived).length ?? 0;
  const getSummaries = useServerFn(getSpyLibrarySummaries);
  const summaries = useQuery({ queryKey: ['spy-library-summaries'], queryFn: () => getSummaries(), staleTime: 300_000 });
  const sv = (id: string) => summaries.data?.[id];
  const sorters = { reach: (id: string) => sv(id)?.total_reach ?? -1, perDay: (id: string) => sv(id)?.reach_per_day ?? -1, ads: (id: string) => sv(id)?.active_ads ?? -1, spend: (id: string) => sv(id)?.total_reach ?? -1 } as const;
  const shown = offers.filter(o => scale === 'todas' || offerTags(o, summaries.data?.[o.id]).scale === scale).sort((a, b) => sort === 'recent' ? (b.created_at ?? '').localeCompare(a.created_at ?? '') : sorters[sort](b.id) - sorters[sort](a.id));
  const count = (k: 'escalada' | 'teste') => offers.filter(o => offerTags(o, summaries.data?.[o.id]).scale === k).length;
  return <>
    <PageHeader eyebrow="PESQUISA" title="Central de SPY" actions={<>{canWrite && <SpyLowTicketButton />}{canWrite && <SpyNichesButton />}{isAdmin && <SpyFilterButton />}<SpyQueueActions canWrite={canWrite} isAdmin={isAdmin} />{canWrite && <Button onClick={() => setOpen(true)}><Plus />Nova oferta</Button>}</>} />
    <OperationTabs value={operation} onChange={setOperation} count={k => listed.filter(o => inOperation(o, k)).length} />
    <div className="filterbar"><div className="filter-search"><Search size={16} /><Input aria-label="Buscar ofertas SPY" placeholder="Buscar ofertas, produtos ou nichos…" value={search} onChange={e => setSearch(e.target.value)} /></div><div className="flex flex-wrap gap-1.5 text-xs">{([['ativas', 'Todas'], ['pendente', `Pendentes · ${reviewCount('pendente')}`], ['aprovada', `Monitorando · ${reviewCount('aprovada')}`], ['reprovada', 'Recusadas']] as const).map(([k, label]) => <button key={k} type="button" onClick={() => setReview(k)} className={`rounded-full border px-3 py-1.5 ${review === k ? 'border-primary bg-primary/15 text-primary' : 'muted hover:text-foreground'}`}>{label}</button>)}</div>
      <select aria-label="Ordenar ofertas" value={sort} onChange={e => setSort(e.target.value as typeof sort)} className="rounded-lg border bg-card px-3 py-1.5 text-sm"><option value="recent">Mais recentes</option><option value="reach">Mais alcance</option><option value="perDay">Mais alcance diário</option><option value="ads">Mais anúncios ativos</option><option value="spend">Maior gasto estimado</option></select>{ungrouped > 0 && <Button variant="outline" onClick={() => setLegacy(true)}>Anúncios não agrupados · {ungrouped}</Button>}</div>
    <div className="section-heading flex flex-wrap items-center justify-between gap-2"><span className="muted text-xs">{shown.length} ofertas pesquisadas</span><div className="flex gap-1.5 text-xs">{([["todas", `Todas · ${offers.length}`], ["escalada", `Válidas · ${count("escalada")}`], ["teste", `Em teste · ${count("teste")}`]] as const).map(([k, label]) => <button key={k} type="button" onClick={() => setScale(k)} className={`rounded-full border px-3 py-1 ${scale === k ? "border-primary bg-primary/15 text-primary" : "muted hover:text-foreground"}`}>{label}</button>)}</div></div>
    {q.isError ? <Empty title="Não foi possível carregar as ofertas" description={q.error.message} /> : q.isPending ? <Empty title="Carregando ofertas…" /> : !shown.length ? <Empty title="Nenhuma oferta encontrada" action={canWrite && <Button onClick={() => setOpen(true)}><Plus />Nova oferta</Button>} /> : <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(270px,1fr))]">{shown.map(o => {
      const ads = q.data?.spy.filter(r => r.spy_offer_id === o.id && !r.archived) ?? [];
      const generatedCover = w.files.filter(f => f.spy_offer_id === o.id && f.spy_section === 'cover' && f.mime_type.startsWith('image')).sort((a,b)=>b.created_at.localeCompare(a.created_at))[0];
      const fallbackCover = w.files.find(f => ads.some(r => r.id === f.spy_id) && (f.mime_type.startsWith('image') || f.mime_type.startsWith('video')));
      const sum = summaries.data?.[o.id];
      const fallback = generatedCover?<SpyCoverImage file={generatedCover} alt={`Capa de ${o.name}`}/>:<ResearchCover file={fallbackCover}/>;
      const tags = offerTags(o, sum);
      const spend = sum && sum.total_reach > 0 ? (sum.total_reach / 1000) * CPM_REFERENCIA : 0;
      const files = w.files.filter(f=>f.spy_offer_id===o.id&&f.spy_section!=='cover').length;
      return <div key={o.id} className="relative">
      {!!sum?.new_ads && <span title={`${sum.new_ads} anúncio${sum.new_ads === 1 ? '' : 's'} novo${sum.new_ads === 1 ? '' : 's'} desde a última vez que você abriu`} className="absolute -right-2 -top-2 z-10 grid h-6 min-w-6 place-items-center rounded-full bg-red-500 px-1.5 text-xs font-bold text-white shadow-lg ring-2 ring-background">{sum.new_ads > 99 ? '99+' : sum.new_ads}</span>}
      <article className="group overflow-hidden rounded-2xl border bg-card transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg">
        <Link to="/spy/$id" params={{id:o.id}} className="relative block aspect-[4/3] overflow-hidden bg-muted [&_img]:h-full [&_img]:w-full [&_img]:object-cover [&_img]:transition-transform group-hover:[&_img]:scale-[1.03]">
          <SpyLibraryCover url={sum?.cover_url ?? ''} alt={`Anúncio de origem de ${o.name}`} fallback={fallback}/>
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/0 to-black/30" />
          <div className="absolute left-3 top-3 flex flex-col items-start gap-1.5">{!tags.scaleHidden && <ScaleBadge status={tags.scale} />}<OperationBadge value={tags.operation} /><SourceBadge value={tags.source} overImage />
            {!!tags.validated && <span className="relative inline-flex items-center gap-1 rounded-full bg-orange-500 px-2.5 py-1 text-[11px] font-bold text-white shadow-[0_0_14px_rgba(249,115,22,0.85)]"><span className="absolute inset-0 animate-ping rounded-full bg-orange-500/50" /><Zap size={12} className="relative" /><span className="relative">{tags.validated}</span></span>}</div>
          <span className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-black/50 text-white group-hover:bg-primary"><ArrowUpRight size={15} /></span>
          <div className="absolute inset-x-3 bottom-3"><h3 className="truncate text-lg font-semibold text-white drop-shadow">{o.name}</h3>
            <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">{o.niche?<span className="rounded-full bg-primary px-2 py-0.5 font-medium text-primary-foreground">{o.niche}</span>:<span className="rounded-full bg-white/20 px-2 py-0.5 text-white">Sem nicho</span>}{o.country&&<span className="rounded-full bg-white/20 px-2 py-0.5 text-white">{o.country}</span>}{o.product&&<span className="rounded-full bg-white/20 px-2 py-0.5 text-white truncate max-w-[140px]">{o.product}</span>}</div></div>
        </Link>
        <div className="grid gap-3 p-3">
          <UpdatedAt sum={sum}/>
          <SpyOfferStats sum={sum}/>
          <div className="flex items-center justify-between gap-2 text-xs"><span className="muted inline-flex items-center gap-1"><Wallet size={12} />Gasto estimado</span><span className="font-semibold tabular-nums">{spend ? spend.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }) : '—'}</span></div>
          <div className="flex items-center gap-2 border-t pt-3"><div className="min-w-0 flex-1"><SpyReviewControl offer={o}/></div><span className="muted shrink-0 text-[11px]">{files} arquivo{files===1?'':'s'}</span>{canWrite && <SpyTagsButton offer={o as any} compact />}<DeleteSpyOfferButton id={o.id} name={o.name} /></div>
        </div>
      </article></div>;
    })}</div>}
    <SpyOfferForm open={open} setOpen={setOpen} />
    <Modal open={legacy} onOpenChange={setLegacy} title="Anúncios não agrupados"><SpyAds ungrouped /></Modal>
  </>;
}
export function SpyOfferDetail({ id }: { id: string }) {
  const getSummaries = useServerFn(getSpyLibrarySummaries); const summaries = useQuery({ queryKey: ['spy-library-summaries'], queryFn: () => getSummaries(), staleTime: 300_000 });
  const q = useOperations('spy'); const w = useWorkspace(); const canWrite = useCanWrite(); const admin = useIsAdmin(); const qc = useQueryClient(); const save = useServerFn(saveSpyOffer); const remove = useServerFn(deleteSpyOffer); const navigate = useNavigate(); const moveToOffers = useServerFn(setSpyOfferStatus);
  const [tab, setTab] = useState('Biblioteca'); const [edit, setEdit] = useState(false); const [busy, setBusy] = useState(false); const [deleteOpen,setDeleteOpen]=useState(false); const [confirmation,setConfirmation]=useState(''); const [deleting,setDeleting]=useState(false);
  const offer = q.data?.spyOffers.find(o => o.id === id);
  if (q.isPending) return <Empty title="Carregando oferta…" />;
  if (q.isError) return <Empty title="Não foi possível carregar a oferta" description={q.error.message} />;
  if (!offer) return <Empty title="Oferta SPY não encontrada" />;
  if (offer.operational_offer_id) return <Empty title="Oferta em operação" action={<Link to="/ofertas/$id" params={{id:offer.operational_offer_id}}>Abrir em Ofertas →</Link>}/>;
  const tabs = ['Biblioteca', 'Fluxo do WhatsApp', 'Informações', 'Entregáveis'];
  const cover = w.files.filter(f=>f.spy_offer_id===id&&f.spy_section==='cover'&&f.mime_type.startsWith('image')).sort((a,b)=>b.created_at.localeCompare(a.created_at))[0];
  return <>
    <Link to="/spy" className="back-link">← Central de SPY</Link>
    <PageHeader title={offer.name} subtitle={`${offer.country || '—'} · ${offer.language} · ${offer.niche || 'Sem nicho'}`} actions={canWrite && <><Button variant="outline" onClick={() => setEdit(true)}><Pencil />Editar</Button><Button variant="ghost" size="icon" title={offer.archived ? 'Restaurar oferta' : 'Arquivar oferta'} disabled={busy} onClick={async () => {
      if (!window.confirm(offer.archived ? 'Restaurar esta oferta SPY?' : 'Arquivar esta oferta SPY?')) return;
      setBusy(true); try { await save({ data: spyOfferSchema.parse({ ...offer, archived: !offer.archived }) }); await qc.invalidateQueries({ queryKey: ['operations', 'spy'] }); toast.success(offer.archived ? 'Oferta restaurada' : 'Oferta arquivada'); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
    }}><Archive /></Button>{admin&&<Button variant="ghost" size="icon" title="Excluir oferta SPY" aria-label="Excluir oferta SPY" onClick={()=>setDeleteOpen(true)}><Trash2/></Button>}</>} />
    <SeenOnOpen id={offer.id} />
    <div className="mb-4 flex flex-wrap items-center gap-2"><SpyReviewControl offer={offer}/><SourceBadge value={offerTags(offer, undefined).source} /><SpyOperationControl offer={offer} canWrite={canWrite}/><UpdatedAt sum={summaries.data?.[id]} />{canWrite && !offer.operational_offer_id && <Button size="sm" variant="outline" onClick={async () => {
      if (!window.confirm('Mover esta oferta para Ofertas com o status Em Teste? Os anúncios e anexos serão preservados.')) return;
      try { const r = await moveToOffers({ data: { id: offer.id, status: 'Em teste' } }); await qc.invalidateQueries({ queryKey: ['operations', 'spy'] }); if (r.offerId) { await refreshWorkspace(qc, 'offers'); await navigate({ to: '/ofertas/$id', params: { id: r.offerId } }); } } catch (e) { toast.error(errorMessage(e)); }
    }}><ArrowUpRight />Mover para Ofertas</Button>}{canWrite && <SpyTagsButton offer={offer as any} />}{canWrite && <SpyCloneButton offerId={offer.id} />}</div>
    <div className="tabs-bar">{tabs.map(t => <Button variant="ghost" key={t} className={tab === t ? 'tab-active' : ''} onClick={() => setTab(t)}>{t}</Button>)}</div>
    {tab === 'Informações' ? <SpyOfferInfoPanel offer={offer} canWrite={canWrite} cover={<SpyCoverGenerator offerId={id} offerName={offer.name} current={cover} canGenerate={canWrite} onSaved={()=>refreshWorkspace(qc,'files')}/>} /> : tab === 'Biblioteca' ? <SpyLibraryPanel offerId={id} /> : tab === 'Fluxo do WhatsApp' ? <><SpyFunnelPanel offerId={id} /><section className="settings-section"><h2>Arquivos do fluxo</h2><FilePanel key={tab} spy_offer_id={id} spy_section="whatsapp_flow" label={tab} editable={canWrite} /></section></> : <section className="settings-section"><h2>{tab}</h2><FilePanel key={tab} spy_offer_id={id} spy_section={tab === 'Fluxo do WhatsApp' ? 'whatsapp_flow' : 'deliverables'} label={tab} editable={canWrite} /></section>}
    <SpyOfferForm key={offer.id} open={edit} setOpen={setEdit} offer={offer} />
    <AlertDialog open={deleteOpen} onOpenChange={open=>{setDeleteOpen(open);if(!open)setConfirmation('');}}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Excluir oferta da Central de SPY?</AlertDialogTitle><AlertDialogDescription>Esta ação excluirá permanentemente a oferta pesquisada, os anúncios, as transcrições e todos os arquivos anexados. Digite <strong>{offer.name}</strong> para confirmar.</AlertDialogDescription></AlertDialogHeader><Input aria-label="Nome da oferta SPY para confirmar exclusão" value={confirmation} onChange={e=>setConfirmation(e.target.value)} placeholder={offer.name}/><AlertDialogFooter><AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={deleting||confirmation!==offer.name} onClick={async e=>{e.preventDefault();setDeleting(true);try{const result=await remove({data:{id,confirmation_name:confirmation}});await Promise.all([qc.invalidateQueries({queryKey:['operations','spy']}),refreshWorkspace(qc,'files')]);toast.success(result.storageCleanupPending?'Oferta excluída; alguns arquivos aguardam limpeza':'Oferta SPY excluída permanentemente');setDeleteOpen(false);await navigate({to:'/spy'});}catch(error){toast.error(errorMessage(error));}finally{setDeleting(false);}}}>{deleting?'Excluindo…':'Excluir permanentemente'}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </>;
}