// Aba "Biblioteca" da oferta SPY: páginas, anúncios ativos com capa e vídeo (tocados direto da Meta) e histórico diário.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { CalendarClock, ChevronDown, Download, ExternalLink, LoaderCircle, MessageCircle, Play, TrendingUp, Users } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { getSpyLibrary, type SpyAudience, type SpyLibraryAd } from '@/lib/spy-library.functions';
import { Button } from '@/components/ui/button';
import { Empty, errorMessage } from './common';

const PLATFORM: Record<string, string> = { FACEBOOK: 'Facebook', INSTAGRAM: 'Instagram', MESSENGER: 'Messenger', AUDIENCE_NETWORK: 'Audience Network', THREADS: 'Threads', WHATSAPP: 'WhatsApp' };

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

function AdCard({ ad }: { ad: SpyLibraryAd }) {
  const [playing, setPlaying] = useState(''); const [loading, setLoading] = useState(false); const [playError, setPlayError] = useState(''); const [broken, setBroken] = useState(false);
  const play = async () => {
    if (!ad.video_url || loading) return;
    setLoading(true); setPlayError('');
    try { setPlaying(URL.createObjectURL(await fetchCreative(ad))); } catch (e) { setPlayError(errorMessage(e)); } finally { setLoading(false); }
  }; const [busy, setBusy] = useState(false); const [more, setMore] = useState(false);
  const days = daysRunning(ad);
  const perDay = dailyReach(ad);
  const libraryLink = `https://www.facebook.com/ads/library/?id=${ad.library_ad_id}`;
  return <article className={`rounded-md border overflow-hidden grid ${ad.is_origin ? 'border-emerald-500' : ''}`}>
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
      </div>
      {/* Status e onde roda */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${ad.active ? 'bg-emerald-500/15 text-emerald-500' : 'bg-muted muted'}`}><span className={`h-1.5 w-1.5 rounded-full ${ad.active ? 'bg-emerald-500' : 'bg-muted-foreground'}`} />{ad.active ? 'Ativo' : 'Parou'}</span>
        {ad.platforms.map(p => <span key={p} className="rounded-full bg-muted px-2 py-0.5">{PLATFORM[p] ?? p}</span>)}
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
      <div className="grid grid-cols-[1fr_auto] gap-2">
        {(ad.video_url || ad.cover_url) ? <Button size="sm" variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { await downloadCreative(ad); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}>{busy ? <LoaderCircle className="animate-spin" /> : <Download />}Baixar criativo</Button> : <span />}
        <a href={libraryLink} target="_blank" rel="noreferrer" title="Ver na Biblioteca" className="inline-flex items-center justify-center gap-1 rounded-md border px-3 text-xs hover:bg-muted">Biblioteca<ExternalLink size={12} /></a>
      </div>
    </div>
  </article>;
}

export function SpyLibraryPanel({ offerId }: { offerId: string }) {
  const get = useServerFn(getSpyLibrary);
  const q = useQuery({ queryKey: ['spy-library', offerId], queryFn: () => get({ data: { id: offerId } }) });
  const [onlyActive, setOnlyActive] = useState(true);
  if (q.isPending) return <Empty title="Carregando Biblioteca…" />;
  if (q.isError) return <Empty title="Não foi possível carregar a Biblioteca" description={q.error.message} />;
  const { pages, ads, daily } = q.data;
  if (!pages.length && !ads.length) return <Empty title="Biblioteca ainda não encontrada" description="Quando a página do anunciante for achada, os anúncios aparecem aqui e são atualizados 1x por dia." />;
  // Origem primeiro, depois os de maior alcance e os que rodam há mais tempo.
  const sorted = [...ads].filter(a => !onlyActive || a.active).sort((a, b) => Number(b.is_origin) - Number(a.is_origin) || (b.reach ?? -1) - (a.reach ?? -1) || (daysRunning(b) ?? -1) - (daysRunning(a) ?? -1));
  const active = ads.filter(a => a.active).length;
  const updated = ads.map(a => a.last_seen_at).filter(Boolean).sort().at(-1);
  const reachActive = ads.filter(a => a.active && a.reach !== null).reduce((n, a) => n + (a.reach ?? 0), 0);
  const oldestDays = ads.filter(a => a.active).map(a => daysRunning(a)).filter((d): d is number => d !== null);
  const oldest = oldestDays.length ? Math.max(...oldestDays) : null;
  const perDayActive = ads.filter(a => a.active).reduce((n, a) => n + (dailyReach(a) ?? 0), 0);
  return <div className="grid gap-4">
    <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
        <div className="rounded-md bg-muted/60 p-3"><p className="muted text-xs uppercase tracking-wide">Alcance dos ativos</p><p className="text-3xl font-bold">{reachActive > 0 ? num(reachActive) : '—'}</p><p className="muted text-xs">pessoas</p></div>
        <div className="rounded-md bg-muted/60 p-3"><p className="muted text-xs uppercase tracking-wide">Média por dia</p><p className="text-3xl font-bold">{perDayActive > 0 ? num(perDayActive) : '—'}</p><p className="muted text-xs">pessoas/dia (ativos)</p></div>
        <div className="rounded-md bg-muted/60 p-3"><p className="muted text-xs uppercase tracking-wide">Mais antigo ativo</p><p className="text-3xl font-bold">{oldest ?? '—'}</p><p className="muted text-xs">{oldest === 1 ? 'dia rodando' : 'dias rodando'}</p></div>
        <div className="rounded-md bg-muted/60 p-3"><p className="muted text-xs uppercase tracking-wide">Anúncios ativos</p><p className="text-3xl font-bold">{active}</p><p className="muted text-xs">de {ads.length} encontrados</p></div>
      </div>
    <section className="settings-section">
      <h2>Páginas na Biblioteca</h2>
      <ul className="grid gap-1 text-sm">{pages.map(p => <li key={p.page_id} className="flex flex-wrap items-center gap-2">
        <strong>{p.page_name || p.page_id}</strong><span className="muted">{p.active_ads ?? '—'} anúncios ativos{p.currency ? ` · ${p.currency}` : ''}</span>
        <a href={p.library_url || `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&view_all_page_id=${p.page_id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">abrir<ExternalLink size={12} /></a>
      </li>)}</ul>
      {daily.length > 0 && <><h3>Anúncios ativos por dia</h3><div className="flex flex-wrap gap-2 text-xs">{daily.slice(0, 14).map(d => <span key={d.day} className="rounded border px-2 py-1"><span className="muted">{fmtDay(d.day)}</span> <strong>{d.active_ads}</strong></span>)}</div></>}
      <p className="muted text-xs">{updated ? `Atualizado em ${new Date(updated).toLocaleString('pt-BR')}` : 'Detalhes dos anúncios ainda não puxados.'} Capas e vídeos tocam direto da Meta; o link é renovado na atualização diária.</p>
    </section>
    <section className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Anúncios ({active} ativos de {ads.length})</h2>
        <label className="text-sm inline-flex items-center gap-2"><input type="checkbox" checked={onlyActive} onChange={e => setOnlyActive(e.target.checked)} />Só ativos</label></div>
      {!sorted.length ? <p className="muted text-sm">Nenhum anúncio {onlyActive ? 'ativo ' : ''}encontrado.</p>
        : <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(220px,1fr))]">{sorted.map(a => <AdCard key={a.id} ad={a} />)}</div>}
    </section>
  </div>;
}
