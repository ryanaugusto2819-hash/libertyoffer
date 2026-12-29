// Divisão da operação: Low Ticket (digital) x Nutracêuticos (físico). Filtro, etiqueta e troca manual.
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { FileText, Library, Link2, Pill, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { setSpyOperation } from '@/lib/low-ticket.functions';
import { OPERATIONS, type Operation } from '@/lib/low-ticket';
import { errorMessage } from './common';

export type OperationFilter = 'todas' | Operation | 'sem';
/** Lembra a operação escolhida neste navegador, separada por aba. */
export function useOperationFilter(area: 'spy' | 'ofertas') {
  const key = `dr-operacao-${area}`; const [value, setValue] = useState<OperationFilter>('todas');
  useEffect(() => { try { const v = localStorage.getItem(key); if (v && ['todas', 'low_ticket', 'nutra', 'sem'].includes(v)) setValue(v as OperationFilter); } catch { /* sem armazenamento */ } }, [key]);
  return [value, (v: OperationFilter) => { setValue(v); try { localStorage.setItem(key, v); } catch { /* sem armazenamento */ } }] as const;
}
export function OperationTabs({ value, onChange, count }: { value: OperationFilter; onChange: (v: OperationFilter) => void; count: (k: OperationFilter) => number }) {
  const tabs: [OperationFilter, string][] = [['todas', 'Todas'], ['low_ticket', OPERATIONS.low_ticket], ['nutra', OPERATIONS.nutra]];
  if (count('sem') || value === 'sem') tabs.push(['sem', 'Sem categoria']);
  return <div role="group" aria-label="Filtrar por operação" className="mb-4 inline-flex max-w-full flex-wrap gap-1 rounded-xl border bg-card p-1 text-sm">{tabs.map(([k, label]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${value === k ? 'bg-primary text-primary-foreground' : 'muted hover:text-foreground'}`}>
    {k === 'low_ticket' ? <FileText size={14} /> : k === 'nutra' ? <Pill size={14} /> : null}{label}<span className="text-xs tabular-nums opacity-70">{count(k)}</span></button>)}</div>;
}
export function OperationBadge({ value }: { value: string }) {
  if (value !== 'low_ticket' && value !== 'nutra') return null;
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide text-white shadow ${value === 'nutra' ? 'bg-teal-600' : 'bg-violet-600'}`}>{value === 'nutra' ? <Pill size={12} /> : <FileText size={12} />}{value === 'nutra' ? 'NUTRA' : 'LOW TICKET'}</span>;
}
const ORIGENS: Record<string, [typeof Library, string, string]> = {
  nativo: [Smartphone, 'Feed', 'Minerada pelo robô no feed do Instagram'],
  biblioteca: [Library, 'Biblioteca', 'Minerada na Biblioteca de Anúncios'],
  manual: [Link2, 'Link manual', 'Entrou por link ou cadastro feito à mão'],
};
/** De onde a oferta veio: feed (robô), Biblioteca de Anúncios ou link manual. */
export function SourceBadge({ value, overImage = false }: { value: string; overImage?: boolean }) {
  const o = ORIGENS[value]; if (!o) return null;
  const [Icon, label, title] = o;
  return <span title={title} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${overImage ? 'bg-black/60 text-white backdrop-blur' : 'border bg-card'}`}><Icon size={12} />{label}</span>;
}
export function SpyOperationControl({ offer, canWrite }: { offer: { id: string; name: string } & Record<string, any>; canWrite: boolean }) {
  const save = useServerFn(setSpyOperation); const qc = useQueryClient(); const [busy, setBusy] = useState(false);
  const cur = (offer['operation'] ?? '') as '' | Operation;
  const why = offer['operation_by'] === 'ia' ? `Definida pela IA${offer['operation_reason'] ? `: ${offer['operation_reason']}` : ''}` : offer['operation_by'] === 'manual' ? 'Definida à mão (a IA não muda)' : 'A IA ainda vai analisar esta oferta';
  if (!canWrite) return <OperationBadge value={cur} />;
  return <><select aria-label={`Categoria de ${offer.name}`} title={why} disabled={busy} value={cur} className="rounded-full border bg-card px-3 py-1.5 text-xs font-semibold" onChange={async e => {
    setBusy(true);
    try { await save({ data: { id: offer.id, operation: e.target.value as '' | Operation } }); await qc.invalidateQueries({ queryKey: ['operations', 'spy'] }); toast.success(e.target.value ? 'Categoria salva' : 'A IA vai classificar de novo'); }
    catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
  }}><option value="">{offer['operation_by'] ? 'Deixar a IA decidir' : 'Sem categoria'}</option><option value="low_ticket">{OPERATIONS.low_ticket}</option><option value="nutra">{OPERATIONS.nutra}</option></select><span className="muted text-xs">{why}</span></>;
}
