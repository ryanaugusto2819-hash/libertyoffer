import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { ChevronDown, ExternalLink, History, ImagePlus, LoaderCircle, Megaphone, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { deleteFile, fileUrl } from '@/lib/dr.functions';
import { deleteOfferAd, saveOfferAd, setOfferAdStages } from '@/lib/operations.functions';
import { adStages, adStatuses, markCovered, metaStatus, offerAdSchema, toggleStage } from '@/lib/operations-schemas';
import { hookGroups } from '@/lib/ad-hooks';
import { importAdCovers } from '@/lib/ad-covers.functions';
import { chosenRange, inRange, mainCurrency, metricValue, type MetricKey, type PeriodChoice } from '@/lib/results';
import { refreshWorkspace } from '@/lib/workspace-refresh';
import { useIsAdmin, useWorkspace } from './workspace';
import { useOperations } from './operations-data';
import { Empty, Field, Modal, errorMessage } from './common';
import { uploadFile } from './uploads';
import { RefreshMetrics } from './refresh-metrics';
import { FinancialResults, formatMetric, PeriodFilter, type FinanceRow } from './results';

type Data = NonNullable<ReturnType<typeof useOperations>['data']>;
type OfferAd = Data['offerAds'][number];

/** De qual anúncio da oferta é cada lançamento. Sem cadastro, o próprio código da Meta identifica. */
function adOf(data: Data | undefined) {
  const links = new Map((data?.adLinks ?? []).map((l) => [l.ad_id, l]));
  const ads = new Map((data?.offerAds ?? []).map((a) => [a.id, a]));
  return (r: FinanceRow): { id: string; name: string } => {
    if (!r.external_id) return { id: 'manual', name: 'Lançamento manual' };
    if (r.external_id === 'sem-anuncio') return { id: 'sem-anuncio', name: 'Sem anúncio identificado' };
    const ad = ads.get(links.get(r.external_id)?.offer_ad_id ?? '');
    return ad ? { id: ad.id, name: ad.name } : { id: `meta:${r.external_id}`, name: `Anúncio …${r.external_id.slice(-6)}` };
  };
}

/** Anúncio novo chega da Meta só com o link da capa, que vence em alguns dias: guarda a imagem no sistema. */
function useMissingCovers(ads: OfferAd[] | undefined, admin: boolean) {
  const run = useServerFn(importAdCovers); const qc = useQueryClient(); const tried = useRef('');
  const pending = admin ? (ads ?? []).filter((a) => !a.cover_file_id && a.cover_source_url).map((a) => a.id).join() : '';
  useEffect(() => {
    if (!pending || tried.current === pending) return;
    tried.current = pending;
    void run().then((r) => r.saved ? qc.invalidateQueries({ queryKey: ['operations', 'finance'] }) : undefined).catch(() => undefined);
  }, [pending, run, qc]);
}

function useCanSee() { const w = useWorkspace(); const admin = useIsAdmin(); return admin || w.roles.some((r) => r.user_id === w.userId && r.role === 'traffic'); }

export function FileImage({ id, alt, className }: { id: string; alt: string; className: string }) {
  const url = useServerFn(fileUrl);
  const q = useQuery({ queryKey: ['file-url', id], queryFn: () => url({ data: { id, download: false } }), staleTime: 480000 });
  return q.data ? <img src={q.data} alt={alt} className={className} loading="lazy" /> : <div className={className} aria-hidden />;
}

const tones: Record<string, string> = { Validado: 'success', Testando: 'warning', Ativo: 'orange', Pausado: 'neutral' };
const plural: Record<string, string> = { Validado: 'Validados', Testando: 'Testando', Ativo: 'Ativos', Pausado: 'Pausados' };
const shown: { key: MetricKey; name: string; hint?: string }[] = [
  { key: 'spend', name: 'Gastos' }, { key: 'revenue', name: 'Faturamento', hint: 'Todas as vendas do anúncio no período' }, { key: 'profit', name: 'Lucro', hint: 'Faturamento − gasto em anúncios e custos lançados. Vendas de campanhas sem gasto importado ficam fora.' },
  { key: 'orders', name: 'Vendas' }, { key: 'ticket', name: 'Ticket médio', hint: 'Faturamento ÷ vendas' }, { key: 'cpa', name: 'CPA' },
  { key: 'roi', name: 'ROI' }, { key: 'cpl', name: 'CPL' }, { key: 'conversion', name: 'Conversão' },
  { key: 'cpm', name: 'CPM' }, { key: 'hook', name: 'Hook Rate' }, { key: 'body', name: 'Body Rate' },
];

export function OfferAds({ offerId, onHistory }: { offerId: string; onHistory: (adId: string) => void }) {
  const q = useOperations('finance');
  const w = useWorkspace();
  const admin = useIsAdmin();
  const allowed = useCanSee();
  const url = useServerFn(fileUrl); const setStage = useServerFn(setOfferAdStages); const qc = useQueryClient();
  const [filter, setFilter] = useState<string[]>([]); const [saving, setSaving] = useState('');
  const [range, setRange] = useState<PeriodChoice>({ period: 'all', from: '', to: '' });
  const [open, setOpen] = useState<string[]>([]);
  const [editing, setEditing] = useState<OfferAd | 'new' | null>(null);
  const [video, setVideo] = useState<{ url: string; name: string } | null>(null);
  useMissingCovers(q.data?.offerAds, admin);
  if (!allowed) return null;
  if (q.isError) return <Empty title="Não foi possível carregar os anúncios" description={q.error.message} />;
  const which = adOf(q.data);
  const finance = q.data?.finance ?? [];
  const rows = markCovered(finance, new Set(finance.filter((r) => r.source === 'meta').map((r) => r.external_id ?? ''))).filter((r) => r.offer_id === offerId);
  const dates = chosenRange(range);
  const inPeriod = rows.filter((r) => inRange(r.date, dates));
  const currency = mainCurrency(inPeriod.length ? inPeriod : rows, w.offers.find((o) => o.id === offerId)?.currency);
  const registered = (q.data?.offerAds ?? []).filter((a) => a.offer_id === offerId);
  const others = new Map<string, string>();
  for (const r of rows) { const a = which(r); if (a.id.startsWith('meta:')) others.set(a.id, a.name); }
  const all = [...registered.map((a) => ({ id: a.id, name: a.name, ad: a as OfferAd | null })), ...[...others].map(([id, name]) => ({ id, name, ad: null }))]
    .map((a) => ({ ...a, rows: inPeriod.filter((r) => which(r).id === a.id), links: (q.data?.adLinks ?? []).filter((l) => a.ad ? l.offer_ad_id === a.id : `meta:${l.ad_id}` === a.id) }))
    .map((a) => ({ ...a, statuses: adStatuses(a.ad?.stages ?? [], a.links) }));
  // Hooks do mesmo criativo viram um card só, com a soma; cada hook aparece ao abrir.
  const groups = hookGroups(all.filter((a) => a.ad)); const inGroup = new Set(groups.flatMap((g) => g.ads.map((a) => a.id)));
  const byResult = (a: { rows: typeof rows }, b: { rows: typeof rows }) => (metricValue(b.rows, currency, 'orders') ?? 0) - (metricValue(a.rows, currency, 'orders') ?? 0) || (metricValue(b.rows, currency, 'spend') ?? 0) - (metricValue(a.rows, currency, 'spend') ?? 0);
  const list = [...all.filter((a) => !inGroup.has(a.id)).map((a) => ({ ...a, hooks: [] as typeof all })), ...groups.map((g) => {
    const links = g.ads.flatMap((a) => a.links);
    return { id: g.id, name: g.name, ad: null, rows: g.ads.flatMap((a) => a.rows), links, statuses: adStatuses(g.ads.flatMap((a) => a.ad?.stages ?? []), links), hooks: g.ads };
  })].sort(byResult);
  const visible = list.filter((a) => filter.every((s) => a.statuses.includes(s)));
  async function change(id: string, stages: ReturnType<typeof toggleStage>) {
    setSaving(id);
    try { await setStage({ data: { id, stages } }); await qc.invalidateQueries({ queryKey: ['operations', 'finance'] }); toast.success('Status atualizado'); }
    catch (e) { toast.error(errorMessage(e)); } finally { setSaving(''); }
  }

  const metrics = (of: typeof rows) => <dl className="ad-metrics">{shown.map((m) => <div key={m.key} title={m.hint}><dt>{m.name}</dt><dd>{formatMetric(m.key, metricValue(of, currency, m.key), currency)}</dd></div>)}</dl>;
  const card = (a: (typeof all)[number]): ReactNode => {
    const live = a.links.filter((l) => l.status === 'ACTIVE').length; const meta = metaStatus(a.links);
    return <article className="ad-card" key={a.id}>
      <div className="ad-cover">{a.ad?.cover_file_id ? <FileImage id={a.ad.cover_file_id} alt={`Capa do anúncio ${a.name}`} className="ad-cover-image" /> : <Megaphone size={26} aria-hidden />}
        {a.ad?.video_file_id ? <button type="button" className="ad-play" aria-label={`Assistir ${a.name}`} onClick={async () => { try { setVideo({ url: await url({ data: { id: a.ad!.video_file_id!, download: false } }), name: a.name }); } catch (e) { toast.error(errorMessage(e)); } }}><Play size={18} /></button>
          : a.ad?.video_url ? <a className="ad-play" href={a.ad.video_url} target="_blank" rel="noreferrer" aria-label={`Abrir ${a.name} no Facebook`}><ExternalLink size={16} /></a> : null}
      </div>
      <div className="ad-body">
        <div className="ad-title"><h3>{a.name}</h3>{admin && a.ad && <Button size="icon" variant="ghost" title={`Editar ${a.name}`} onClick={() => setEditing(a.ad)}><Pencil /></Button>}</div>
        <p className="ad-meta"><span>{a.links.length} {a.links.length === 1 ? 'campanha' : 'campanhas'}{live > 0 && ` · ${live} rodando`}</span></p>
        <div className="ad-stages" role="group" aria-label={`Status de ${a.name}`}>{adStages.map((s) => {
          const on = a.statuses.includes(s); const fromMeta = (s === 'Ativo' || s === 'Pausado') && !!meta;
          if (fromMeta || !admin || !a.ad) return on ? <span key={s} className={`status status-${tones[s]}`} title={fromMeta ? 'Vem da Meta' : undefined}><span />{s}</span> : null;
          return <button type="button" key={s} aria-pressed={on} disabled={saving === a.id} className={on ? `status status-${tones[s]}` : 'status stage-off'} onClick={() => void change(a.ad!.id, toggleStage(a.ad!.stages, s))}><span />{s}</button>;
        })}</div>
        {metrics(a.rows)}
        <Button size="sm" variant="outline" onClick={() => onHistory(a.id)}><History />Ver histórico</Button>
      </div>
    </article>;
  };

  return <section className="mb-8">
    <div className="section-heading"><div><h2>Anúncios da oferta <span className="count-badge">{list.length}</span></h2><p>Resultados do período escolhido, somando as campanhas que usam cada anúncio.</p></div><div className="flex items-center gap-2 flex-wrap justify-end"><RefreshMetrics label="Atualizar todos os anúncios" />{admin && <Button size="sm" onClick={() => setEditing('new')}><Plus />Adicionar anúncio</Button>}</div></div>
    {list.length > 0 && <div className="ad-toolbar"><div className="ad-filters" role="group" aria-label="Filtrar por status"><button type="button" aria-pressed={!filter.length} className={filter.length ? '' : 'is-active'} onClick={() => setFilter([])}>Todos <span>{list.length}</span></button>{adStages.map((s) => { const on = filter.includes(s); return <button type="button" key={s} aria-pressed={on} className={on ? 'is-active' : ''} onClick={() => setFilter((now) => now.includes(s) ? now.filter((x) => x !== s) : [...now, s])}>{plural[s]} <span>{list.filter((a) => a.statuses.includes(s)).length}</span></button>; })}</div><div className="filterbar ad-period"><PeriodFilter value={range} onChange={setRange} /></div></div>}
    {q.isPending ? <p className="muted text-sm">Carregando anúncios…</p> : !list.length ? <Empty title="Nenhum anúncio nesta oferta" description="Os anúncios da Meta entram aqui na próxima atualização. Você também pode adicionar um." /> : !visible.length ? <p className="muted text-sm">Nenhum anúncio com {filter.length > 1 ? 'todos esses status' : 'este status'}.</p> : <div className="ads-grid">{visible.map((a) => {
      if (!a.hooks.length) return card(a);
      const on = open.includes(a.id); const cover = [...a.hooks].sort(byResult).find((h) => h.ad?.cover_file_id)?.ad?.cover_file_id; const live = a.hooks.filter((h) => h.links.some((l) => l.status === 'ACTIVE')).length;
      return <div className={`ad-group ${on ? 'is-open' : ''}`} key={a.id}>
        <article className="ad-card">
          <div className="ad-cover">{cover ? <FileImage id={cover} alt={`Capa do anúncio ${a.name}`} className="ad-cover-image" /> : <Megaphone size={26} aria-hidden />}</div>
          <div className="ad-body">
            <div className="ad-title"><h3>{a.name}</h3><span className="count-badge">{a.hooks.length} variações</span></div>
            <p className="ad-meta"><span>Soma de todos os hooks{live > 0 && ` · ${live} rodando`}</span></p>
            <div className="ad-stages">{a.statuses.map((s) => <span key={s} className={`status status-${tones[s]}`}><span />{s}</span>)}</div>
            {metrics(a.rows)}
            <div className="ad-actions"><Button size="sm" aria-expanded={on} onClick={() => setOpen((now) => on ? now.filter((x) => x !== a.id) : [...now, a.id])}><ChevronDown className={on ? 'rotate-180' : ''} />{on ? 'Fechar hooks' : 'Ver hooks'}</Button><Button size="sm" variant="outline" onClick={() => onHistory(a.id)}><History />Ver histórico</Button></div>
          </div>
        </article>
        {on && <div className="ads-grid" role="group" aria-label={`Hooks de ${a.name}`}>{a.hooks.map((h) => card(h))}</div>}
      </div>;
    })}</div>}
    {editing && <AdForm offerId={offerId} ad={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    <Modal open={!!video} onOpenChange={() => setVideo(null)} title={video?.name ?? 'Anúncio'}>{video && <video className="media-preview" src={video.url} controls autoPlay />}</Modal>
  </section>;
}

function AdForm({ offerId, ad, onClose }: { offerId: string; ad: OfferAd | null; onClose: () => void }) {
  const save = useServerFn(saveOfferAd); const remove = useServerFn(deleteOfferAd); const qc = useQueryClient();
  const [form, setForm] = useState({ name: ad?.name ?? '', video_url: ad?.video_url ?? '', notes: ad?.notes ?? '' });
  const [cover, setCover] = useState<File | null>(null); const [video, setVideo] = useState<File | null>(null); const [busy, setBusy] = useState(false);
  const done = async () => { await Promise.all([qc.invalidateQueries({ queryKey: ['operations', 'finance'] }), refreshWorkspace(qc, 'files')]); onClose(); };
  return <Modal open onOpenChange={(v) => { if (!v && !busy) onClose(); }} title={ad ? 'Editar anúncio' : 'Adicionar anúncio'}>
    <form className="form-grid" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true);
      try {
        const base = offerAdSchema.parse({ ...(ad ? { id: ad.id } : {}), offer_id: offerId, ...form });
        const id = (await save({ data: base })).id;
        if (cover || video) {
          const files: { cover_file_id?: string; video_file_id?: string } = {};
          if (cover) files.cover_file_id = (await uploadFile(cover, { offer_id: offerId }, 'ad')).id;
          if (video) files.video_file_id = (await uploadFile(video, { offer_id: offerId }, 'ad')).id;
          await save({ data: { ...base, id, ...files } });
        }
        toast.success('Anúncio salvo'); await done();
      } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
    }}>
      <Field label="Nome do anúncio *"><Input required maxLength={160} value={form.name} placeholder="Ex.: AD36" onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
      <Field label="Link do vídeo"><Input type="url" value={form.video_url} placeholder="https://" onChange={(e) => setForm({ ...form, video_url: e.target.value })} /></Field>
      <Field label={ad?.cover_file_id ? 'Trocar capa' : 'Capa (JPG, PNG ou WEBP)'}><Input type="file" accept=".jpg,.jpeg,.png,.webp" onChange={(e) => setCover(e.target.files?.[0] ?? null)} /></Field>
      <Field label={ad?.video_file_id ? 'Trocar vídeo' : 'Vídeo (MP4 ou MOV)'}><Input type="file" accept=".mp4,.mov" onChange={(e) => setVideo(e.target.files?.[0] ?? null)} /></Field>
      <div className="form-footer">{ad && <Button type="button" variant="ghost" disabled={busy} onClick={async () => { if (!window.confirm(`Remover o cadastro de "${ad.name}"? As métricas continuam na oferta.`)) return; setBusy(true); try { await remove({ data: { id: ad.id } }); toast.success('Anúncio removido'); await done(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}><Trash2 />Remover</Button>}<Button disabled={busy}>{busy ? 'Salvando…' : 'Salvar anúncio'}</Button></div>
    </form>
  </Modal>;
}

export function OfferHistory({ offerId, adId, setAdId }: { offerId: string; adId: string; setAdId: (id: string) => void }) {
  const q = useOperations('finance'); const admin = useIsAdmin(); const allowed = useCanSee();
  if (!allowed) return <Empty title="Acesso financeiro restrito" />;
  const which = adOf(q.data);
  const registered = (q.data?.offerAds ?? []).filter((a) => a.offer_id === offerId);
  const groups = hookGroups(registered); const groupOf = new Map(groups.flatMap((g) => g.ads.map((a) => [a.id, g] as const)));
  const opened = groups.find((g) => g.id === adId);
  /** Na lista geral os hooks aparecem somados; ao escolher o criativo, aparece um por um. */
  const creative = (r: FinanceRow) => { const a = which(r); const g = groupOf.get(a.id); return g ? { id: g.id, name: `${g.name} (${g.ads.length} variações)` } : a; };
  const options = new Map<string, string>([...registered.map((a) => [a.id, a.name] as const), ...groups.map((g) => [g.id, `${g.name} (todos os hooks)`] as const)]);
  for (const r of q.data?.finance ?? []) if (r.offer_id === offerId) { const a = which(r); options.set(a.id, a.name); }
  const links = new Map((q.data?.adLinks ?? []).map((l) => [l.ad_id, l]));
  // Com um anúncio escolhido, a comparação passa a ser entre as campanhas que usam esse anúncio.
  const accounts = new Map((q.data?.adAccounts ?? []).map((a) => [a.id, a]));
  const byCampaign = (r: FinanceRow) => {
    const link = links.get(r.external_id ?? ''); const ca = accounts.get(link?.account_id ?? '');
    return { id: r.external_id ?? 'manual', name: r.external_id ? link?.name || `Anúncio …${r.external_id.slice(-6)}` : 'Lançamento manual', details: ca ? [{ text: ca.name, code: ca.id }, { text: ca.bm_name, code: ca.bm_id }] : [] };
  };
  const filters = <select aria-label="Anúncio" value={adId} onChange={(e) => setAdId(e.target.value)}><option value="">Todos os anúncios</option>{[...options].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR', { numeric: true })).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>;
  return <FinancialResults offer={offerId} admin={admin} filters={filters} history initialPeriod="30d"
    {...(adId ? { match: (r: FinanceRow) => opened ? creative(r).id === adId : which(r).id === adId } : {})}
    group={opened ? { title: `Hooks de ${opened.name}`, column: 'Hook', of: which, selected: '', select: setAdId } : adId ? { title: 'Por campanha', column: 'Campanha', detailColumns: ['CA', 'BM'], of: byCampaign, selected: adId, select: () => setAdId('') } : { title: 'Por anúncio', column: 'Anúncio', of: creative, selected: '', select: setAdId }} />;
}

export function ProductPhotos({ offerId }: { offerId: string }) {
  const w = useWorkspace(); const admin = useIsAdmin(); const qc = useQueryClient(); const del = useServerFn(deleteFile);
  const input = useRef<HTMLInputElement>(null); const [busy, setBusy] = useState(false);
  const photos = w.files.filter((f) => f.offer_id === offerId && f.purpose === 'product' && f.mime_type.startsWith('image'));
  if (!admin && !photos.length) return <p className="muted text-sm">Nenhuma foto do produto.</p>;
  async function add(list: File[]) {
    setBusy(true);
    try { for (const f of list) await uploadFile(f, { offer_id: offerId }, 'product'); await refreshWorkspace(qc, 'files'); toast.success(list.length > 1 ? 'Fotos adicionadas' : 'Foto adicionada'); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); if (input.current) input.current.value = ''; }
  }
  return <div className="photo-grid">
    {photos.map((f) => <figure key={f.id}><FileImage id={f.id} alt={`Produto: ${f.name}`} className="photo-image" />{admin && <Button size="icon" variant="secondary" className="photo-remove" title={`Remover ${f.name}`} onClick={async () => { if (!window.confirm('Remover esta foto?')) return; try { await del({ data: { id: f.id } }); await refreshWorkspace(qc, 'files'); toast.success('Foto removida'); } catch (e) { toast.error(errorMessage(e)); } }}><Trash2 /></Button>}</figure>)}
    {admin && <button type="button" className="photo-add" disabled={busy} onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const l = Array.from(e.dataTransfer.files); if (l.length && !busy) void add(l); }}>{busy ? <LoaderCircle className="animate-spin" size={24} /> : <ImagePlus size={24} />}<span>{busy ? 'Enviando…' : photos.length ? 'Adicionar foto' : 'Adicionar foto do produto'}</span></button>}
    <input ref={input} type="file" multiple className="hidden" accept=".jpg,.jpeg,.png,.webp" onChange={(e) => { const l = Array.from(e.target.files ?? []); if (l.length) void add(l); }} />
  </div>;
}

/** Foto principal no topo da oferta. */
export function ProductThumb({ offerId, onAdd }: { offerId: string; onAdd: () => void }) {
  const w = useWorkspace(); const admin = useIsAdmin();
  const photo = w.files.find((f) => f.offer_id === offerId && f.purpose === 'product' && f.mime_type.startsWith('image'));
  if (photo) return <FileImage id={photo.id} alt="Foto do produto" className="offer-thumb" />;
  return admin ? <button type="button" className="offer-thumb offer-thumb-empty" onClick={onAdd}><ImagePlus size={20} /><span>Foto</span></button> : null;
}
