import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getMetricRefresh, requestMetricRefresh } from '@/lib/metric-refresh.functions';
import { isOpen } from '@/lib/metric-refresh';
import { useIsAdmin } from './workspace';
import { errorMessage } from './common';

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Pede ao Claude os dados novos da Meta e da LEONA e recarrega a tela quando eles entram. */
export function RefreshMetrics({ label = 'Atualizar' }: { label?: string }) {
  const admin = useIsAdmin(); const qc = useQueryClient();
  const read = useServerFn(getMetricRefresh); const ask = useServerFn(requestMetricRefresh);
  const q = useQuery({ queryKey: ['metric-refresh'], queryFn: () => read(), refetchInterval: (s) => isOpen(s.state.data?.last) ? 10_000 : false });
  const start = useMutation({ mutationFn: () => ask(), onSuccess: () => { toast.success('Pedido enviado. O Claude está buscando os dados.'); }, onError: (e) => { toast.error(errorMessage(e)); }, onSettled: () => qc.invalidateQueries({ queryKey: ['metric-refresh'] }) });
  const last = q.data?.last; const running = start.isPending || isOpen(last);

  const waiting = useRef<string | null>(null);
  useEffect(() => {
    if (!last) return;
    if (isOpen(last)) { waiting.current = last.id; return; }
    if (waiting.current !== last.id) return;
    waiting.current = null;
    if (last.status === 'concluida') void qc.invalidateQueries({ queryKey: ['operations', 'finance'] });
  }, [last, qc]);

  const note = running ? 'Buscando na Meta e na LEONA. Leva alguns minutos.' : last?.status === 'erro' ? last.error || 'A última atualização falhou.' : q.data?.importedAt ? `Dados de ${when(q.data.importedAt)}` : '';
  return <div className="flex items-center gap-2 flex-wrap">
    {note && <span className="muted text-xs" role="status">{note}</span>}
    {admin && <Button type="button" size="sm" variant="outline" disabled={running} onClick={() => start.mutate()}><RefreshCw className={running ? 'animate-spin' : ''} />{running ? 'Atualizando…' : label}</Button>}
  </div>;
}
