// "Clonar fluxo": pedido que o Claude usa para montar na LEONA um fluxo a partir do que foi espionado.
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export type CloneJob = { id: string; country: 'BR' | 'MX'; product: string; brand: string; price: string; notes: string; status: string; flow_id: string; flow_name: string; report: string; created_at: string };
export type CloneInfo = { jobs: CloneJob[]; country: string; mensagens: number; tipos: Record<string, number>; semArquivo: number };

export const getCloneInfo = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).inputValidator(v => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ data, context }): Promise<CloneInfo> => {
  const s = context.supabase as any;
  const [jobs, steps, offer] = await Promise.all([
    s.from('spy_clone_jobs').select('id,country,product,brand,price,notes,status,flow_id,flow_name,report,created_at').eq('spy_offer_id', data.id).order('created_at', { ascending: false }).limit(10),
    s.from('spy_flow_steps').select('kind,file_id').eq('spy_offer_id', data.id).eq('sender', 'anunciante'),
    s.from('spy_offers').select('country').eq('id', data.id).single(),
  ]);
  for (const r of [jobs, steps, offer]) if (r.error) throw new Error(r.error.message);
  const tipos: Record<string, number> = {}; let semArquivo = 0;
  for (const x of steps.data as { kind: string; file_id: string | null }[]) { tipos[x.kind] = (tipos[x.kind] ?? 0) + 1; if (['audio', 'imagem', 'video', 'documento'].includes(x.kind) && !x.file_id) semArquivo++; }
  return { jobs: jobs.data ?? [], country: offer.data.country ?? '', mensagens: steps.data.length, tipos, semArquivo };
});

export const createCloneJob = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ spy_offer_id: z.string().uuid(), country: z.enum(['BR', 'MX']), product: z.string().trim().min(2, 'Informe o seu produto').max(160), brand: z.string().trim().max(160).default(''), price: z.string().trim().max(300).default(''), notes: z.string().trim().max(3000).default('') }).parse(v))
  .handler(async ({ data, context }) => {
    const s = context.supabase as any;
    const n = await s.from('spy_flow_steps').select('id', { count: 'exact', head: true }).eq('spy_offer_id', data.spy_offer_id).eq('sender', 'anunciante');
    if (n.error) throw new Error(n.error.message);
    if (!n.count) throw new Error('Esta oferta ainda não tem fluxo capturado.');
    // Links de 7 dias para o Claude ouvir os áudios e ver as imagens (os arquivos são privados).
    const st = await s.from('spy_flow_steps').select('position,kind,file_id').eq('spy_offer_id', data.spy_offer_id).eq('sender', 'anunciante').not('file_id', 'is', null).order('position');
    if (st.error) throw new Error(st.error.message);
    const steps = st.data as { position: number; kind: string; file_id: string }[]; let files: { position: number; kind: string; name: string; mime: string; url: string }[] = [];
    if (steps.length) {
      const f = await s.from('files').select('id,path,name,mime_type').in('id', steps.map(x => x.file_id));
      if (f.error) throw new Error(f.error.message);
      const byId = new Map((f.data as { id: string; path: string; name: string; mime_type: string }[]).map(x => [x.id, x]));
      const signed = await s.storage.from('dr-files').createSignedUrls([...byId.values()].map(x => x.path), 7 * 86_400);
      if (signed.error) throw new Error(signed.error.message);
      const urls = new Map((signed.data as { path: string | null; signedUrl: string }[]).map(x => [x.path, x.signedUrl]));
      files = steps.flatMap(x => { const file = byId.get(x.file_id); const url = file && urls.get(file.path); return file && url ? [{ position: x.position, kind: x.kind, name: file.name, mime: file.mime_type, url }] : []; });
    }
    const r = await s.from('spy_clone_jobs').insert({ ...data, files, created_by: context.userId }).select('id').single();
    if (r.error) throw new Error(r.error.message);
    return { id: r.data.id as string };
  });

export const cancelCloneJob = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(v => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ data, context }) => {
  const r = await (context.supabase as any).from('spy_clone_jobs').update({ status: 'cancelado', updated_at: new Date().toISOString() }).eq('id', data.id).eq('status', 'aguardando').select('id');
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});
