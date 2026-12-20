// Funil do WhatsApp de uma oferta SPY (capturado pela IA no WhatsApp Web).
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export type SpyFunnelStep = { position: number; sender: 'anunciante' | 'cliente'; kind: string; content: string; transcript: string; notes: string; sent_at: string; file_id: string | null };
export type SpyFunnel = { name: string; whatsapp_phone: string; funnel_status: string; funnel_summary: string; funnel_price: string; funnel_visits: number; funnel_next_check: string | null; funnel_updated_at: string | null; steps: SpyFunnelStep[] };

export const getSpyFunnel = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).inputValidator(v => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ data, context }): Promise<SpyFunnel> => {
  const s = context.supabase as any;
  const [o, st] = await Promise.all([
    s.from('spy_offers').select('name,whatsapp_phone,funnel_status,funnel_summary,funnel_price,funnel_visits,funnel_next_check,funnel_updated_at').eq('id', data.id).maybeSingle(),
    s.from('spy_flow_steps').select('position,sender,kind,content,transcript,notes,sent_at,file_id').eq('spy_offer_id', data.id).order('position'),
  ]);
  if (o.error) throw new Error(o.error.message);
  if (st.error) throw new Error(st.error.message);
  return { ...(o.data ?? { name: '', whatsapp_phone: '', funnel_status: '', funnel_summary: '', funnel_price: '', funnel_visits: 0, funnel_next_check: null, funnel_updated_at: null }), steps: st.data ?? [] };
});

// Arquivo de uma mensagem do funil (áudio, imagem, vídeo): link temporário para tocar ou baixar.
export const getSpyFlowFileUrl = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ file_id: z.string().uuid(), download: z.boolean().default(false) }).parse(v))
  .handler(async ({ data, context }) => {
    const f = await context.supabase.from('files').select('path,name').eq('id', data.file_id).single();
    if (f.error) throw new Error(f.error.message);
    const r = await context.supabase.storage.from('dr-files').createSignedUrl(f.data.path, 3600, { download: data.download ? f.data.name : false });
    if (r.error) throw new Error(r.error.message);
    return r.data.signedUrl;
  });

// Transcreve o áudio de uma mensagem do funil e guarda o texto na própria mensagem.
export const transcribeSpyFlowStep = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(v => z.object({ offer_id: z.string().uuid(), position: z.number().int().min(1) }).parse(v))
  .handler(async ({ data, context }) => {
    const s = context.supabase as any;
    const st = await s.from('spy_flow_steps').select('id,file_id,transcript').eq('spy_offer_id', data.offer_id).eq('position', data.position).single();
    if (st.error) throw new Error(st.error.message);
    if (st.data.transcript) return { text: st.data.transcript as string };
    if (!st.data.file_id) throw new Error('Este áudio não foi baixado do WhatsApp. Ele é guardado nas próximas capturas.');
    const f = await s.from('files').select('path,name,mime_type').eq('id', st.data.file_id).single();
    if (f.error) throw new Error(f.error.message);
    const dl = await s.storage.from('dr-files').download(f.data.path);
    if (dl.error || !dl.data) throw new Error('Não consegui ler o áudio.');
    const apiKey = process.env['OPENAI_API_KEY']?.replace(/\s+/g, '');
    if (!apiKey) throw new Error('A chave de IA não está configurada.');
    const { transcribe } = await import('./ai/transcribe.server');
    const r = await transcribe({ baseURL: 'https://api.openai.com', apiKey, model: 'gpt-transcribe', maxFileBytes: 20 * 1024 * 1024, audioOnly: false }, new File([dl.data], f.data.name, { type: f.data.mime_type || 'audio/ogg' }), { buffered: true });
    const body = await r.json().catch(() => null) as { text?: string; error?: { message?: string } } | null;
    if (!r.ok) throw new Error(body?.error?.message || `Transcrição falhou (${r.status}).`);
    const text = (body?.text ?? '').trim();
    if (!text) throw new Error('Não reconheci fala nesse áudio.');
    const up = await s.from('spy_flow_steps').update({ transcript: text }).eq('id', st.data.id);
    if (up.error) throw new Error(up.error.message);
    return { text };
  });
