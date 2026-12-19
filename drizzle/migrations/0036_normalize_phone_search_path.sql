-- Fixa o search_path da normalize_phone (aviso de segurança do Supabase).
ALTER FUNCTION public.normalize_phone(text, text) SET search_path = pg_catalog, public;
