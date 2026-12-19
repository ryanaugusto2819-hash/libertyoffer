// Aba "Biblioteca" da oferta SPY: páginas, anúncios ativos com capa e vídeo (tocados direto da Meta) e histórico diário.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Download, ExternalLink, LoaderCircle, Play } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { getSpyLibrary, type SpyLibraryAd } from '@/lib/spy-library.functions';
import { Button } from '@/components/ui/button';
import { Empty, errorMessage } from './common';

const PLATFORM: Record<string, string> = { FACEBOOK: 'Facebook', INSTAGRAM: 'Instagram', MESSENGER: 'Messenger', AUDIENCE_NETWORK: 'Audience Network', THREADS: 'Threads', WHATSAPP: 'WhatsApp' };

export function daysRunning(ad: Pick<SpyLibraryAd, 'started_on' | 'ended_on'>): number | null {
  if (!ad.started_on) return null;
  const end = ad.ended_on ? new Date(ad.ended_on + 'T00:00:00').getTime() : Date.now();
  return Math.max(0, Math.floor((end - new Date(ad.started_on + 'T00:00:00').getTime()) / 86_400_000));
}

const fmtDay = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('pt-BR');

async function downloadCreative(ad: SpyLibraryAd) {
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token;
  if (!token) throw new Error('Entre na sua conta.');
  const r = await fetch(`/api/spy-library-video/${ad.id}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { message?: string } | null)?.message || 'Não foi possível baixar o criativo.');
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `anuncio-${ad.library_ad_id}.${ad.video_url ? 'mp4' : 'jpg'}`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function AdCard({ ad }: { ad: SpyLibraryAd }) {
  const [playing, setPlaying] = useState(false); const [broken, setBroken] = useState(false); const [busy, setBusy] = useState(false); const [more, setMore] = useState(false);
  const days = daysRunning(ad);
  const libraryLink = `https://www.facebook.com/ads/library/?id=${ad.library_ad_id}`;
  return <article className={`rounded-md border overflow-hidden grid ${ad.is_origin ? 'border-emerald-500' : ''}`}>
    <div className="relative bg-black aspect-[9/16] max-h-[420px] w-full">
      {playing && ad.video_url && !broken
        ? <video src={ad.video_url} poster={ad.cover_url || undefined} controls autoPlay playsInline className="h-full w-full object-contain" onError={() => setBroken(true)} />
        : ad.cover_url && !broken
          ? <button type="button" className="group h-full w-full" onClick={() => ad.video_url && setPlaying(true)} aria-label={ad.video_url ? 'Reproduzir vídeo' : 'Capa do anúncio'}>
              <img src={ad.cover_url} alt={`Capa do anúncio ${ad.library_ad_id}`} referrerPolicy="no-referrer" loading="lazy" className="h-full w-full object-cover" onError={() => setBroken(true)} />
              {ad.video_url && <span className="absolute inset-0 grid place-items-center"><span className="rounded-full bg-black/60 p-3 text-white group-hover:bg-black/80"><Play size={28} /></span></span>}
            </button>
          : <div className="h-full w-full grid place-items-center p-4 text-center text-sm text-white/80">{broken ? 'O link da Meta venceu. Ele é renovado na próxima atualização diária.' : 'Sem capa ainda.'}</div>}
      {ad.is_origin && <span className="absolute left-2 top-2 rounded bg-emerald-600 px-2 py-0.5 text-xs text-white">Anúncio de origem</span>}
    </div>
    <div className="p-3 grid gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={`rounded border px-2 py-0.5 ${ad.active ? 'border-emerald-500 text-emerald-600' : 'border-muted-foreground text-muted-foreground'}`}>{ad.active ? 'Ativo' : 'Parou'}</span>
        {days !== null && <span>{ad.active ? 'rodando há' : 'rodou'} <strong>{days} {days === 1 ? 'dia' : 'dias'}</strong></span>}
        {ad.impressions_text && <span className="muted">· {ad.impressions_text} impressões</span>}
        {ad.variations && ad.variations > 1 ? <span className="muted">· {ad.variations} variações</span> : null}
      </div>
      <p className="muted text-xs">Início {ad.started_on ? fmtDay(ad.started_on) : '—'}{ad.ended_on ? ` · fim ${fmtDay(ad.ended_on)}` : ''}{ad.platforms.length ? ` · ${ad.platforms.map(p => PLATFORM[p] ?? p).join(', ')}` : ''}</p>
      {ad.body_text && <p className={`whitespace-pre-wrap break-words ${more ? '' : 'line-clamp-4'}`}>{ad.body_text}</p>}
      {ad.body_text.length > 200 && <button type="button" className="text-xs underline justify-self-start" onClick={() => setMore(v => !v)}>{more ? 'ver menos' : 'ver mais'}</button>}
      <p className="muted text-xs">{[ad.title, ad.cta_text && `Botão: ${ad.cta_text}`].filter(Boolean).join(' · ') || '—'}</p>
      <div className="flex flex-wrap gap-2">
        {(ad.video_url || ad.cover_url) && <Button size="sm" variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { await downloadCreative(ad); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}>{busy ? <LoaderCircle className="animate-spin" /> : <Download />}Baixar criativo</Button>}
        <a href={libraryLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline self-center">Ver na Biblioteca<ExternalLink size={12} /></a>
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
  // Origem primeiro, depois os que rodam há mais tempo (costumam ser os que vendem).
  const sorted = [...ads].filter(a => !onlyActive || a.active).sort((a, b) => Number(b.is_origin) - Number(a.is_origin) || (daysRunning(b) ?? -1) - (daysRunning(a) ?? -1));
  const active = ads.filter(a => a.active).length;
  const updated = ads.map(a => a.last_seen_at).filter(Boolean).sort().at(-1);
  return <div className="grid gap-4">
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
