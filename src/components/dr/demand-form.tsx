// Formulário de demanda: o que a IA (ou o editor) precisa saber para fazer o criativo.
import { useRef, useState, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { AlertCircle, Check, ChevronDown, Copy, FileVideo, Film, Layers, Languages, LoaderCircle, Mic, Package, Plus, Scissors, Sparkles, Trash2, Wand2, X, Zap, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import { AD_FORMATS, COPY_HINT, FIDELITY, KEEP, TASKS, VOICES, briefMissing, briefTasks, emptyBrief, languageOf, offerPrice, readBrief, usesFidelity, type AiBrief, type BriefTask, type Fidelity, type KeepKey } from '@/lib/ai-brief';
import { saveDemand } from '@/lib/dr.functions';
import { demandSchema, type ItemInput } from '@/lib/dr-schemas';
import { refreshWorkspace } from '@/lib/workspace-refresh';
import { CopyField, Field, Modal, errorMessage } from './common';
import { uploadFile } from './uploads';
import { useWorkspace } from './workspace';

export type ItemFiles = { reference: File[]; material: File[] };
export const noFiles = (): ItemFiles => ({ reference: [], material: [] });
export const freshItem = (): ItemInput => ({ name: '', assigned_to: '', hook: '', copy: '', instructions: '', format: '9:16', language: 'Português', due_date: '', ai_brief: emptyBrief() });

const TASK_ICON: Record<BriefTask, LucideIcon> = { referencia: Sparkles, traduzir: Languages, gancho: Zap, bruto: Scissors, variacoes: Layers };
const TASK_ORDER: BriefTask[] = ['referencia', ...briefTasks.filter(t => t !== 'referencia')];
const COUNTRIES = ['Brasil', 'México', 'Espanha'];

/** Envia os arquivos escolhidos; um erro não perde a demanda nem os outros arquivos. */
export async function uploadItemFiles(itemId: string, files: ItemFiles) {
  for (const purpose of ['reference', 'material'] as const) for (const f of files[purpose]) {
    try { await uploadFile(f, { item_id: itemId }, purpose); } catch (e) { toast.error(`${f.name}: ${errorMessage(e)}`); }
  }
}

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return <section className="grid gap-4 rounded-xl border bg-background/40 p-4 sm:p-5">
    <header className="flex items-start gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/15 text-xs font-bold text-primary">{n}</span>
      <div className="min-w-0"><p className="text-sm! font-semibold leading-7!">{title}</p>{hint && <p className="muted text-xs! leading-snug!">{hint}</p>}</div></header>
    {children}
  </section>;
}

function Pills<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">{options.map(([v, l]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
    className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${value === v ? 'border-primary bg-primary/15 text-primary' : 'bg-card text-muted-foreground hover:text-foreground'}`}>{l}</button>)}</div>;
}

function Drop({ title, hint, icon: Icon, accept, files, onChange, loading }: { title: string; hint: string; icon: LucideIcon; accept: string; files: File[]; onChange: (f: File[]) => void; loading?: boolean | undefined }) {
  const ref = useRef<HTMLInputElement>(null); const [over, setOver] = useState(false);
  const add = (list: FileList | null) => { const ok = Array.from(list ?? []).filter(f => accept.split(',').some(x => f.name.toLowerCase().endsWith(x))); if (list?.length && ok.length < list.length) toast.error('Alguns arquivos têm um formato que não serve aqui.'); if (ok.length) onChange([...files, ...ok]); };
  return <div className="grid content-start gap-2">
    <button type="button" onClick={() => ref.current?.click()} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
      className={`flex items-center gap-3 rounded-xl border border-dashed p-4 text-left transition-colors ${over ? 'border-primary bg-primary/10' : 'bg-card hover:border-primary/60'}`}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Icon size={18} /></span>
      <span className="min-w-0"><span className="block text-sm font-semibold">{title}</span><span className="muted block text-xs leading-snug">{hint}</span></span>
    </button>
    <input ref={ref} type="file" multiple accept={accept} className="hidden" aria-label={title} onChange={e => { add(e.target.files); e.target.value = ''; }} />
    {loading && <p className="muted flex items-center gap-2 text-xs!"><LoaderCircle size={14} className="animate-spin" />Buscando o vídeo do anúncio…</p>}
    {files.map((f, n) => <div key={`${f.name}-${n}`} className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs"><Check size={14} className="shrink-0 text-emerald-500" /><span className="min-w-0 flex-1 truncate">{f.name}</span><span className="muted shrink-0">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
      <button type="button" className="muted hover:text-foreground" aria-label={`Remover ${f.name}`} onClick={() => onChange(files.filter((_, x) => x !== n))}><X size={14} /></button></div>)}
  </div>;
}

/** Campos de um criativo. `start` = número da primeira etapa; `showName` quando o nome não vem da demanda. */
export function ItemFields({ item, set, files, setFiles, start = 1, showName = true, loadingReference }: { item: ItemInput; set: (v: ItemInput) => void; files: ItemFiles; setFiles: (f: ItemFiles) => void; start?: number; showName?: boolean; loadingReference?: boolean | undefined }) {
  const w = useWorkspace(); const [more, setMore] = useState(false);
  const b = readBrief(item.ai_brief); const brief = (v: Partial<AiBrief>) => set({ ...item, ai_brief: { ...b, ...v } });
  const editors = w.profiles.filter(p => w.roles.some(r => r.user_id === p.id && r.role === 'editor'));
  const useful = b.task === 'traduzir' || b.task === 'gancho' || b.task === 'variacoes';
  return <div className="grid gap-4">
    <Section n={start} title="O que precisa ser feito?">
      {showName && <Field label="Nome do criativo *"><Input required maxLength={200} value={item.name} onChange={e => set({ ...item, name: e.target.value })} /></Field>}
      <div className="grid gap-2 sm:grid-cols-2">{TASK_ORDER.map(t => { const Icon = TASK_ICON[t]; const on = b.task === t; return <button key={t} type="button" aria-pressed={on} onClick={() => brief({ task: t })}
        className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors ${on ? 'border-primary bg-primary/10' : 'bg-card hover:border-primary/50'}`}>
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}><Icon size={17} /></span>
        <span className="min-w-0"><span className="block text-sm font-semibold leading-tight">{TASKS[t].title}</span><span className="muted mt-0.5 block text-xs leading-snug">{TASKS[t].text}</span></span></button>; })}</div>
      {usesFidelity(b.task) && <div className="field"><span>Quanto deve parecer com a referência?</span><div className="grid gap-2 sm:grid-cols-3">{(Object.keys(FIDELITY) as Fidelity[]).map(k => <button key={k} type="button" aria-pressed={b.fidelity === k} onClick={() => brief({ fidelity: k })} className={`rounded-xl border p-3 text-left transition-colors ${b.fidelity === k ? 'border-primary bg-primary/10' : 'bg-card hover:border-primary/50'}`}><span className="block text-sm font-semibold">{FIDELITY[k].title}</span><span className="muted mt-0.5 block text-xs leading-snug">{FIDELITY[k].text}</span></button>)}</div></div>}
      {b.task !== 'traduzir' && b.task !== 'gancho' && <div className="field"><span>Formato do anúncio</span><Pills label="Formato do anúncio" value={b.ad_format} options={[['', 'A IA decide'] as const, ...AD_FORMATS.map(f => [f, f] as const)]} onChange={ad_format => brief({ ad_format })} /></div>}
    </Section>

    <Section n={start + 1} title="Vídeos" hint="A referência mostra o estilo. O material é o que pode aparecer no seu anúncio.">
      <div className="grid gap-3 sm:grid-cols-2">
        <Drop title="Referência" hint="A IA olha, mas não usa as imagens" icon={Film} accept=".mp4,.mov,.jpg,.jpeg,.png,.webp" files={files.reference} loading={loadingReference} onChange={reference => setFiles({ ...files, reference })} />
        <Drop title="Material para usar" hint={b.task === 'bruto' ? 'Seu vídeo bruto, fotos, logo e produto' : useful ? 'O seu anúncio, fotos, logo e produto' : 'Seus vídeos, fotos, logo e produto'} icon={Package} accept=".mp4,.mov,.jpg,.jpeg,.png,.webp,.mp3,.m4a,.ogg" files={files.material} onChange={material => setFiles({ ...files, material })} />
      </div>
      {useful && files.reference.length > 0 && !files.material.length && <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs! text-amber-600 dark:text-amber-400"><AlertCircle size={14} className="mt-0.5 shrink-0" />Sem material seu, a IA só segue a ideia da referência. Se o vídeo for seu, coloque em Material para usar.</p>}
      {(files.reference.length > 0 || b.keep.length > 0 || b.task === 'referencia') && <div className="grid gap-2"><span className="text-xs font-medium text-muted-foreground">O que aproveitar da referência</span>
        <div className="flex flex-wrap gap-1.5">{(Object.entries(KEEP) as [KeepKey, string][]).map(([k, l]) => { const on = b.keep.includes(k); return <button key={k} type="button" aria-pressed={on} onClick={() => brief({ keep: on ? b.keep.filter(x => x !== k) : [...b.keep, k] })} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${on ? 'border-primary bg-primary/15 text-primary' : 'bg-card text-muted-foreground hover:text-foreground'}`}>{on && <Check size={12} />}{l}</button>; })}</div></div>}
    </Section>

    <Section n={start + 2} title={b.task === 'gancho' ? 'Copy dos ganchos' : 'Copy'} hint={COPY_HINT[b.task ?? 'referencia']}>
      <CopyField label="Copy" value={item.copy} maxLength={10000} onChange={v => set({ ...item, copy: v })} placeholder={b.task === 'gancho' ? 'Um gancho por parágrafo' : 'Cole aqui a copy completa'} />
    </Section>

    <Section n={start + 3} title="Preço e país">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="field"><span>País do anúncio</span><Pills label="País" value={b.country} options={COUNTRIES.map(c => [c, c] as const)} onChange={country => set({ ...item, language: languageOf(country), ai_brief: { ...b, country } })} /></div>
        <Field label="Preço que aparece no anúncio"><Input maxLength={200} value={b.price} placeholder="Ex.: MXN $ 300" onChange={e => brief({ price: e.target.value })} /></Field>
        <Field label="Chamada final"><Input maxLength={300} value={b.cta} placeholder="Ex.: Chame no WhatsApp" onChange={e => brief({ cta: e.target.value })} /></Field>
        <Field label="Garantia"><Input maxLength={200} value={b.guarantee} placeholder="Ex.: 7 dias" onChange={e => brief({ guarantee: e.target.value })} /></Field>
      </div>
    </Section>

    <div className="overflow-hidden rounded-xl border">
      <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex w-full items-center gap-3 bg-background/40 px-4 py-3.5 text-left hover:bg-muted/50 sm:px-5"><Wand2 size={16} className="text-primary" /><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Mais opções</span><span className="muted block text-xs">Voz, entrega e instruções. Já vem com um padrão.</span></span><ChevronDown size={17} className={`muted transition-transform ${more ? 'rotate-180' : ''}`} /></button>
      {more && <div className="grid gap-6 border-t p-4 sm:p-5">
        <div className="grid gap-3"><p className="flex items-center gap-2 text-sm! font-semibold"><Mic size={15} className="text-primary" />Voz</p>
          <Pills label="Voz" value={b.voice} options={Object.entries(VOICES) as [AiBrief['voice'], string][]} onChange={voice => brief({ voice })} />
          {b.voice === 'nova' && <Field label="Qual voz? (vazio = a IA escolhe)"><Input maxLength={120} value={b.voice_name} placeholder="Nome da voz no ElevenLabs ou como ela deve soar" onChange={e => brief({ voice_name: e.target.value })} /></Field>}</div>
        <div className="grid gap-3"><p className="flex items-center gap-2 text-sm! font-semibold"><FileVideo size={15} className="text-primary" />Entrega</p>
          <div className="field"><span>Tamanho</span><Pills label="Formato" value={item.format ?? '9:16'} options={['9:16', '1:1', '4:5', '16:9', 'Imagem', 'Outro'].map(f => [f, f] as const)} onChange={format => set({ ...item, format })} /></div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><Field label="Duração"><Input maxLength={40} value={b.duration} placeholder="Ex.: 30 s" onChange={e => brief({ duration: e.target.value })} /></Field>
            <Field label="Versões"><Input type="number" min={1} max={20} value={b.versions} onChange={e => brief({ versions: Math.min(20, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} /></Field>
            <Field label="Limite de créditos"><Input type="number" min={0} max={100000} value={b.max_credits ?? ''} placeholder="Sem limite" onChange={e => brief({ max_credits: e.target.value === '' ? null : Math.min(100_000, Math.max(0, Math.round(Number(e.target.value)) || 0)) })} /></Field>
            <Field label="Idioma"><Input maxLength={100} value={item.language} onChange={e => set({ ...item, language: e.target.value })} /></Field></div>
          <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={b.captions} onChange={e => brief({ captions: e.target.checked })} />Colocar legenda no vídeo</label></div>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Precisa aparecer"><Textarea rows={3} maxLength={2000} value={b.must} onChange={e => brief({ must: e.target.value })} /></Field><Field label="Não pode aparecer"><Textarea rows={3} maxLength={2000} value={b.avoid} onChange={e => brief({ avoid: e.target.value })} /></Field></div>
        <Field label="Instruções"><Textarea rows={3} value={item.instructions} maxLength={5000} placeholder="Algo específico que a IA deve seguir" onChange={e => set({ ...item, instructions: e.target.value })} /></Field>
        <Field label="Editor responsável"><select value={item.assigned_to} onChange={e => set({ ...item, assigned_to: e.target.value })}><option value="">Ninguém</option>{editors.map(p => <option key={p.id} value={p.id}>{p.display_name || 'Sem nome'}</option>)}</select></Field>
      </div>}
    </div>
  </div>;
}

/** Resumo do briefing na tela do criativo. */
export function BriefSummary({ value }: { value: unknown }) {
  const b = readBrief(value); if (!b.task) return null;
  const rows = [['O que fazer', TASKS[b.task].title], ['Aproveitar da referência', b.keep.map(k => KEEP[k]).join(', ')], ['País', b.country], ['Preço', b.price], ['Garantia', b.guarantee], ['Chamada final', b.cta], ['Fidelidade', usesFidelity(b.task) ? FIDELITY[b.fidelity].title : ''], ['Formato do anúncio', b.ad_format], ['Precisa aparecer', b.must], ['Não pode aparecer', b.avoid], ['Voz', [VOICES[b.voice], b.voice === 'nova' ? b.voice_name : ''].filter(Boolean).join(' · ')], ['Duração', b.duration], ['Versões', String(b.versions)], ['Legenda', b.captions ? 'Sim' : 'Não'], ['Limite de créditos', b.max_credits === null ? '' : String(b.max_credits)]].filter(([, v]) => v);
  return <dl className="details-list">{rows.map(([k, v]) => <div key={k}><dt className="shrink-0">{k}</dt><dd className="whitespace-pre-wrap text-right">{v}</dd></div>)}
    {b.source && <div><dt>Anúncio do Spy</dt><dd><a className="text-primary hover:underline" href={b.source.url} target="_blank" rel="noreferrer">{b.source.library_ad_id}</a></dd></div>}</dl>;
}

type Source = { title: string; offer_id: string; kind: 'individual' | 'batch'; briefing: string; priority: 'Baixa' | 'Média' | 'Alta' | 'Urgente'; due_date: string; items: ItemInput[] };
/** Dados que vêm de um anúncio do Spy; o vídeo é copiado para a demanda como referência. */
export type SpyPreset = { title: string; brief: Partial<AiBrief>; reference: File[]; loading: boolean };

export function DemandForm({ open, setOpen, source, offerId, preset }: { open: boolean; setOpen: (v: boolean) => void; offerId?: string | undefined; source?: Source; preset?: SpyPreset | undefined }) {
  const w = useWorkspace(); const save = useServerFn(saveDemand); const qc = useQueryClient(); const navigate = useNavigate();
  const fromOffer = (id: string, item: ItemInput): ItemInput => { const o = w.offers.find(x => x.id === id); if (!o) return item; const b = readBrief(item.ai_brief); return { ...item, language: languageOf(o.country), ai_brief: { ...b, country: o.country, price: offerPrice(o) } }; };
  const start = (): Source => {
    if (source) return { ...source, briefing: '', priority: 'Média', due_date: '', items: source.items.map(i => ({ ...i, due_date: '', ai_brief: readBrief(i.ai_brief) })) };
    const first = { ...freshItem(), ai_brief: { ...emptyBrief(), ...preset?.brief } };
    return { title: preset?.title ?? '', offer_id: offerId ?? '', kind: 'individual', briefing: '', priority: 'Média', due_date: '', items: [offerId ? fromOffer(offerId, first) : first] };
  };
  const [form, setForm] = useState<Source>(start); const [files, setFiles] = useState<ItemFiles[]>(() => form.items.map(noFiles)); const [active, setActive] = useState(0); const [busy, setBusy] = useState(false); const [dropped, setDropped] = useState(false);
  const batch = form.kind === 'batch'; const i = Math.min(active, form.items.length - 1); const item = form.items[i]!;
  // O vídeo do Spy chega depois de abrir; fica junto da referência do primeiro criativo até a pessoa tirar.
  const spy = dropped ? [] : preset?.reference ?? []; const filesOf = (n: number): ItemFiles => { const f = files[n] ?? noFiles(); return n === 0 ? { ...f, reference: [...spy, ...f.reference] } : f; };
  const setItem = (v: ItemInput) => setForm({ ...form, items: form.items.map((x, n) => n === i ? v : x) });
  const setItemFiles = (f: ItemFiles) => { let next = f; if (i === 0 && spy.length) { const kept = f.reference.includes(spy[0]!); if (!kept) setDropped(true); next = { ...f, reference: f.reference.filter(x => !spy.includes(x)) }; } setFiles(files.map((x, n) => n === i ? next : x)); };
  const missing = [...(form.offer_id ? [] : ['a oferta']), ...briefMissing(readBrief(item.ai_brief), { reference: filesOf(i).reference.length > 0, material: filesOf(i).material.length > 0, copy: !!item.copy?.trim() })];
  const remove = (n: number) => { setForm({ ...form, items: form.items.filter((_, x) => x !== n) }); setFiles(files.filter((_, x) => x !== n)); setActive(0); };

  const submit = async () => {
    if (!form.offer_id) { toast.error('Escolha a oferta.'); return; }
    const noTask = form.items.findIndex(x => !readBrief(x.ai_brief).task); if (noTask >= 0) { setActive(noTask); toast.error(batch ? `Escolha o que precisa ser feito no criativo ${noTask + 1}.` : 'Escolha o que precisa ser feito.'); return; }
    if (preset?.loading) { toast.error('Espere o vídeo do anúncio terminar de carregar.'); return; }
    setBusy(true);
    try {
      const items = form.items.map((x, n) => ({ ...x, name: batch ? (x.name || `Criativo ${n + 1}`) : form.title }));
      const id = await save({ data: demandSchema.parse({ ...form, items }) });
      if (form.items.some((_, n) => filesOf(n).reference.length || filesOf(n).material.length)) {
        const created = await supabase.from('demand_items').select('id,item_number').eq('demand_id', id);
        if (created.error) throw new Error('A demanda foi criada, mas os arquivos não foram enviados. Anexe pela tela da demanda.');
        for (const c of created.data) await uploadItemFiles(c.id, filesOf(c.item_number - 1));
      }
      await refreshWorkspace(qc, 'production');
      toast.success('Demanda criada', { action: { label: 'Abrir', onClick: () => navigate({ to: '/demandas/$id', params: { id } }) } });
      setOpen(false); setForm(start()); setFiles([noFiles()]); setActive(0);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  return <Modal open={open} onOpenChange={v => { if (!busy) setOpen(v); }} title={source ? 'Duplicar demanda' : 'Nova demanda'} description="Diga o que você quer. A IA cuida da parte técnica.">
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <Section n={1} title="Para qual oferta?">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Oferta *"><select required value={form.offer_id} onChange={e => setForm({ ...form, offer_id: e.target.value, items: form.items.map(x => fromOffer(e.target.value, x)) })}><option value="">Selecione</option>{w.offers.filter(o => !o.archived).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
          <Field label="Nome da demanda *"><Input required maxLength={200} value={form.title} placeholder="Ex.: Anúncio calendário 01" onChange={e => setForm({ ...form, title: e.target.value })} /></Field>
        </div>
        <Pills label="Quantidade" value={form.kind} options={[['individual', 'Um criativo'], ['batch', 'Vários criativos']]} onChange={kind => { if (kind === 'individual') { if (form.items.length > 1 && !window.confirm('Ficar só com o primeiro criativo? Os outros serão descartados.')) return; setForm({ ...form, kind, items: [form.items[0]!] }); setFiles([files[0] ?? noFiles()]); setActive(0); } else setForm({ ...form, kind }); }} />
        {!w.offers.length && <p className="text-xs! text-amber-600 dark:text-amber-400">Cadastre uma oferta antes de criar a demanda.</p>}
      </Section>

      {batch && <div className="flex flex-wrap items-center gap-1.5 rounded-xl border bg-background/40 p-2">
        {form.items.map((x, n) => <button key={n} type="button" aria-pressed={n === i} onClick={() => setActive(n)} className={`max-w-40 truncate rounded-lg px-3 py-2 text-xs font-medium ${n === i ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{x.name || `Criativo ${n + 1}`}</button>)}
        <Button type="button" size="sm" variant="ghost" disabled={form.items.length >= 100} onClick={() => { setForm({ ...form, items: [...form.items, fromOffer(form.offer_id, freshItem())] }); setFiles([...files, noFiles()]); setActive(form.items.length); }}><Plus />Adicionar</Button>
        <span className="ml-auto flex"><Button type="button" size="icon" variant="ghost" title="Duplicar este criativo (sem os arquivos)" aria-label="Duplicar este criativo" disabled={form.items.length >= 100} onClick={() => { setForm({ ...form, items: [...form.items, { ...item, name: `${item.name || `Criativo ${i + 1}`} (cópia)` }] }); setFiles([...files, noFiles()]); setActive(form.items.length); }}><Copy /></Button>
          <Button type="button" size="icon" variant="ghost" title="Remover este criativo" aria-label="Remover este criativo" disabled={form.items.length === 1} onClick={() => remove(i)}><Trash2 /></Button></span>
      </div>}

      <ItemFields key={i} item={item} set={setItem} files={filesOf(i)} setFiles={setItemFiles} start={2} showName={batch} loadingReference={i === 0 && preset?.loading} />

      <footer className="sticky -bottom-6 z-10 -mx-6 -mb-6 flex flex-wrap items-center gap-3 border-t bg-card px-6 py-4">
        <p className={`min-w-0 flex-1 text-xs! leading-snug! ${missing.length ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{missing.length ? `Falta para a IA começar: ${missing.join(', ')}.` : 'Tudo pronto para a IA começar.'}</p>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancelar</Button>
        <Button type="submit" disabled={busy || !w.offers.length}>{busy ? <LoaderCircle className="animate-spin" /> : <Check />}{busy ? 'Criando…' : 'Criar demanda'}</Button>
      </footer>
    </form>
  </Modal>;
}
