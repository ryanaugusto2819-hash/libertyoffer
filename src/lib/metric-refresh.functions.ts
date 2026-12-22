// Botão "Atualizar" dos resultados: grava o pedido e chama a tarefa do Claude que lê a Meta e a LEONA.
import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { currencies } from './operations-schemas';
import { isOpen, isStale, refreshRange, toReais, type MetricRefresh } from './metric-refresh';

const columns = 'id,status,de,ate,error,created_at,finished_at';

/** last = último pedido; importedAt = quando os dados da tela entraram. */
export const getMetricRefresh = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const s = context.supabase as any;
  const [last, imported] = await Promise.all([
    s.from('metric_refreshes').select(columns).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    s.from('performance_daily').select('created_at').eq('source', 'meta').order('created_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (last.error) throw new Error(last.error.message);
  if (imported.error) throw new Error(imported.error.message);
  let row = last.data as MetricRefresh | null;
  if (row && isStale(row)) row = { ...row, status: 'erro', error: 'O Claude não respondeu a tempo. Tente de novo.' };
  return { last: row, importedAt: (imported.data?.created_at ?? null) as string | null };
});

async function exchange(): Promise<Record<string, number>> {
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/BRL', { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return {};
    return toReais(((await r.json()) as { rates?: Record<string, unknown> }).rates ?? {}, currencies);
  } catch { return {}; }
}

export const requestMetricRefresh = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const role = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (role.error || role.data !== true) throw new Error('Só o administrador pode atualizar os resultados.');
  const url = process.env['METRICS_ROUTINE_URL']; const token = process.env['METRICS_ROUTINE_TOKEN'];
  if (!url || !token) throw new Error('Falta ligar o botão ao Claude: configure METRICS_ROUTINE_URL e METRICS_ROUTINE_TOKEN na Vercel.');
  if (!url.startsWith('https://api.anthropic.com/v1/claude_code/routines/')) throw new Error('METRICS_ROUTINE_URL não é um endereço de tarefa do Claude.');

  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const db = supabaseAdmin as any;
  const open = await db.from('metric_refreshes').select(columns).in('status', ['aguardando', 'processando']).maybeSingle();
  if (open.error) throw new Error(open.error.message);
  if (isOpen(open.data)) {
    if (!isStale(open.data)) return { id: open.data.id as string };
    await db.from('metric_refreshes').update({ status: 'erro', error: 'Sem resposta do Claude.', finished_at: new Date().toISOString() }).eq('id', open.data.id);
  }
  const [imported, cambio] = await Promise.all([
    db.from('performance_daily').select('created_at').eq('source', 'meta').order('created_at', { ascending: false }).limit(1).maybeSingle(),
    exchange(),
  ]);
  if (imported.error) throw new Error(imported.error.message);
  const row = await db.from('metric_refreshes').insert({ ...refreshRange(imported.data?.created_at ?? null), cambio, created_by: context.userId }).select('id').single();
  if (row.error) throw new Error(row.error.code === '23505' ? 'Já existe uma atualização em andamento.' : row.error.message);

  const fail = async (message: string): Promise<never> => {
    await db.from('metric_refreshes').update({ status: 'erro', error: message, finished_at: new Date().toISOString() }).eq('id', row.data.id);
    throw new Error(message);
  };
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'experimental-cc-routine-2026-04-01', 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `Pedido de atualização: ${row.data.id}` }), signal: AbortSignal.timeout(20_000) });
  } catch { return fail('Não consegui falar com o Claude. Tente de novo.'); }
  if (!res.ok) {
    console.error('[metricas] tarefa do Claude', res.status, (await res.text().catch(() => '')).slice(0, 500));
    return fail(res.status === 401 ? 'O token da tarefa do Claude não vale mais. Gere outro e troque na Vercel.' : res.status === 429 ? 'Limite de atualizações do Claude atingido. Tente mais tarde.' : `O Claude recusou o pedido (erro ${res.status}).`);
  }
  return { id: row.data.id as string };
});
