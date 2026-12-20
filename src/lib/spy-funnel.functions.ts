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
