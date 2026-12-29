-- Divisão Low Ticket / Nutra nas ofertas SPY e spy da Biblioteca só de Low Ticket.
ALTER TABLE public.spy_offers
  ADD COLUMN IF NOT EXISTS operation text NOT NULL DEFAULT '' CHECK (operation IN ('', 'low_ticket', 'nutra')),
  ADD COLUMN IF NOT EXISTS operation_by text NOT NULL DEFAULT '' CHECK (operation_by IN ('', 'ia', 'manual')),
  ADD COLUMN IF NOT EXISTS operation_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS operation_basis text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS operation_at timestamptz;

CREATE TABLE IF NOT EXISTS public.lt_keywords (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term text NOT NULL CHECK (length(term) BETWEEN 2 AND 80),
  country text NOT NULL CHECK (country IN ('BR', 'MX')),
  source text NOT NULL DEFAULT 'basica' CHECK (source IN ('basica', 'inteligente')),
  months int[] NOT NULL DEFAULT '{}',              -- vazio = ano todo; senão só nesses meses (datas sazonais)
  active boolean NOT NULL DEFAULT true,
  note text NOT NULL DEFAULT '',
  searches int NOT NULL DEFAULT 0, ads_seen int NOT NULL DEFAULT 0, ads_whatsapp int NOT NULL DEFAULT 0,
  pages_new int NOT NULL DEFAULT 0, offers_found int NOT NULL DEFAULT 0,
  last_search_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS lt_keywords_unq ON public.lt_keywords (country, lower(term));

CREATE TABLE IF NOT EXISTS public.lt_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  origin text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'diaria')),
  countries text[] NOT NULL, sources text[] NOT NULL,
  status text NOT NULL DEFAULT 'rodando' CHECK (status IN ('rodando', 'concluida', 'cancelada')),
  queue uuid[] NOT NULL DEFAULT '{}', total int NOT NULL DEFAULT 0, done int NOT NULL DEFAULT 0,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS lt_runs_uma_por_vez ON public.lt_runs ((true)) WHERE status = 'rodando';

CREATE TABLE IF NOT EXISTS public.lt_search_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid REFERENCES public.lt_runs(id) ON DELETE CASCADE,
  keyword_id uuid REFERENCES public.lt_keywords(id) ON DELETE SET NULL,
  term text NOT NULL, country text NOT NULL,
  ads_total int NOT NULL DEFAULT 0, ads_seen int NOT NULL DEFAULT 0, ads_whatsapp int NOT NULL DEFAULT 0,
  pages_new int NOT NULL DEFAULT 0, pages_low_ticket int NOT NULL DEFAULT 0, pages_scaled int NOT NULL DEFAULT 0, offers int NOT NULL DEFAULT 0,
  cost_usd numeric(10,5) NOT NULL DEFAULT 0, note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lt_search_log_recent ON public.lt_search_log (created_at DESC);

-- Memória das páginas: a IA nunca paga duas vezes pela mesma página.
CREATE TABLE IF NOT EXISTS public.lt_pages (
  page_id text NOT NULL, country text NOT NULL,
  page_name text NOT NULL DEFAULT '',
  decision text NOT NULL CHECK (decision IN ('low_ticket', 'descartada', 'sem_escala', 'sem_dados')),
  product text NOT NULL DEFAULT '', reason text NOT NULL DEFAULT '',
  reach bigint, active_ads int, days int,
  recheck_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (page_id, country)
);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['lt_keywords','lt_runs','lt_search_log','lt_pages'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_spy', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.has_role((select auth.uid()),''admin'') OR public.has_role((select auth.uid()),''spy'')) WITH CHECK (public.has_role((select auth.uid()),''admin'') OR public.has_role((select auth.uid()),''spy''))', t || '_spy', t);
  END LOOP;
END $$;

INSERT INTO public.spy_settings (key, value) VALUES ('low_ticket',
  '{"diario": true, "paises": ["BR","MX"], "fontes": ["basica","inteligente"], "termos_por_busca": 12, "max_anuncios": 1000, "br_alcance": 30000, "br_inicio": "2026-10-22", "mx_dias": 3, "mx_anuncios": 3, "gasto_dia_usd": 0.5}')
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.lt_keywords (term, country, months) VALUES
  ('receitas','BR','{}'),('doces','BR','{}'),('bolo no pote','BR','{}'),('artesanato','BR','{}'),('costura','BR','{}'),('crochê','BR','{}'),
  ('bíblia','BR','{}'),('devocional','BR','{}'),('oração','BR','{}'),('atividades infantis','BR','{}'),('imprimíveis','BR','{}'),('moldes','BR','{}'),
  ('renda extra','BR','{}'),('emagrecer','BR','{}'),('música personalizada','BR','{}'),
  ('Natal','BR','{10,11,12}'),('Ano Novo','BR','{12,1}'),('volta às aulas','BR','{12,1,2}'),('Páscoa','BR','{2,3,4}'),('Dia das Mães','BR','{4,5}'),
  ('recetas','MX','{}'),('postres','MX','{}'),('pastel en vaso','MX','{}'),('manualidades','MX','{}'),('costura','MX','{}'),('crochet','MX','{}'),
  ('biblia','MX','{}'),('devocional','MX','{}'),('oración','MX','{}'),('actividades para niños','MX','{}'),('imprimibles','MX','{}'),('moldes','MX','{}'),
  ('ingresos extra','MX','{}'),('bajar de peso','MX','{}'),('canción personalizada','MX','{}'),
  ('Navidad','MX','{10,11,12}'),('Año Nuevo','MX','{12,1}'),('regreso a clases','MX','{1,7,8}'),('Semana Santa','MX','{2,3,4}'),('Día de las Madres','MX','{4,5}')
ON CONFLICT DO NOTHING;

-- Ao mover do SPY para Ofertas, a categoria vai junto (low ticket = digital, nutra = físico).
CREATE OR REPLACE FUNCTION public.apply_spy_offer_status()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  actor uuid := auth.uid();
  target uuid;
  deletion_target text := current_setting('app.deleting_operational_offer', true);
BEGIN
  IF actor IS NULL OR NOT (public.has_role(actor,'admin') OR public.has_role(actor,'spy')) THEN
    RAISE EXCEPTION 'Sem permissão para alterar oferta SPY';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.operational_offer_id := NULL;
    NEW.created_by := actor;
  ELSE
    NEW.created_by := OLD.created_by;
    IF NEW.operational_offer_id IS DISTINCT FROM OLD.operational_offer_id
       AND NOT (
         NEW.operational_offer_id IS NULL
         AND OLD.operational_offer_id::text = deletion_target
         AND public.has_role(actor, 'admin')
       ) THEN
      NEW.operational_offer_id := OLD.operational_offer_id;
    END IF;
  END IF;

  IF NEW.status = 'Em teste' AND NEW.operational_offer_id IS NULL AND deletion_target IS DISTINCT FROM OLD.operational_offer_id::text THEN
    IF NEW.archived THEN
      RAISE EXCEPTION 'Restaure a oferta antes de iniciar o teste';
    END IF;
    INSERT INTO public.offers(name,product_name,niche,country,language,sales_url,whatsapp_url,notes,status,product_type,created_by)
    VALUES(NEW.name,NEW.product,NEW.niche,NEW.country,NEW.language,NEW.sales_url,NEW.whatsapp_url,NEW.notes,'Em teste',
           CASE WHEN NEW.operation = 'nutra' THEN 'physical' ELSE 'digital' END,actor)
    RETURNING id INTO target;
    NEW.operational_offer_id := target;
    UPDATE public.spy_references SET offer_id=target WHERE spy_offer_id=NEW.id;
  END IF;
  RETURN NEW;
END
$function$;
