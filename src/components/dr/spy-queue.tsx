// Central de SPY: colar link de anúncio achado na mão e aprovar ofertas capturadas pelo spy automático.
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
  const [url, setUrl] = useState(''); const [notes, setNotes] = useState(''); const [whatsapp, setWhatsapp] = useState(''); const [busy, setBusy] = useState(false);
  const add = useServerFn(addSpyLink); const qc = useQueryClient();
  const kind = url.trim() ? detectSpyLinkKind(url) : null;
  return <Modal open={open} onOpenChange={setOpen} title="Adicionar anúncio por link">
    <form className="form-grid" onSubmit={async e => {
      e.preventDefault(); setBusy(true);
      try {
        await add({ data: { url, notes, whatsapp } });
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
        <span className="muted text-xs">Com o número, o celular só lê o anúncio (não clica no botão nem manda mensagem) e a IA chama o vendedor direto pelo WhatsApp Web.</span>
      </Field>}
      <Field label="Observações" wide><Textarea maxLength={2000} placeholder="Opcional: nicho, onde achou…" value={notes} onChange={e => setNotes(e.target.value)} /></Field>
      <div className="form-footer"><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button><Button disabled={busy}>{busy ? 'Enviando…' : 'Enviar para o spy'}</Button></div>
    </form>
  </Modal>;
}

export function SpyQueuePanel({ open, setOpen, isAdmin }: { open: boolean; setOpen: (v: boolean) => void; isAdmin: boolean }) {
  const q = useSpyQueue(); const review = useServerFn(reviewSpyOffer); const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const decide = async (id: string, decision: 'aprovada' | 'reprovada') => {
    if (decision === 'reprovada' && !window.confirm('Reprovar esta oferta? Ela sai do painel e fica arquivada.')) return;
    setBusy(id);
    try {
      await review({ data: { id, decision } });
      await Promise.all([qc.invalidateQueries({ queryKey: ['spy-queue'] }), qc.invalidateQueries({ queryKey: ['operations', 'spy'] })]);
      toast.success(decision === 'aprovada' ? 'Oferta aprovada' : 'Oferta reprovada');
    } catch (error) { toast.error(errorMessage(error)); } finally { setBusy(null); }
  };
  return <Modal open={open} onOpenChange={setOpen} title="Fila do SPY automático">
    {q.isError ? <Empty title="Não foi possível carregar a fila" description={q.error.message} /> : q.isPending ? <Empty title="Carregando…" /> : <div className="grid gap-6">
      <section className="grid gap-3">
        <h3 className="font-semibold">Aguardando aprovação ({q.data.pending.length})</h3>
        {!q.data.pending.length ? <p className="muted text-sm">Nenhuma oferta esperando.</p> : q.data.pending.map(o => {
          const pages = q.data.pages.filter(p => p.spy_offer_id === o.id);
          const ads = pages.reduce((n, p) => n + (p.active_ads ?? 0), 0);
          return <article key={o.id} className="rounded-md border p-3 grid gap-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <Link to="/spy/$id" params={{ id: o.id }} className="font-medium break-words min-w-0">{o.name}</Link>
              <span className="muted text-xs">{o.source === 'manual' ? 'Link manual' : o.source === 'biblioteca' ? 'Biblioteca' : 'Instagram'}{o.search_term && ` · ${o.search_term}`}</span>
            </div>
            {o.ad_text && <p className="text-sm line-clamp-3 whitespace-pre-wrap">{o.ad_text}</p>}
            <div className="muted text-xs flex flex-wrap gap-x-4 gap-y-1">
              {o.whatsapp_phone && <span>WhatsApp {o.whatsapp_phone}</span>}
              {o.post_url && <a href={o.post_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">Post no Instagram<ExternalLink size={12} /></a>}
              <span>{pages.length} {pages.length === 1 ? 'página' : 'páginas'} · {ads} anúncios ativos</span>
              {pages.filter(p => p.library_url).map(p => <a key={p.library_url} href={p.library_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">{p.page_name || 'Biblioteca'}<ExternalLink size={12} /></a>)}
            </div>
            <OriginBadge status={o.origin_status} notes={o.origin_notes} origin={q.data.origins.find(x => x.spy_offer_id === o.id)} />
            {isAdmin && <div className="flex gap-2"><Button size="sm" disabled={busy === o.id} onClick={() => decide(o.id, 'aprovada')}><Check />Aprovar</Button><Button size="sm" variant="outline" disabled={busy === o.id} onClick={() => decide(o.id, 'reprovada')}><X />Reprovar</Button></div>}
          </article>;
        })}
      </section>
      <section className="grid gap-2">
        <h3 className="font-semibold">Links enviados</h3>
        {!q.data.jobs.length ? <p className="muted text-sm">Nenhum link enviado ainda.</p> : <ul className="grid gap-2">{q.data.jobs.map(j => <li key={j.id} className="text-sm flex flex-wrap items-center gap-2">
          <span className="rounded border px-2 py-0.5 text-xs">{STATUS_LABEL[j.status] ?? j.status}</span>
          <span className="muted text-xs">{KIND_LABEL[j.kind as keyof typeof KIND_LABEL] ?? j.kind}</span>
          <a href={j.url} target="_blank" rel="noreferrer" className="break-all underline min-w-0 flex-1">{j.url}</a>
          {j.spy_offer_id && <Link to="/spy/$id" params={{ id: j.spy_offer_id }} className="text-xs underline">ver oferta</Link>}
          {j.status === 'erro' && j.error && <span className="text-xs text-destructive w-full">{j.error}</span>}
        </li>)}</ul>}
      </section>
    </div>}
  </Modal>;
}

/** Botões da Central de SPY: colar link e abrir a fila (com contador de pendentes). */
export function SpyQueueActions({ canWrite, isAdmin }: { canWrite: boolean; isAdmin: boolean }) {
  const [link, setLink] = useState(false); const [queue, setQueue] = useState(false);
  const q = useSpyQueue(); const pending = q.data?.pending.length ?? 0;
  return <>
    {canWrite && <Button variant="outline" onClick={() => setLink(true)}><Link2 />Adicionar por link</Button>}
    <Button variant={pending ? 'secondary' : 'ghost'} onClick={() => setQueue(true)}><Inbox />Fila{pending > 0 && ` (${pending})`}</Button>
    <SpyLinkForm open={link} setOpen={setLink} />
    <SpyQueuePanel open={queue} setOpen={setQueue} isAdmin={isAdmin} />
  </>;
}
