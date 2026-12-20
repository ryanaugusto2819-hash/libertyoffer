// Spy pela Biblioteca: nichos -> palavras-chave geradas pela IA -> ofertas achadas na Biblioteca.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Library, LoaderCircle, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { getSpyNiches, saveSpyNiche, spyNicheAction, type SpyNiche } from '@/lib/spy-niches.functions';
import { useOperations } from './operations-data';
import { Modal, Empty, errorMessage } from './common';

const fmt = (iso: string | null) => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

function NicheForm({ niche, onDone }: { niche: Partial<SpyNiche> | null; onDone: () => void }) {
  const ops = useOperations('spy'); const save = useServerFn(saveSpyNiche); const act = useServerFn(spyNicheAction); const qc = useQueryClient();
  const [name, setName] = useState(niche?.name ?? ''); const [ids, setIds] = useState<string[]>(niche?.example_offer_ids ?? []);
  const [kw, setKw] = useState((niche?.keywords ?? []).join('\n')); const [auto, setAuto] = useState(niche?.auto_search ?? true);
  const [q, setQ] = useState(''); const [busy, setBusy] = useState(false);
  const offers = (ops.data?.spyOffers ?? []).filter(o => !o.archived && !o.operational_offer_id && `${o.name} ${o.niche}`.toLowerCase().includes(q.toLowerCase()));
  return <form className="grid gap-3" onSubmit={async e => {
    e.preventDefault(); setBusy(true);
    try {
      const keywords = kw.split('\n').map(x => x.trim()).filter(Boolean);
      const r = await save({ data: { ...(niche?.id ? { id: niche.id } : {}), name, example_offer_ids: ids, keywords, auto_search: auto } });
      if (!keywords.length && ids.length) await act({ data: { id: r.id, action: 'gerar_palavras' } });
      await qc.invalidateQueries({ queryKey: ['spy-niches'] });
      toast.success(!keywords.length && ids.length ? 'Nicho salvo. A IA vai gerar as palavras-chave.' : 'Nicho salvo');
      onDone();
    } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
  }}>
    <label className="grid gap-1 text-sm"><span className="font-medium">Nome do nicho</span><Input required value={name} onChange={e => setName(e.target.value)} placeholder="Ex.: Menopausa, Diabetes, Emagrecimento" /></label>
    <div className="grid gap-1.5">
      <span className="text-sm font-medium">Ofertas de exemplo <span className="muted font-normal">({ids.length}) — a IA transcreve os anúncios delas para criar as palavras-chave</span></span>
      <Input placeholder="Buscar oferta…" value={q} onChange={e => setQ(e.target.value)} />
      <div className="grid max-h-48 gap-1 overflow-y-auto rounded-lg border p-2">{offers.map(o => <label key={o.id} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-muted">
        <input type="checkbox" checked={ids.includes(o.id)} onChange={e => setIds(e.target.checked ? [...ids, o.id] : ids.filter(x => x !== o.id))} />
        <span className="min-w-0 flex-1 truncate">{o.name}</span>{o.niche && <span className="muted text-xs">{o.niche}</span>}
      </label>)}</div>
    </div>
    <label className="grid gap-1 text-sm"><span className="font-medium">Palavras-chave <span className="muted font-normal">(uma por linha; deixe vazio para a IA gerar)</span></span>
      <Textarea rows={6} value={kw} onChange={e => setKw(e.target.value)} placeholder={'calorões\nmenopausa\nreposição hormonal natural'} /></label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} />Buscar ofertas novas automaticamente 1x por dia</label>
    <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onDone}>Cancelar</Button><Button disabled={busy}>{busy ? 'Salvando…' : 'Salvar nicho'}</Button></div>
  </form>;
}

export function SpyNichesButton() {
  const [open, setOpen] = useState(false); const [editing, setEditing] = useState<Partial<SpyNiche> | null | undefined>(undefined);
  const get = useServerFn(getSpyNiches); const act = useServerFn(spyNicheAction); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['spy-niches'], queryFn: () => get(), enabled: open, refetchInterval: open ? 15_000 : false });
  const run = async (id: string, action: 'gerar_palavras' | 'buscar' | 'excluir') => {
    if (action === 'excluir' && !window.confirm('Excluir este nicho? As ofertas já encontradas continuam no sistema.')) return;
    try { await act({ data: { id, action } }); await qc.invalidateQueries({ queryKey: ['spy-niches'] }); toast.success(action === 'buscar' ? 'Busca agendada: o spy do PC procura na Biblioteca em instantes.' : action === 'gerar_palavras' ? 'A IA vai gerar as palavras-chave.' : 'Nicho excluído'); }
    catch (e) { toast.error(errorMessage(e)); }
  };
  return <>
    <Button variant="ghost" onClick={() => setOpen(true)}><Library />Spy pela Biblioteca</Button>
    <Modal open={open} onOpenChange={v => { setOpen(v); if (!v) setEditing(undefined); }} title="Spy pela Biblioteca">
      {editing !== undefined ? <NicheForm niche={editing} onDone={() => setEditing(undefined)} /> : q.isPending ? <Empty title="Carregando…" /> : q.isError ? <Empty title="Não foi possível carregar" description={q.error.message} /> : <div className="grid gap-4">
        <div className="flex items-start justify-between gap-3">
          <p className="muted text-sm">Escolha ofertas de um nicho: a IA transcreve os anúncios, cria palavras-chave e procura na Biblioteca anúncios que levam ao WhatsApp. As ofertas novas entram na Central como <strong>Pendente</strong> (sem o funil, por enquanto).</p>
          <Button size="sm" onClick={() => setEditing(null)}><Plus />Novo nicho</Button>
        </div>
        {!q.data.niches.length ? <Empty title="Nenhum nicho ainda" description="Crie um nicho e marque algumas ofertas de exemplo." /> : <div className="grid gap-3">{q.data.niches.map(n => {
          const log = q.data.log.filter(l => l.niche_id === n.id).slice(0, 8);
          const gerando = n.keywords_status === 'pendente';
          const buscando = !!n.search_requested_at && (!n.last_search_at || n.search_requested_at > n.last_search_at);
          return <section key={n.id} className="rounded-2xl border bg-card p-4 grid gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold">{n.name}</h3>
              <span className="muted text-xs">{n.example_offer_ids.length} ofertas de exemplo · {n.auto_search ? 'busca diária ligada' : 'busca só manual'}</span>
              <div className="ml-auto flex gap-1.5">
                <Button size="sm" variant="outline" disabled={gerando || !n.example_offer_ids.length} onClick={() => run(n.id, 'gerar_palavras')}>{gerando ? <LoaderCircle className="animate-spin" /> : <Sparkles />}{gerando ? 'Gerando…' : 'Gerar palavras'}</Button>
                <Button size="sm" disabled={buscando || !n.keywords.length} onClick={() => run(n.id, 'buscar')}>{buscando ? <LoaderCircle className="animate-spin" /> : <Search />}{buscando ? 'Na fila…' : 'Buscar agora'}</Button>
                <Button size="icon" variant="ghost" title="Editar" onClick={() => setEditing(n)}><Pencil /></Button>
                <Button size="icon" variant="ghost" title="Excluir" onClick={() => run(n.id, 'excluir')}><Trash2 /></Button>
              </div>
            </div>
            {n.keywords.length ? <div className="flex flex-wrap gap-1.5">{n.keywords.map(k => <span key={k} className="rounded-full bg-muted px-2.5 py-1 text-xs">{k}</span>)}</div>
              : <p className="muted text-xs">{gerando ? 'A IA está transcrevendo os anúncios e criando as palavras-chave…' : n.keywords_status === 'erro' ? `Erro ao gerar: ${n.keywords_note}` : 'Sem palavras-chave ainda.'}</p>}
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg bg-muted/60 p-2"><p className="muted">Última busca</p><p className="font-semibold">{fmt(n.last_search_at)}</p></div>
              <div className="rounded-lg bg-muted/60 p-2"><p className="muted">Ofertas novas na última</p><p className="font-semibold">{n.last_search_new}</p></div>
              <div className="rounded-lg bg-muted/60 p-2"><p className="muted">Palavras-chave</p><p className="font-semibold">{n.keywords.length}</p></div>
            </div>
            {log.length > 0 && <details className="text-xs"><summary className="muted cursor-pointer">Log das buscas</summary><ul className="mt-2 grid gap-1">{log.map(l => <li key={l.id} className="flex gap-2"><span className="muted w-24 shrink-0">{fmt(l.created_at)}</span><span className="min-w-0 flex-1 truncate">"{l.keyword}"</span><span>{l.pages_found} páginas · <strong>{l.new_offers} novas</strong></span></li>)}</ul></details>}
          </section>;
        })}</div>}
      </div>}
    </Modal>
  </>;
}
