// Aba "Fluxo do WhatsApp": a conversa capturada pela IA, em tema escuro no padrão do LibertyOffer.
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { CheckCheck, Download, FileText, Image as ImageIcon, Link2, LoaderCircle, MapPin, Mic, Pause, Play, Sparkles, User, Video } from 'lucide-react';
import { toast } from 'sonner';
import { getSpyFunnel, getSpyFlowFileUrl, transcribeSpyFlowStep, type SpyFunnelStep } from '@/lib/spy-funnel.functions';
import { Empty, errorMessage } from './common';

const STATUS: Record<string, [string, string]> = {
  em_andamento: ['Funil em andamento', 'border-amber-500/30 bg-amber-500/10 text-amber-400'],
  finalizado: ['Funil finalizado', 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'],
  sem_resposta: ['Sem resposta do vendedor', 'border-white/10 bg-white/5 text-zinc-400'],
  erro: ['Erro na captura', 'border-red-500/30 bg-red-500/10 text-red-400'],
};
const KIND: Record<string, [typeof Mic, string]> = {
  imagem: [ImageIcon, 'Imagem'], video: [Video, 'Vídeo'], documento: [FileText, 'Documento'],
  link: [Link2, 'Link'], contato: [User, 'Contato'], localizacao: [MapPin, 'Localização'],
};

function linkify(text: string) {
  return text.split(/(https?:\/\/[^\s]+)/g).map((part, i) => /^https?:\/\//.test(part)
    ? <a key={i} href={part} target="_blank" rel="noreferrer" className="break-all text-orange-300 underline underline-offset-2">{part}</a>
    : <span key={i}>{part}</span>);
}

/** Formata *negrito* do WhatsApp. */
function rich(text: string) {
  return text.split(/(\*[^*\n]+\*)/g).map((p, i) => /^\*[^*]+\*$/.test(p) ? <strong key={i} className="font-semibold">{linkify(p.slice(1, -1))}</strong> : <span key={i}>{linkify(p)}</span>);
}

function useFileUrl(fileId: string | null, enabled: boolean) {
  const get = useServerFn(getSpyFlowFileUrl);
  return useQuery({ queryKey: ['spy-flow-file', fileId], queryFn: () => get({ data: { file_id: fileId!, download: false } }), enabled: !!fileId && enabled, staleTime: 50 * 60_000 });
}

function DownloadButton({ fileId, label }: { fileId: string; label: string }) {
  const get = useServerFn(getSpyFlowFileUrl); const [busy, setBusy] = useState(false);
  return <button type="button" title={`Baixar ${label}`} disabled={busy} onClick={async () => {
    setBusy(true);
    try { window.location.href = await get({ data: { file_id: fileId, download: true } }); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-3 text-xs font-medium text-zinc-200 transition hover:bg-white/10 hover:text-white disabled:opacity-50">
    {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}Baixar
  </button>;
}

const fmtTime = (s: number) => !Number.isFinite(s) || s <= 0 ? '0:00' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function AudioMessage({ m, offerId, mine }: { m: SpyFunnelStep; offerId: string; mine: boolean }) {
  const [want, setWant] = useState(false); const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0); const [dur, setDur] = useState(0);
  const [busy, setBusy] = useState(false); const [showText, setShowText] = useState(!!m.transcript);
  const ref = useRef<HTMLAudioElement>(null);
  const url = useFileUrl(m.file_id, want);
  const transcribe = useServerFn(transcribeSpyFlowStep); const qc = useQueryClient();
  useEffect(() => { if (want && url.data && ref.current) void ref.current.play().catch(() => {}); }, [want, url.data]);
  const toggle = () => {
    if (!m.file_id) return;
    if (!want) { setWant(true); return; }
    const a = ref.current; if (!a) return;
    if (a.paused) void a.play(); else a.pause();
  };
  const pct = dur ? Math.min(100, (cur / dur) * 100) : 0;
  const bars = Array.from({ length: 34 }, (_, i) => 30 + Math.round(Math.abs(Math.sin((i + 1) * 1.7 + m.position)) * 70));
  return <div className="grid min-w-[260px] gap-2">
    <div className="flex items-center gap-2.5">
      <button type="button" onClick={toggle} disabled={!m.file_id} title={m.file_id ? (playing ? 'Pausar' : 'Ouvir') : 'Áudio não baixado nesta captura'}
        className={`grid size-9 shrink-0 place-items-center rounded-full transition ${m.file_id ? (mine ? 'bg-orange-500 text-white hover:bg-orange-400' : 'bg-white/10 text-white hover:bg-white/15') : 'bg-white/5 text-zinc-500'}`}>
        {want && url.isFetching ? <LoaderCircle className="size-4 animate-spin" /> : playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
      </button>
      <div className="flex h-8 flex-1 items-center gap-[2px]" aria-hidden>
        {bars.map((h, i) => <span key={i} style={{ height: `${h}%` }} className={`w-[3px] rounded-full ${(i / bars.length) * 100 < pct ? 'bg-orange-400' : 'bg-white/20'}`} />)}
      </div>
      {m.file_id && <DownloadButton fileId={m.file_id} label="áudio" />}
    </div>
    <div className="flex items-center justify-between gap-3 pl-[46px] text-[11px] text-zinc-400">
      <span className="tabular-nums">{m.file_id ? `${fmtTime(cur)} / ${fmtTime(dur)}` : 'Áudio de voz · não baixado'}</span>
      {m.transcript
        ? <button type="button" onClick={() => setShowText(!showText)} className="font-medium text-orange-300 hover:text-orange-200">{showText ? 'Ocultar transcrição' : 'Ver transcrição'}</button>
        : <button type="button" disabled={busy || !m.file_id} title={m.file_id ? 'Transcrever com IA' : 'O áudio precisa estar baixado para transcrever'} onClick={async () => {
            setBusy(true);
            try { await transcribe({ data: { offer_id: offerId, position: m.position } }); await qc.invalidateQueries({ queryKey: ['spy-funnel', offerId] }); setShowText(true); }
            catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
          }} className="inline-flex items-center gap-1 font-medium text-orange-300 hover:text-orange-200 disabled:cursor-not-allowed disabled:text-zinc-500">
            {busy ? <LoaderCircle className="size-3 animate-spin" /> : <Sparkles className="size-3" />}{busy ? 'Transcrevendo…' : 'Transcrever'}
          </button>}
    </div>
    {showText && m.transcript && <p className="whitespace-pre-wrap rounded-lg border border-white/5 bg-black/25 px-3 py-2 text-[13px] leading-relaxed text-zinc-200">{m.transcript}</p>}
    {url.data && <audio ref={ref} src={url.data} preload="metadata" className="hidden"
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setCur(0); }}
      onTimeUpdate={e => setCur(e.currentTarget.currentTime)} onLoadedMetadata={e => setDur(e.currentTarget.duration)} />}
  </div>;
}

function MediaMessage({ m }: { m: SpyFunnelStep }) {
  const [Icon, label] = KIND[m.kind] ?? [FileText, 'Arquivo'];
  const visual = m.kind === 'imagem' || m.kind === 'video';
  const url = useFileUrl(m.file_id, true);
  const isFile = visual || m.kind === 'documento';
  if (visual && url.data) return <div className="grid gap-2">
    {m.kind === 'imagem'
      ? <a href={url.data} target="_blank" rel="noreferrer"><img src={url.data} alt="" className="max-h-80 w-full rounded-lg object-cover" /></a>
      : <video src={url.data} controls playsInline preload="metadata" className="max-h-80 w-full rounded-lg bg-black" />}
    <div className="flex justify-end"><DownloadButton fileId={m.file_id!} label={label.toLowerCase()} /></div>
  </div>;
  return <div className="flex min-w-[220px] flex-wrap items-center gap-3 rounded-lg border border-white/5 bg-black/25 px-3 py-2.5">
    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/5 text-zinc-300">{m.file_id && url.isFetching ? <LoaderCircle className="size-4 animate-spin" /> : <Icon className="size-4" />}</span>
    <div className="min-w-0 flex-1">
      <p className="text-xs font-medium text-zinc-200">{label}</p>
      {m.notes && <p className="truncate text-[11px] text-zinc-400" title={m.notes}>{m.notes}</p>}
      {isFile && !m.file_id && <p className="text-[11px] text-amber-400">Arquivo ainda não baixado do WhatsApp</p>}
      {url.isError && <p className="text-[11px] text-red-400">Não consegui abrir o arquivo</p>}
    </div>
    {m.file_id && <div className="flex gap-2">
      {url.data && <a href={url.data} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center rounded-full border border-white/10 px-3 text-xs font-medium text-zinc-200 transition hover:bg-white/10 hover:text-white">Abrir</a>}
      <DownloadButton fileId={m.file_id} label={label.toLowerCase()} />
    </div>}
  </div>;
}

function Bubble({ m, offerId, first }: { m: SpyFunnelStep; offerId: string; first: boolean }) {
  const mine = m.sender === 'cliente';
  const isAudio = m.kind === 'audio';
  const showContent = m.content && !(isAudio && /^áudio de voz/i.test(m.content));
  return <div className={`flex ${mine ? 'justify-end' : 'justify-start'} ${first ? 'mt-3' : ''}`}>
    <div className={`relative max-w-[min(78%,520px)] rounded-2xl px-3.5 pb-5 pt-2.5 text-[14px] leading-relaxed shadow-[0_1px_0_rgba(0,0,0,.25)] ${mine
      ? 'rounded-tr-md border border-orange-500/25 bg-orange-500/[0.12] text-zinc-50'
      : 'rounded-tl-md border border-white/[0.06] bg-[#1c1c20] text-zinc-100'}`}>
      {isAudio ? <AudioMessage m={m} offerId={offerId} mine={mine} /> : m.kind !== 'texto' && m.kind !== 'link' && <MediaMessage m={m} />}
      {showContent && <p className={`whitespace-pre-wrap break-words ${m.kind !== 'texto' && m.kind !== 'link' ? 'mt-2 text-[13px] text-zinc-300' : ''}`}>{rich(m.content)}</p>}
      {!isAudio && m.transcript && <p className="mt-2 whitespace-pre-wrap rounded-lg bg-black/25 px-3 py-2 text-[13px] text-zinc-300">{m.transcript}</p>}
      {!m.content && !m.transcript && m.kind === 'texto' && <p className="italic text-zinc-500">(mensagem sem texto)</p>}
      {m.kind === 'texto' && m.notes && <p className="mt-1 text-[11px] text-zinc-500">{m.notes}</p>}
      <span className="absolute bottom-1.5 right-3 flex items-center gap-1 text-[10.5px] tabular-nums text-zinc-500">{m.sent_at}{mine && <CheckCheck className="size-3 text-orange-400" />}</span>
    </div>
  </div>;
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return <div className="rounded-xl border border-white/[0.06] bg-[#141417] p-3.5">
    <p className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-zinc-500">{label}</p>
    <p className="mt-1 text-xl font-semibold tracking-tight text-zinc-50">{value}</p>
    {sub && <p className="mt-0.5 text-xs text-zinc-500">{sub}</p>}
  </div>;
}

export function SpyFunnelPanel({ offerId }: { offerId: string }) {
  const get = useServerFn(getSpyFunnel);
  const q = useQuery({ queryKey: ['spy-funnel', offerId], queryFn: () => get({ data: { id: offerId } }) });
  if (q.isPending) return <Empty title="Carregando conversa…" />;
  if (q.isError) return <Empty title="Não foi possível carregar a conversa" description={q.error.message} />;
  const f = q.data;
  if (!f.steps.length) return <Empty title="Funil ainda não capturado" description="Quando a IA conversar com o vendedor no WhatsApp, a conversa aparece aqui, na ordem em que aconteceu." />;
  const [label, cls] = STATUS[f.funnel_status] ?? ['', ''];
  const fromSeller = f.steps.filter(s => s.sender === 'anunciante');
  const audios = fromSeller.filter(s => s.kind === 'audio').length;
  const midias = fromSeller.filter(s => s.kind === 'imagem' || s.kind === 'video').length;
  return <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
    <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-[#0e0e11]">
      <div className="flex items-center gap-3 border-b border-white/[0.06] bg-[#141417] px-4 py-3">
        <div className="grid size-10 place-items-center rounded-full bg-gradient-to-br from-orange-500 to-orange-700 text-sm font-semibold text-white">{(f.name || '?').slice(0, 1).toUpperCase()}</div>
        <div className="min-w-0 flex-1"><p className="truncate font-semibold text-zinc-50">{f.name}</p><p className="text-xs text-zinc-500">{f.whatsapp_phone || 'WhatsApp'} · {f.steps.length} mensagens</p></div>
        {label && <span className={`hidden rounded-full border px-2.5 py-1 text-[11px] font-medium sm:inline ${cls}`}>{label}</span>}
      </div>
      <div className="grid max-h-[72vh] gap-1.5 overflow-y-auto bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.035)_1px,transparent_0)] [background-size:22px_22px] p-4 sm:p-6">
        {f.steps.map((m, i) => <Bubble key={m.position} m={m} offerId={offerId} first={i > 0 && f.steps[i - 1]!.sender !== m.sender} />)}
      </div>
    </div>
    <aside className="grid content-start gap-3">
      <div className="rounded-xl border border-orange-500/20 bg-gradient-to-br from-orange-500/[0.12] to-transparent p-4">
        <p className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-orange-300/80">Preço</p>
        <p className="mt-1 text-2xl font-semibold tracking-tight text-zinc-50">{f.funnel_price || '—'}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Mensagens" value={f.steps.length} sub={`${fromSeller.length} do vendedor`} />
        <Stat label="Visitas" value={f.funnel_visits} sub={f.funnel_next_check ? `próxima ${new Date(f.funnel_next_check).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'sem próxima'} />
        <Stat label="Áudios" value={audios} sub="do vendedor" />
        <Stat label="Imagens e vídeos" value={midias} sub="do vendedor" />
      </div>
      {f.funnel_summary && <div className="rounded-xl border border-white/[0.06] bg-[#141417] p-4">
        <p className="mb-2 text-[10.5px] font-medium uppercase tracking-[0.08em] text-zinc-500">Resumo do funil</p>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">{f.funnel_summary}</p>
      </div>}
      {f.funnel_updated_at && <p className="text-xs text-zinc-500">Atualizado em {new Date(f.funnel_updated_at).toLocaleString('pt-BR')}</p>}
    </aside>
  </div>;
}
