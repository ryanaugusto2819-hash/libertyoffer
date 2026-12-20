// Aba "Fluxo do WhatsApp": a conversa capturada pela IA, no visual do WhatsApp.
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { FileText, Image as ImageIcon, Link2, MapPin, Mic, User, Video } from 'lucide-react';
import { getSpyFunnel, type SpyFunnelStep } from '@/lib/spy-funnel.functions';
import { Empty } from './common';

const STATUS: Record<string, [string, string]> = {
  em_andamento: ['Funil em andamento', 'bg-amber-500/15 text-amber-500'],
  finalizado: ['Funil finalizado', 'bg-emerald-500/15 text-emerald-500'],
  sem_resposta: ['Sem resposta do vendedor', 'bg-muted muted'],
  erro: ['Erro na captura', 'bg-red-500/15 text-red-500'],
};
const KIND: Record<string, [typeof Mic, string]> = {
  audio: [Mic, 'Áudio'], imagem: [ImageIcon, 'Imagem'], video: [Video, 'Vídeo'], documento: [FileText, 'Documento'],
  link: [Link2, 'Link'], contato: [User, 'Contato'], localizacao: [MapPin, 'Localização'],
};

function linkify(text: string) {
  return text.split(/(https?:\/\/[^\s]+)/g).map((part, i) => /^https?:\/\//.test(part)
    ? <a key={i} href={part} target="_blank" rel="noreferrer" className="text-sky-600 dark:text-sky-400 underline break-all">{part}</a>
    : <span key={i}>{part}</span>);
}

function Bubble({ m }: { m: SpyFunnelStep }) {
  const mine = m.sender === 'cliente';
  const media = KIND[m.kind];
  const Icon = media?.[0];
  return <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
    <div className={`relative max-w-[78%] rounded-lg px-2.5 pt-1.5 pb-4 text-[13.5px] leading-snug shadow-sm ${mine ? 'bg-[#d9fdd3] dark:bg-[#005c4b] rounded-tr-none' : 'bg-white dark:bg-[#202c33] rounded-tl-none'} text-[#111b21] dark:text-[#e9edef]`}>
      {Icon && m.kind !== 'link' && <div className="mb-1 flex items-center gap-2 rounded-md bg-black/5 dark:bg-white/5 px-2 py-2 min-w-[180px]">
        <Icon size={18} className="shrink-0 opacity-70" /><span className="text-xs opacity-80">{media[1]}{m.notes ? ` · ${m.notes}` : ''}</span>
      </div>}
      {m.content && <p className="whitespace-pre-wrap break-words">{linkify(m.content)}</p>}
      {m.transcript && <p className="mt-1 whitespace-pre-wrap break-words text-xs italic opacity-80">“{m.transcript}”</p>}
      {!m.content && !m.transcript && !Icon && <p className="opacity-60 italic">(mensagem sem texto)</p>}
      {m.kind === 'texto' && m.notes && <p className="mt-1 text-[11px] opacity-60">{m.notes}</p>}
      <span className="absolute bottom-0.5 right-2 text-[10.5px] opacity-60">{m.sent_at}</span>
    </div>
  </div>;
}

export function SpyFunnelPanel({ offerId }: { offerId: string }) {
  const get = useServerFn(getSpyFunnel);
  const q = useQuery({ queryKey: ['spy-funnel', offerId], queryFn: () => get({ data: { id: offerId } }) });
  if (q.isPending) return <Empty title="Carregando conversa…" />;
  if (q.isError) return <Empty title="Não foi possível carregar a conversa" description={q.error.message} />;
  const f = q.data;
  if (!f.steps.length) return <Empty title="Funil ainda não capturado" description="Quando a IA conversar com o vendedor no WhatsApp, a conversa aparece aqui, na ordem e no visual do WhatsApp." />;
  const [label, cls] = STATUS[f.funnel_status] ?? ['', ''];
  const fromSeller = f.steps.filter(s => s.sender === 'anunciante').length;
  return <div className="grid gap-3 lg:grid-cols-[1fr_300px]">
    <div className="overflow-hidden rounded-xl border">
      <div className="flex items-center gap-3 bg-[#f0f2f5] dark:bg-[#202c33] px-4 py-2.5">
        <div className="grid h-9 w-9 place-items-center rounded-full bg-emerald-600 text-sm font-semibold text-white">{(f.name || '?').slice(0, 1).toUpperCase()}</div>
        <div className="min-w-0"><p className="truncate font-medium">{f.name}</p><p className="muted text-xs">{f.whatsapp_phone || 'WhatsApp'}</p></div>
      </div>
      <div className="grid gap-1.5 bg-[#efeae2] dark:bg-[#0b141a] p-3 sm:p-5 max-h-[70vh] overflow-y-auto">
        {f.steps.map(m => <Bubble key={m.position} m={m} />)}
      </div>
    </div>
    <aside className="grid gap-3 content-start">
      {label && <span className={`justify-self-start rounded-full px-2.5 py-1 text-xs ${cls}`}>{label}</span>}
      <div className="rounded-lg bg-muted/60 p-3"><p className="muted text-xs uppercase tracking-wide">Preço</p><p className="text-xl font-bold">{f.funnel_price || '—'}</p></div>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-muted/60 p-3"><p className="muted text-xs uppercase tracking-wide">Mensagens</p><p className="text-xl font-bold">{f.steps.length}</p><p className="muted text-xs">{fromSeller} do vendedor</p></div>
        <div className="rounded-lg bg-muted/60 p-3"><p className="muted text-xs uppercase tracking-wide">Visitas</p><p className="text-xl font-bold">{f.funnel_visits}</p><p className="muted text-xs">{f.funnel_next_check ? `próxima ${new Date(f.funnel_next_check).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'sem próxima'}</p></div>
      </div>
      {f.funnel_summary && <div className="rounded-lg border p-3 text-sm"><p className="muted text-xs uppercase tracking-wide mb-1">Resumo do funil</p><p className="whitespace-pre-wrap">{f.funnel_summary}</p></div>}
      {f.funnel_updated_at && <p className="muted text-xs">Atualizado em {new Date(f.funnel_updated_at).toLocaleString('pt-BR')}</p>}
    </aside>
  </div>;
}
