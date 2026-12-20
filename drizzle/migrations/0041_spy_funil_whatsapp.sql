-- Funil do WhatsApp capturado pela IA no WhatsApp Web (M3).
-- Horário de cada mensagem (como aparece no WhatsApp) e o estado da captura da oferta.
ALTER TABLE spy_flow_steps ADD COLUMN IF NOT EXISTS sent_at text NOT NULL DEFAULT '';
ALTER TABLE spy_offers
  ADD COLUMN IF NOT EXISTS funnel_status text NOT NULL DEFAULT '' CHECK (funnel_status IN ('', 'em_andamento', 'finalizado', 'sem_resposta', 'erro')),
  ADD COLUMN IF NOT EXISTS funnel_summary text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS funnel_price text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS funnel_visits int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS funnel_next_check timestamptz,
  ADD COLUMN IF NOT EXISTS funnel_updated_at timestamptz;
CREATE INDEX IF NOT EXISTS spy_offers_funnel_next_idx ON spy_offers (funnel_next_check) WHERE funnel_next_check IS NOT NULL;

-- Grava o resultado de uma visita ao funil: fluxo completo (substitui), horários, resumo e próxima visita.
CREATE OR REPLACE FUNCTION public.save_spy_funnel(target_spy uuid, steps jsonb, status text, summary text, price text, next_check timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE s jsonb; n int := 0;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'spy')) THEN
    RAISE EXCEPTION 'Sem permissão para registrar ofertas do SPY';
  END IF;
  IF jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) > 0 THEN
    DELETE FROM spy_flow_steps WHERE spy_offer_id = target_spy;
    FOR s IN SELECT * FROM jsonb_array_elements(steps) LOOP
      n := n + 1;
      INSERT INTO spy_flow_steps (spy_offer_id, position, sender, kind, content, transcript, file_id, delay_seconds, trigger, notes, sent_at)
      VALUES (target_spy, n, s->>'sender', s->>'kind', coalesce(s->>'content',''), coalesce(s->>'transcript',''),
              nullif(s->>'file_id','')::uuid, coalesce((s->>'delay_seconds')::int, 0), coalesce(nullif(s->>'trigger',''),'sequencia'),
              coalesce(s->>'notes',''), coalesce(s->>'sent_at',''));
    END LOOP;
  END IF;
  UPDATE spy_offers SET
    funnel_status = coalesce(nullif(status,''), funnel_status),
    funnel_summary = CASE WHEN coalesce(summary,'') <> '' THEN summary ELSE funnel_summary END,
    funnel_price = CASE WHEN coalesce(price,'') <> '' THEN price ELSE funnel_price END,
    funnel_visits = funnel_visits + 1,
    funnel_next_check = next_check,
    funnel_updated_at = now()
  WHERE id = target_spy;
  RETURN jsonb_build_object('mensagens', n);
END $$;
REVOKE ALL ON FUNCTION public.save_spy_funnel(uuid, jsonb, text, text, text, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_spy_funnel(uuid, jsonb, text, text, text, timestamptz) TO authenticated;
