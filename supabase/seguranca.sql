-- Aplicado no banco novo depois das etapas de drizzle/migrations (que seguem a ordem dos nomes dos arquivos).
insert into storage.buckets (id, name, public) values ('dr-files','dr-files',false) on conflict (id) do nothing;
revoke execute on function public.delete_file(uuid) from public, anon;
grant execute on function public.delete_file(uuid) to authenticated, service_role;
revoke execute on function public.notify_item_change(), public.notify_publication(), public.validate_financial_item(), public.validate_publication_version() from public, anon, authenticated;
