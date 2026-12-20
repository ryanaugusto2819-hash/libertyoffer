// Filtro da IA: liga/desliga, critérios (prompt) e log das ofertas aprovadas/recusadas.
import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Filter, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { getSpyFilter, saveSpyFilter } from '@/lib/spy-filter.functions';
import { Modal, Empty, errorMessage } from './common';

const DEC: Record<string, [string, string]> = {
  aprovada: ['Passou', 'bg-emerald-500/15 text-emerald-400'],
  recusada: ['Recusada', 'bg-red-500/15 text-red-400'],
  analise: ['Para análise', 'bg-amber-500/15 text-amber-400'],
  manual: ['Link manual · aprovada', 'bg-primary/15 text-primary'],
};

export function SpyFilterButton() {
  const [open, setOpen] = useState(false); const [tab, setTab] = useState<'criterios' | 'log'>('criterios'); const [only, setOnly] = useState<string>('todas');
  const get = useServerFn(getSpyFilter); const save = useServerFn(saveSpyFilter); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['spy-filter'], queryFn: () => get(), enabled: open });
  const [ativo, setAtivo] = useState(true); const [criterios, setCriterios] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (q.data) { setAtivo(q.data.ativo); setCriterios(q.data.criterios); } }, [q.data]);
  const log = (q.data?.log ?? []).filter(l => only === 'todas' || l.decision === only);
  const n = (k: string) => (q.data?.log ?? []).filter(l => l.decision === k).length;
  return <>
    <Button variant="ghost" onClick={() => setOpen(true)}><Filter />Filtro da IA</Button>
    <Modal open={open} onOpenChange={setOpen} title="Filtro da IA">
      {q.isPending ? <Empty title="Carregando…" /> : q.isError ? <Empty title="Não foi possível carregar" description={q.error.message} /> : <div className="grid gap-4">
        <div className="flex gap-1.5 text-sm">{([['criterios', 'Critérios'], ['log', `Log (${q.data.log.length})`]] as const).map(([k, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-full border px-3 py-1.5 ${tab === k ? 'border-primary bg-primary/15 text-primary' : 'muted'}`}>{l}</button>)}</div>
        {tab === 'criterios' ? <form className="grid gap-3" onSubmit={async e => {
          e.preventDefault(); setBusy(true);
          try { await save({ data: { ativo, criterios } }); await qc.invalidateQueries({ queryKey: ['spy-filter'] }); toast.success('Filtro salvo'); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
        }}>
          <label className="flex items-center justify-between gap-3 rounded-xl border p-3">
            <span><span className="font-medium">Filtro ligado</span><span className="muted block text-xs">A IA analisa a transcrição do vídeo (ou a imagem) do anúncio de maior alcance de cada oferta nova. Links colados à mão são aprovados direto.</span></span>
            <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={ativo} onChange={e => setAtivo(e.target.checked)} />
          </label>
          <Textarea value={criterios} onChange={e => setCriterios(e.target.value)} rows={16} className="font-mono text-xs" placeholder="Escreva os critérios de seleção…" />
          <div className="flex items-center justify-between gap-2"><span className="muted text-xs">{q.data.updated_at ? `Salvo em ${new Date(q.data.updated_at).toLocaleString('pt-BR')}` : ''}</span><Button disabled={busy}><Save />{busy ? 'Salvando…' : 'Salvar critérios'}</Button></div>
        </form> : <div className="grid gap-3">
          <div className="flex flex-wrap gap-1.5 text-xs">{([['todas', `Todas · ${q.data.log.length}`], ['recusada', `Recusadas · ${n('recusada')}`], ['aprovada', `Passaram · ${n('aprovada')}`], ['analise', `Para análise · ${n('analise')}`], ['manual', `Link manual · ${n('manual')}`]] as const).map(([k, l]) => <button key={k} type="button" onClick={() => setOnly(k)} className={`rounded-full border px-3 py-1 ${only === k ? 'border-primary bg-primary/15 text-primary' : 'muted'}`}>{l}</button>)}</div>
          {!log.length ? <p className="muted text-sm">Nenhuma decisão ainda.</p> : <ul className="grid gap-2">{log.map(l => {
            const [label, cls] = DEC[l.decision] ?? [l.decision, 'bg-muted'];
            return <li key={l.id} className="rounded-xl border bg-card p-3 grid gap-1.5">
              <div className="flex items-center gap-2"><span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${cls}`}>{label}</span>
                {l.spy_offer_id ? <Link to="/spy/$id" params={{ id: l.spy_offer_id }} className="min-w-0 flex-1 truncate font-medium hover:underline">{l.offer_name || 'Oferta'}</Link> : <span className="min-w-0 flex-1 truncate font-medium">{l.offer_name || 'Oferta apagada'}</span>}
                <span className="muted text-[11px]">{new Date(l.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span></div>
              {l.category && <p className="muted text-xs">Categoria: {l.category}</p>}
              {l.reason && <p className="text-sm">{l.reason}</p>}
              {l.analyzed && <details className="text-xs"><summary className="muted cursor-pointer">O que a IA analisou</summary><p className="mt-1 whitespace-pre-wrap rounded-lg bg-muted/60 p-2">{l.analyzed}</p></details>}
            </li>;
          })}</ul>}
        </div>}
      </div>}
    </Modal>
  </>;
}
