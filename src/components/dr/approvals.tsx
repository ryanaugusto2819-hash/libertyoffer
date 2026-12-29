// Aprovação: o vídeo pronto aparece aberto no card, com a referência ao lado e a decisão embaixo.
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, Download, LoaderCircle, PencilLine } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { reviewCreative } from '@/lib/operations.functions';
import { fileUrl } from '@/lib/dr.functions';
import { refreshWorkspace } from '@/lib/workspace-refresh';
import { useIsAdmin, useWorkspace } from './workspace';
import { Empty, PageHeader, errorMessage } from './common';

type W = ReturnType<typeof useWorkspace>;
function Media({ file, label }: { file: W['files'][number]; label: string }) {
  const get = useServerFn(fileUrl);
  const q = useQuery({ queryKey: ['file-url', file.id], queryFn: () => get({ data: { id: file.id, download: false } }), staleTime: 480_000 });
  return <figure className="grid gap-1.5"><figcaption className="muted text-xs font-medium">{label}</figcaption>
    <div className="grid aspect-[9/16] w-full place-items-center overflow-hidden rounded-xl bg-black">
      {q.isError ? <p className="p-4 text-center text-xs text-white/70">Não consegui abrir o arquivo. Atualize a página.</p> : !q.data ? <LoaderCircle className="animate-spin text-white/60" />
        : file.mime_type.startsWith('video') ? <video src={q.data} controls playsInline preload="metadata" className="h-full w-full object-contain" />
        : file.mime_type.startsWith('image') ? <img src={q.data} alt={label} className="h-full w-full object-contain" /> : <a href={q.data} target="_blank" rel="noreferrer" className="text-sm text-white underline">Abrir {file.name}</a>}
    </div></figure>;
}
function ApprovalCard({ item }: { item: W['items'][number] }) {
  const w = useWorkspace(); const admin = useIsAdmin(); const qc = useQueryClient(); const review = useServerFn(reviewCreative); const get = useServerFn(fileUrl);
  const versions = w.versions.filter(v => v.item_id === item.id).sort((a, b) => b.version - a.version);
  const [picked, setPicked] = useState(''); const [asking, setAsking] = useState(false); const [notes, setNotes] = useState(''); const [busy, setBusy] = useState(false);
  const version = versions.find(v => v.id === picked) ?? versions[0];
  const file = w.files.find(f => f.id === version?.file_id);
  const reference = w.files.find(f => f.item_id === item.id && f.purpose === 'reference' && f.mime_type.startsWith('video')) ?? w.files.find(f => f.item_id === item.id && f.purpose === 'material' && f.mime_type.startsWith('video'));
  const demand = w.demands.find(d => d.id === item.demand_id); const offer = w.offers.find(o => o.id === demand?.offer_id);
  const latest = version?.id === versions[0]?.id;
  const decide = async (decision: 'Aprovado' | 'Ajustes solicitados') => {
    if (!version) return; setBusy(true);
    try {
      await review({ data: { version_id: version.id, decision, notes } });
      await Promise.all([refreshWorkspace(qc, 'production'), qc.invalidateQueries({ queryKey: ['operations', 'creative'] })]);
      toast.success(decision === 'Aprovado' ? 'Vídeo aprovado' : 'Pedido de ajuste enviado');
    } catch (e) { toast.error(errorMessage(e)); setBusy(false); }
  };
  return <article className="grid gap-5 rounded-2xl border bg-card p-4 md:grid-cols-[auto_minmax(0,1fr)]">
    <div className={`grid content-start items-start gap-3 ${reference ? 'grid-cols-2 md:w-[380px] xl:w-[560px]' : 'mx-auto w-full max-w-[300px] md:w-[240px] xl:w-[300px]'}`}>
      {file ? <Media key={file.id} file={file} label={`Vídeo pronto · V${version?.version}`} /> : <Empty title="Nenhum vídeo final enviado" />}
      {reference && <Media file={reference} label="Referência" />}
    </div>
    <div className="flex min-w-0 flex-col gap-4">
      <div><h2 className="text-lg font-semibold">{item.name}</h2><p className="muted text-sm">{offer?.name ?? 'Sem oferta'} · {item.language} · {item.format}{version && ` · enviado em ${new Date(version.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`}</p></div>
      {versions.length > 1 && <div role="group" aria-label="Versões" className="flex flex-wrap gap-1.5">{versions.map(v => <button key={v.id} type="button" aria-pressed={v.id === version?.id} onClick={() => setPicked(v.id)} className={`rounded-full border px-3 py-1 text-xs font-medium ${v.id === version?.id ? 'border-primary bg-primary/15 text-primary' : 'muted hover:text-foreground'}`}>V{v.version}</button>)}</div>}
      {item.copy?.trim() && <div><h3 className="mb-1.5 text-sm font-medium">Copy</h3><p className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl border p-3 text-sm leading-relaxed">{item.copy}</p></div>}
      {asking && <div className="grid gap-2"><label htmlFor={`aj-${item.id}`} className="text-sm font-medium">O que precisa mudar?</label><Textarea id={`aj-${item.id}`} autoFocus maxLength={5000} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Ex.: a legenda está pequena; troque a voz por uma mais animada" /></div>}
      <div className="mt-auto flex flex-wrap gap-2">
        {admin && file && (asking
          ? <><Button disabled={busy || !notes.trim()} onClick={() => decide('Ajustes solicitados')}>{busy ? 'Enviando…' : 'Enviar ajustes'}</Button><Button variant="outline" disabled={busy} onClick={() => setAsking(false)}>Voltar</Button></>
          : <><Button disabled={busy || !latest} title={latest ? undefined : 'Escolha a versão mais nova para aprovar'} onClick={() => decide('Aprovado')}><CheckCheck />{busy ? 'Salvando…' : 'Aprovar'}</Button><Button variant="outline" disabled={busy || !latest} onClick={() => setAsking(true)}><PencilLine />Pedir ajustes</Button></>)}
        {file && <Button variant="ghost" onClick={async () => { try { const a = document.createElement('a'); a.href = await get({ data: { id: file.id, download: true } }); a.click(); } catch (e) { toast.error(errorMessage(e)); } }}><Download />Baixar</Button>}
        <Button variant="ghost" asChild><Link to="/demandas/$id" params={{ id: item.demand_id }}>Abrir demanda</Link></Button>
      </div>
    </div>
  </article>;
}
export function Approvals() {
  const w = useWorkspace(); const items = w.items.filter(i => i.status === 'Aguardando aprovação');
  return <><PageHeader eyebrow="PRODUÇÃO" title="Aprovação" subtitle="Assista ao vídeo pronto e decida: aprovar ou pedir ajustes." />
    {!items.length ? <Empty title="Nada esperando aprovação" description="Quando um vídeo ficar pronto, ele aparece aqui." /> : <div className="grid gap-4">{items.map(i => <ApprovalCard key={i.id} item={i} />)}</div>}</>;
}
