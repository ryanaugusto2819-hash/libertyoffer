// Botão "Clonar fluxo" da oferta SPY: monta o pedido e mostra o andamento.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Copy, CopyPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cancelCloneJob, createCloneJob, getCloneInfo, type CloneJob } from '@/lib/spy-clone.functions';
import { Empty, Field, Modal, errorMessage } from './common';

const STATUS: Record<string, [string, string]> = { aguardando: ['Aguardando o Claude', 'text-amber-500'], montando: ['Montando na LEONA', 'text-sky-500'], pronto: ['Rascunho pronto', 'text-emerald-500'], erro: ['Não concluído', 'text-red-500'], cancelado: ['Cancelado', 'muted'] };
const KIND: Record<string, [string, string]> = { texto: ['texto', 'textos'], audio: ['áudio', 'áudios'], imagem: ['imagem', 'imagens'], video: ['vídeo', 'vídeos'], documento: ['documento', 'documentos'], link: ['link', 'links'] };
const command = (id: string) => `Clonar fluxo ${id}`;

function Job({ job, onChange }: { job: CloneJob; onChange: () => void }) {
  const cancel = useServerFn(cancelCloneJob); const [label, cls] = STATUS[job.status] ?? [job.status, ''];
  return <li className="grid gap-2 rounded-xl border p-3 text-sm">
    <div className="flex flex-wrap items-center gap-2"><strong>{job.product}</strong><span className="muted text-xs">{job.country === 'MX' ? 'México' : 'Brasil'} · {new Date(job.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span><span className={`ml-auto text-xs font-semibold ${cls}`}>{label}</span></div>
    {job.status === 'aguardando' && <div className="flex flex-wrap items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-muted px-2.5 py-1.5 text-xs">{command(job.id)}</code>
      <Button size="sm" onClick={async () => { try { await navigator.clipboard.writeText(command(job.id)); toast.success('Copiado. Cole no chat do Claude.'); } catch { toast.error('Não foi possível copiar'); } }}><Copy />Copiar</Button>
      <Button size="icon" variant="ghost" title="Cancelar pedido" aria-label="Cancelar pedido" onClick={async () => { try { await cancel({ data: { id: job.id } }); onChange(); } catch (e) { toast.error(errorMessage(e)); } }}><X /></Button></div>}
    {job.flow_name && <p className="text-xs">Fluxo na LEONA: <strong>{job.flow_name}</strong></p>}
    {job.report && <p className="muted whitespace-pre-wrap text-xs">{job.report}</p>}
  </li>;
}

function Panel({ offerId }: { offerId: string }) {
  const get = useServerFn(getCloneInfo); const create = useServerFn(createCloneJob); const qc = useQueryClient();
  const key = ['spy-clone', offerId]; const q = useQuery({ queryKey: key, queryFn: () => get({ data: { id: offerId } }), refetchInterval: 15_000 });
  const [country, setCountry] = useState<'BR' | 'MX' | null>(null); const [f, setF] = useState({ product: '', brand: '', price: '', notes: '' }); const [busy, setBusy] = useState(false);
  if (q.isPending) return <Empty title="Carregando…" />;
  if (q.isError) return <Empty title="Não foi possível carregar" description={q.error.message} />;
  const i = q.data; const from = /mx|m[eé]xico/i.test(i.country) ? 'MX' : 'BR'; const to = country ?? from;
  if (!i.mensagens) return <Empty title="Esta oferta ainda não tem fluxo" description="O fluxo precisa ser capturado no WhatsApp antes de ser clonado." />;
  return <div className="grid gap-4">
    <div className="rounded-xl border bg-muted/40 p-3 text-sm"><p className="font-medium">{i.mensagens} mensagens do vendedor</p><p className="muted text-xs">{Object.entries(i.tipos).map(([k, n]) => `${n} ${KIND[k]?.[n === 1 ? 0 : 1] ?? k}`).join(' · ')}</p>
      {i.semArquivo > 0 && <p className="mt-1 text-xs text-amber-500">{i.semArquivo} arquivo{i.semArquivo === 1 ? ' não foi baixado' : 's não foram baixados'} do WhatsApp e vai ficar marcado no fluxo para você completar.</p>}</div>
    <form className="form-grid" onSubmit={async e => { e.preventDefault(); setBusy(true); try { await create({ data: { spy_offer_id: offerId, country: to, ...f } }); await qc.invalidateQueries({ queryKey: key }); setF({ product: '', brand: '', price: '', notes: '' }); toast.success('Pedido criado. Copie o comando e cole no Claude.'); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); } }}>
      <Field label="Para qual país" wide><div className="flex gap-1.5">{(['BR', 'MX'] as const).map(c => <button key={c} type="button" aria-pressed={to === c} onClick={() => setCountry(c)} className={`rounded-full border px-3 py-1.5 text-xs font-medium ${to === c ? 'border-primary bg-primary/15 text-primary' : 'muted'}`}>{c === 'BR' ? 'Brasil' : 'México'}</button>)}</div>{to !== from && <span className="muted text-xs">Textos, áudios e imagens serão feitos em {to === 'MX' ? 'espanhol do México' : 'português do Brasil'}.</span>}</Field>
      <Field label="Seu produto *"><Input required maxLength={160} value={f.product} onChange={e => setF({ ...f, product: e.target.value })} /></Field>
      <Field label="Sua marca ou nome do atendente"><Input maxLength={160} value={f.brand} onChange={e => setF({ ...f, brand: e.target.value })} /></Field>
      <Field label="Seus preços e formas de pagamento" wide><Input maxLength={300} value={f.price} onChange={e => setF({ ...f, price: e.target.value })} placeholder={to === 'MX' ? 'Ex.: 1 frasco $799, 3 por $1.499, OXXO ou SPEI' : 'Ex.: 1 por R$ 197, 3 por R$ 397, Pix ou cartão'} /></Field>
      <Field label="Instruções" wide><Textarea rows={3} maxLength={3000} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} placeholder="Ex.: voz feminina, não usar os depoimentos, trocar o bônus" /></Field>
      <div className="form-footer"><Button disabled={busy}><CopyPlus />{busy ? 'Criando…' : 'Criar pedido de clone'}</Button></div>
    </form>
    {i.jobs.length > 0 && <div className="grid gap-2"><h3 className="text-sm font-semibold">Pedidos desta oferta</h3><ul className="grid gap-2">{i.jobs.map(j => <Job key={j.id} job={j} onChange={() => qc.invalidateQueries({ queryKey: key })} />)}</ul></div>}
  </div>;
}

export function SpyCloneButton({ offerId }: { offerId: string }) {
  const [open, setOpen] = useState(false);
  return <><Button size="sm" onClick={() => setOpen(true)}><CopyPlus />Clonar fluxo</Button><Modal open={open} onOpenChange={setOpen} title="Clonar fluxo" description="Mesma sequência do funil espionado, com o seu produto. O fluxo entra na LEONA como rascunho, sem ligar em nenhum número.">{open && <Panel offerId={offerId} />}</Modal></>;
}
