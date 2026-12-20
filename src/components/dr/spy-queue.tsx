// Central de SPY: colar link de anúncio achado na mão e aprovar ofertas capturadas pelo spy automático.
import { SpyKeywordButton } from './spy-niches';
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ExternalLink, Inbox, Link2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { addSpyLink, getSpyQueue, reviewSpyOffer } from '@/lib/spy-queue.functions';
import { detectSpyLinkKind } from '@/lib/spy-links';
import { Empty, Field, Modal, errorMessage } from './common';

const KIND_LABEL = { instagram: 'Instagram', biblioteca: 'Biblioteca de Anúncios', whatsapp: 'WhatsApp', outro: 'Outro' } as const;
const STATUS_LABEL: Record<string, string> = { aguardando: 'Na fila', processando: 'Processando', concluida: 'Concluído', erro: 'Erro' };

const ORIGIN_LABEL: Record<string, string> = { confirmada: 'Biblioteca confirmada', a_conferir: 'Biblioteca a conferir', nao_encontrada: 'Anúncio de origem não encontrado' };
function OriginBadge({ status, notes, origin }: { status: string; notes: string; origin?: { library_ad_id: string; started_on: string | null; snapshot_url: string } | undefined }) {
  if (!status) return <span className="muted text-xs">Anúncio de origem ainda não validado</span>;
  const days = origin?.started_on ? Math.max(0, Math.round((Date.now() - new Date(origin.started_on + 'T00:00:00').getTime()) / 86_400_000)) : null;
  return <div className="text-xs flex flex-wrap items-center gap-2">
    <span className={`rounded border px-2 py-0.5 ${status === 'confirmada' ? 'border-emerald-500 text-emerald-600' : status === 'a_conferir' ? 'border-amber-500 text-amber-600' : 'border-destructive text-destructive'}`}>{ORIGIN_LABEL[status] ?? status}</span>
    {origin && <a href={origin.snapshot_url || `https://www.facebook.com/ads/library/?id=${origin.library_ad_id}`} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-1">anúncio de origem<ExternalLink size={12} /></a>}
    {days !== null && <span>rodando há {days} {days === 1 ? 'dia' : 'dias'}</span>}
    {notes && <span className="muted">· {notes}</span>}
  </div>;
}

export function useSpyQueue() {
  const get = useServerFn(getSpyQueue);
  return useQuery({ queryKey: ['spy-queue'], queryFn: () => get(), refetchInterval: 30_000 });
}

export function SpyLinkForm({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const [url, setUrl] = useState(''); const [notes, setNotes] = useState(''); const [whatsapp, setWhatsapp] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const add = useServerFn(addSpyLink); const qc = useQueryClient();
  const kind = url.trim() ? detectSpyLinkKind(url) : null;
  return <Modal open={open} onOpenChange={setOpen} title="Adicionar anúncio por link">
    <form className="form-grid" onSubmit={async e => {
      e.preventDefault(); setBusy(true);
      try {
        await add({ data: { url, notes, whatsapp, message } });
        await qc.invalidateQueries({ queryKey: ['spy-queue'] });
        setUrl(''); setNotes(''); setWhatsapp(''); setOpen(false);
        toast.success('Link na fila. O spy do PC processa quando estiver ligado.');
      } catch (error) { toast.error(errorMessage(error)); } finally { setBusy(false); }
    }}>
      <Field label="Link do anúncio *" wide>
        <Input required type="url" maxLength={2000} placeholder="Instagram, Biblioteca de Anúncios ou wa.me" value={url} onChange={e => setUrl(e.target.value)} />
        {kind && <span className="muted text-xs">Tipo: {KIND_LABEL[kind]}{kind === 'outro' && ' — o spy pode não saber processar este link'}</span>}
      </Field>
      {kind === 'instagram' && <Field label="WhatsApp do vendedor (opcional)" wide>
        <Input inputMode="tel" maxLength={40} placeholder="Ex.: +55 11 99999-8888" value={whatsapp} onChange={e => setWhatsapp(e.target.value)} />
        <span className="muted text-xs">Com o número, o celular em nuvem nem é usado: o post é lido pelo navegador do PC (uma IA lê quem anuncia e o texto) e a IA chama o vendedor direto pelo WhatsApp Web.</span>
      </Field>}
      {kind === 'instagram' && whatsapp.replace(/\D/g, '').length >= 10 && <Field label="Mensagem para enviar nesse número (opcional)" wide>
        <Textarea maxLength={1000} rows={2} placeholder="Ex.: Olá, vi o anúncio e quero saber mais!" value={message} onChange={e => setMessage(e.target.value)} />
        <span className="muted text-xs">É a primeira mensagem que a IA manda. Vazio: usa o texto do botão do anúncio ou “oi, quero mais informações”.</span>
      </Field>}
      <Field label="Observações" wide><Textarea maxLength={2000} placeholder="Opcional: nicho, onde achou…" value={notes} onChange={e => setNotes(e.target.value)} /></Field>
      <div className="form-footer"><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button><Button disabled={busy}>{busy ? 'Enviando…' : 'Enviar para o spy'}</Button></div>
    </form>
  </Modal>;
}

const JOB_STYLE: Record<string, [string, string]> = {
  aguardando: ['Aguardando', 'bg-sky-500/15 text-sky-400'],
  processando: ['Processando', 'bg-amber-500/15 text-amber-400'],
  concluida: ['Concluído', 'bg-emerald-500/15 text-emerald-400'],
  erro: ['Erro', 'bg-red-500/15 text-red-400'],
};
function shortUrl(u: string) {
  try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname).replace(/\/$/, ''); } catch { return u; }
}
function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} d`;
}

export function SpyQueuePanel({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void; isAdmin: boolean }) {
  const q = useSpyQueue();
  const [filter, setFilter] = useState<'todos' | 'aguardando' | 'processando' | 'concluida' | 'erro'>('todos');
  const jobs = q.data?.jobs ?? [];
  const count = (k: string) => jobs.filter(j => j.status === k).length;
  const list = jobs.filter(j => filter === 'todos' || j.status === filter);
  return <Modal open={open} onOpenChange={setOpen} title="Fila de links do SPY">
    {q.isError ? <Empty title="Não foi possível carregar a fila" description={q.error.message} /> : q.isPending ? <Empty title="Carregando…" /> : <div className="grid gap-4">
      <p className="muted text-sm">As ofertas entram direto na Central de SPY como <strong>Pendente</strong>. Aqui você acompanha só os links que mandou para o spy.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{(['aguardando', 'processando', 'concluida', 'erro'] as const).map(k => {
        const [label, cls] = JOB_STYLE[k]!;
        return <button key={k} type="button" onClick={() => setFilter(filter === k ? 'todos' : k)} className={`rounded-xl border p-3 text-left transition ${filter === k ? 'border-primary' : 'hover:border-primary/40'}`}>
          <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>{label}</span>
          <p className="mt-1 text-2xl font-bold tabular-nums">{count(k)}</p>
        </button>;
      })}</div>
      {!list.length ? <p className="muted text-sm">Nenhum link {filter !== 'todos' ? 'nesse status' : 'enviado ainda'}.</p> : <ul className="grid gap-2">{list.map(j => {
        const [label, cls] = JOB_STYLE[j.status] ?? [j.status, 'bg-muted'];
        return <li key={j.id} className="rounded-xl border bg-card p-3 grid gap-2">
          <div className="flex items-center gap-2">
            <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${cls}`}>{j.status === 'processando' && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}{label}</span>
            <span className="muted shrink-0 text-xs">{KIND_LABEL[j.kind as keyof typeof KIND_LABEL] ?? j.kind}</span>
            <a href={j.url} target="_blank" rel="noreferrer" title={j.url} className="min-w-0 flex-1 truncate text-sm hover:underline">{shortUrl(j.url)}</a>
            <span className="muted shrink-0 text-[11px]">{ago(j.created_at)}</span>
          </div>
          {(j.whatsapp_phone || j.spy_offer_id) && <div className="flex flex-wrap items-center gap-2 text-xs">
            {j.whatsapp_phone && <span className="rounded-full bg-muted px-2 py-0.5">WhatsApp {j.whatsapp_phone}</span>}
            {j.whatsapp_message && <span className="muted max-w-full truncate">“{j.whatsapp_message}”</span>}
            {j.spy_offer_id && <Link to="/spy/$id" params={{ id: j.spy_offer_id }} className="ml-auto inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 font-medium text-primary hover:bg-primary/25">Ver oferta<ExternalLink size={11} /></Link>}
          </div>}
          {j.status === 'erro' && j.error && <p className="rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs text-red-400">{j.error}</p>}
        </li>;
      })}</ul>}
    </div>}
  </Modal>;
}

/** Botões da Central de SPY: colar link e abrir a fila (com contador de pendentes). */
export function SpyQueueActions({ canWrite, isAdmin }: { canWrite: boolean; isAdmin: boolean }) {
  const [link, setLink] = useState(false); const [queue, setQueue] = useState(false);
  const q = useSpyQueue(); const pending = (q.data?.jobs ?? []).filter(j => j.status === 'aguardando' || j.status === 'processando').length;
  return <>
    {canWrite && <Button variant="outline" onClick={() => setLink(true)}><Link2 />Adicionar por link</Button>}
    {canWrite && <SpyKeywordButton />}
    <Button variant={pending ? 'secondary' : 'ghost'} onClick={() => setQueue(true)}><Inbox />Fila{pending > 0 && ` (${pending})`}</Button>
    <SpyLinkForm open={link} setOpen={setLink} />
    <SpyQueuePanel open={queue} setOpen={setQueue} isAdmin={isAdmin} />
  </>;
}
