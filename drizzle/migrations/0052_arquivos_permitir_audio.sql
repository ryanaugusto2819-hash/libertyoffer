-- Aceita áudios (ogg, opus, mp3, m4a) nos arquivos: áudios do funil do WhatsApp do SPY.
CREATE OR REPLACE FUNCTION public.validate_file_metadata()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $function$ BEGIN
  IF lower(split_part(reverse(new.name),'.',1)) NOT IN ('4pm','vom','gpj','gepj','gnp','pbew','fdp','txt','xcod','ggo','supo','3pm','a4m') THEN
    RAISE EXCEPTION 'Formato de arquivo não permitido';
  END IF;
  IF new.purpose='final' AND new.item_id IS NULL THEN RAISE EXCEPTION 'Arquivo final deve pertencer a um criativo'; END IF;
  RETURN new;
END $function$;
