// Colocar, trocar ou remover à mão as etiquetas de uma oferta do Spy.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Tags } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { saveSpyTags } from '@/lib/spy-tags.functions';
import { readTags, type ManualTags } from '@/lib/spy-tags';
import type { Operation } from '@/lib/low-ticket';
import { Modal, errorMessage } from './common';

type Offer = { id: string; name: string } & Record<string, any>;
type Form = { scale: string; operation: string; source: string; validated: string };
const GROUPS: { key: keyof Form; label: string; options: [string, string][] }[] = [
  { key: 'scale', label: 'Desempenho', options: [['', 'Automático'], ['escalada', 'Escalada'], ['teste', 'Em teste'], ['nenhuma', 'Remover']] },
  { key: 'operation', label: 'Categoria', options: [['', 'Automático'], ['low_ticket', 'Low Ticket'], ['nutra', 'Nutra'], ['nenhuma', 'Remover']] },
  { key: 'source', label: 'Origem', options: [['', 'Automático'], ['manual', 'Link manual'], ['biblioteca', 'Biblioteca'], ['nativo', 'Feed'], ['nenhuma', 'Remover']] },
  { key: 'validated', label: 'Validado', options: [['', 'Automático'], ['sim', 'Validado'], ['nenhuma', 'Remover']] },
];
function initial(o: Offer): Form {
  const t = readTags(o['manual_tags']);
  return { scale: t.scale ?? '', operation: t.operation ?? (o['operation_by'] === 'manual' ? o['operation'] : ''), source: t.source ?? '', validated: t.validated ?? '' };
}
export function SpyTagsButton({ offer, compact = false }: { offer: Offer; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    {compact
      ? <button type="button" title="Editar etiquetas" aria-label={`Editar etiquetas de ${offer.name}`} onClick={() => setOpen(true)} className="muted grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-muted hover:text-foreground"><Tags size={15} /></button>
      : <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Tags />Etiquetas</Button>}
    {open && <TagsModal offer={offer} close={() => setOpen(false)} />}
  </>;
}
function TagsModal({ offer, close }: { offer: Offer; close: () => void }) {
  const save = useServerFn(saveSpyTags); const qc = useQueryClient();
  const [start] = useState(() => initial(offer)); const [form, setForm] = useState(start); const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const tags = Object.fromEntries(Object.entries({ scale: form.scale, source: form.source, validated: form.validated, operation: form.operation === 'nenhuma' ? 'nenhuma' : '' }).filter(([, v]) => v)) as ManualTags;
      // "Remover" só esconde a categoria; ela continua valendo nos filtros. "Automático" devolve a decisão para a IA.
      const operation = form.operation !== start.operation && form.operation !== 'nenhuma' && !(form.operation === '' && offer['operation_by'] !== 'manual') ? { operation: form.operation as '' | Operation } : {};
      await save({ data: { id: offer.id, tags, ...operation } });
      await qc.invalidateQueries({ queryKey: ['operations', 'spy'] });
      toast.success('Etiquetas salvas'); close();
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return <Modal open onOpenChange={v => { if (!v) close(); }} title={`Etiquetas · ${offer.name}`}>
    <div className="grid gap-5">
      {GROUPS.map(g => <div key={g.key} role="group" aria-label={g.label}>
        <p className="mb-2 text-sm font-medium">{g.label}</p>
        <div className="flex flex-wrap gap-1.5">{g.options.map(([v, label]) => <button key={v} type="button" aria-pressed={form[g.key] === v} onClick={() => setForm({ ...form, [g.key]: v })}
          className={`rounded-full border px-3 py-1.5 text-xs font-medium ${form[g.key] === v ? 'border-primary bg-primary/15 text-primary' : 'muted hover:text-foreground'}`}>{label}</button>)}</div>
      </div>)}
      <p className="muted text-xs">O que você escolher aqui o robô não muda. “Automático” volta para a regra do sistema.</p>
      <div className="form-footer"><Button type="button" variant="outline" onClick={close}>Cancelar</Button><Button disabled={busy} onClick={submit}>{busy ? 'Salvando…' : 'Salvar etiquetas'}</Button></div>
    </div>
  </Modal>;
}
