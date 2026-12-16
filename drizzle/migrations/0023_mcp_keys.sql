-- Chaves e histórico do MCP (aplicado direto no Supabase).
create table public.mcp_keys (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade, name text not null check (length(name) between 1 and 80), prefix text not null, key_hash text not null unique, created_at timestamptz not null default now(), last_used_at timestamptz, revoked_at timestamptz);
create table public.mcp_logs (id uuid primary key default gen_random_uuid(), key_id uuid references public.mcp_keys(id) on delete set null, user_id uuid references public.profiles(id) on delete set null, tool text not null, args jsonb not null default '{}'::jsonb, ok boolean not null, error text, created_at timestamptz not null default now());
create index mcp_logs_created_at on public.mcp_logs(created_at desc);
alter table public.mcp_keys enable row level security;
alter table public.mcp_logs enable row level security;
revoke all on public.mcp_keys, public.mcp_logs from anon, authenticated;
grant all on public.mcp_keys, public.mcp_logs to service_role;
grant select (id,user_id,name,prefix,created_at,last_used_at,revoked_at) on public.mcp_keys to authenticated;
grant select on public.mcp_logs to authenticated;
create policy mcp_keys_own on public.mcp_keys for select to authenticated using (user_id = auth.uid() and public.has_role(auth.uid(),'admin'));
create policy mcp_logs_admin on public.mcp_logs for select to authenticated using (public.has_role(auth.uid(),'admin'));
