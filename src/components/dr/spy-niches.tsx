// Spy pela Biblioteca: nichos -> palavras-chave geradas pela IA -> ofertas achadas na Biblioteca.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Check, Film, KeyRound, Library, LoaderCircle, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { getSpyNiches, listNicheVideos, saveSpyNiche, spyNicheAction, type NicheAd, type NicheVideo, type SpyNiche } from '@/lib/spy-niches.functions';
import { Modal, Empty, errorMessage } from './common';

const fmt = (iso: string | null) => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

function NicheForm({ niche, onDone }: { niche: Partial<SpyNiche> | null; onDone: () => void }) {
  const save = useServerFn(saveSpyNiche); const list = useServerFn(listNicheVideos); const qc = useQueryClient();
  const [name, setName] = useState(niche?.name ?? ''); const [instr, setInstr] = useState(niche?.instructions ?? '');
  const [tipo, setTipo] = useState<'spy' | 'minha'>(niche?.example_ads?.[0]?.tipo ?? 'spy');
  const [sel, setSel] = useState<NicheAd[]>(niche?.example_ads ?? []);
  const [kw, setKw] = useState((niche?.keywords ?? []).join('\n')); const [auto, setAuto] = useState(niche?.auto_search ?? true);
  const [q, setQ] = useState(''); const [busy, setBusy] = useState(false);
  const videos = useQuery({ queryKey: ['spy-niche-videos', tipo], queryFn: () => list({ data: { tipo } }) });
  const shown = (videos.data ?? []).filter(v => `${v.rotulo} ${v.texto}`.toLowerCase().includes(q.toLowerCase())).slice(0, 120);
  const has = (v: { tipo: string; id: string }) => sel.some(x => x.tipo === v.tipo && x.id === v.id);
  const toggle = (v: NicheVideo) => setSel(has(v) ? sel.filter(x => !(x.tipo === v.tipo && x.id === v.id)) : [...sel, { tipo: v.tipo, id: v.id, rotulo: v.rotulo.slice(0, 200) }]);
  return <form className="grid gap-4" onSubmit={async e => {
    e.preventDefault();
    const keywords = kw.split('\n').map(x => x.trim()).filter(Boolean);
    if (!keywords.length && !sel.length) { toast.error('Selecione pelo menos um vídeo para a IA gerar as palavras-chave.'); return; }
    setBusy(true);
    try {
      const gerar = !keywords.length;
      await save({ data: { ...(niche?.id ? { id: niche.id } : {}), name, instructions: instr, example_ads: sel, example_offer_ids: niche?.example_offer_ids ?? [], keywords, auto_search: auto, gerar_palavras: gerar } });
      await qc.invalidateQueries({ queryKey: ['spy-niches'] });
      toast.success(gerar ? 'Nicho criado. O spy do PC vai transcrever os vídeos e gerar as palavras-chave.' : 'Nicho salvo');
      onDone();
    } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
  }}>
    <label className="grid gap-1 text-sm"><span className="font-medium">Nome do nicho</span><Input required value={name} onChange={e => setName(e.target.value)} placeholder="Ex.: Dores, Menopausa, Diabetes" /></label>
    <label className="grid gap-1 text-sm"><span className="font-medium">Instruções <span className="muted font-normal">(o que a IA deve procurar)</span></span>
      <Textarea rows={3} value={instr} onChange={e => setInstr(e.target.value)} placeholder="Ex.: Encontre ofertas do nicho de dores de direct response, que vendem pelo WhatsApp com pagamento na entrega." /></label>
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Vídeos para transcrever</span>
        <span className="muted text-xs">{sel.length} selecionado(s)</span>
        <div className="ml-auto inline-flex rounded-lg border p-0.5 text-xs">{(['spy', 'minha'] as const).map(t => <button type="button" key={t} onClick={() => setTipo(t)} className={`rounded-md px-3 py-1.5 font-medium ${tipo === t ? 'bg-primary text-primary-foreground' : 'muted'}`}>{t === 'spy' ? 'Ofertas de SPY' : 'Minhas ofertas'}</button>)}</div>
      </div>
      <Input placeholder="Buscar por oferta ou texto do anúncio…" value={q} onChange={e => setQ(e.target.value)} />
      <div className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto rounded-xl border p-2 sm:grid-cols-3">
        {videos.isPending ? <p className="muted col-span-full p-3 text-sm">Carregando vídeos…</p>
          : !shown.length ? <p className="muted col-span-full p-3 text-sm">{tipo === 'spy' ? 'Nenhum anúncio em vídeo nas ofertas de SPY.' : 'Nenhum vídeo cadastrado nas suas ofertas.'}</p>
          : shown.map(v => { const on = has(v); return <button type="button" key={v.id} onClick={() => toggle(v)} className={`relative grid gap-1 rounded-lg border p-1.5 text-left text-xs transition ${on ? 'border-primary ring-2 ring-primary/40' : 'hover:bg-muted'}`}>
            <div className="relative aspect-[9/12] overflow-hidden rounded-md bg-muted">
              {v.capa ? <img src={v.capa} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="muted grid h-full place-items-center"><Film className="size-6" /></div>}
              {on && <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground"><Check className="size-3.5" /></span>}
              {v.alcance != null && <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white">{v.alcance.toLocaleString('pt-BR')} alcance</span>}
            </div>
            <span className="line-clamp-2 font-medium">{v.oferta || v.rotulo}</span>
            {v.texto && <span className="muted line-clamp-2">{v.texto}</span>}
          </button>; })}
      </div>
    </div>
    <label className="grid gap-1 text-sm"><span className="font-medium">Palavras-chave <span className="muted font-normal">(deixe vazio: a IA gera a partir dos vídeos — sempre termos de 2+ palavras)</span></span>
      <Textarea rows={4} value={kw} onChange={e => setKw(e.target.value)} placeholder={'dor no joelho\nalívio para dor nas costas\ndor ciática tratamento natural'} /></label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} />Buscar ofertas novas automaticamente 1x por dia</label>
    <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onDone}>Cancelar</Button><Button disabled={busy}>{busy ? 'Salvando…' : niche?.id ? 'Salvar nicho' : 'Criar e gerar palavras-chave'}</Button></div>
  </form>;
}

/** Botão "Adicionar por palavra-chave": abre direto o formulário de nicho novo. */
export function SpyKeywordButton() {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="outline" onClick={() => setOpen(true)}><KeyRound />Adicionar por palavra-chave</Button>
    <Modal open={open} onOpenChange={setOpen} title="Adicionar por palavra-chave">{open && <NicheForm niche={null} onDone={() => setOpen(false)} />}</Modal>
  </>;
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
    <Button variant="ghost" onClick={() => setOpen(true)}><Library />Spy Nutra (nichos)</Button>
    <Modal open={open} onOpenChange={v => { setOpen(v); if (!v) setEditing(undefined); }} title="Nichos (spy pela Biblioteca)">
      {editing !== undefined ? <NicheForm niche={editing} onDone={() => setEditing(undefined)} /> : q.isPending ? <Empty title="Carregando…" /> : q.isError ? <Empty title="Não foi possível carregar" description={q.error.message} /> : <div className="grid gap-4">
        <div className="flex items-start justify-between gap-3">
          <p className="muted text-sm">Escolha vídeos de um nicho: a IA transcreve, cria palavras-chave e procura na Biblioteca anúncios que levam ao WhatsApp. As ofertas novas entram na Central como <strong>Pendente</strong> (sem o funil, por enquanto).</p>
          <Button size="sm" onClick={() => setEditing(null)}><Plus />Novo nicho</Button>
        </div>
        {!q.data.niches.length ? <Empty title="Nenhum nicho ainda" description="Use “Adicionar por palavra-chave” e escolha alguns vídeos do nicho." /> : <div className="grid gap-3">{q.data.niches.map(n => {
          const log = q.data.log.filter(l => l.niche_id === n.id).slice(0, 8);
          const gerando = n.keywords_status === 'pendente';
          const buscando = !!n.search_requested_at && (!n.last_search_at || n.search_requested_at > n.last_search_at);
          return <section key={n.id} className="rounded-2xl border bg-card p-4 grid gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold">{n.name}</h3>
              <span className="muted text-xs">{(n.example_ads?.length ?? 0) + n.example_offer_ids.length} vídeos/ofertas de exemplo · {n.auto_search ? 'busca diária ligada' : 'busca só manual'}</span>
              <div className="ml-auto flex gap-1.5">
                <Button size="sm" variant="outline" disabled={gerando || !((n.example_ads?.length ?? 0) + n.example_offer_ids.length)} onClick={() => run(n.id, 'gerar_palavras')}>{gerando ? <LoaderCircle className="animate-spin" /> : <Sparkles />}{gerando ? 'Gerando…' : 'Gerar palavras'}</Button>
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
