// Guarda no sistema a capa dos anúncios que chegaram da Meta só com o link da imagem.
import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export const importAdCovers = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const s = context.supabase;
  const role = await s.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (role.error || role.data !== true) throw new Error('Só o administrador pode guardar capas.');
  const ads = await s.from('offer_ads').select('id,offer_id,name,cover_source_url').is('cover_file_id', null).neq('cover_source_url', '').limit(10);
  if (ads.error) throw new Error(ads.error.message);
  const { downloadPublicFile } = await import('./mcp/remote-file.server');
  let saved = 0;
  for (const ad of ads.data) {
    let image: Awaited<ReturnType<typeof downloadPublicFile>>;
    try { image = await downloadPublicFile(ad.cover_source_url); } catch (e) {
      // Link vencido ou fora do ar: limpa para não tentar a cada visita. A próxima atualização traz outro.
      console.error('[capas] download', ad.id, e instanceof Error ? e.message : e);
      await s.from('offer_ads').update({ cover_source_url: '' }).eq('id', ad.id); continue;
    }
    const ext = TYPES[image.type];
    if (!ext) { await s.from('offer_ads').update({ cover_source_url: '' }).eq('id', ad.id); continue; }
    const file = await s.from('files').insert({ name: `${ad.name}.${ext}`, mime_type: image.type, size_bytes: image.bytes.length, purpose: 'ad', offer_id: ad.offer_id, path: `${context.userId}/${crypto.randomUUID()}.${ext}`, uploaded_by: context.userId }).select('id,path').single();
    if (file.error) throw new Error(file.error.message);
    const discard = async () => { await s.storage.from('dr-files').remove([file.data.path]); await s.from('files').delete().eq('id', file.data.id); };
    const up = await s.storage.from('dr-files').upload(file.data.path, image.bytes, { contentType: image.type, upsert: false });
    if (up.error) { await discard(); throw new Error(up.error.message); }
    // Só preenche se ninguém colocou uma capa enquanto isso.
    const done = await s.from('offer_ads').update({ cover_file_id: file.data.id, cover_source_url: '' }).eq('id', ad.id).is('cover_file_id', null).select('id');
    if (done.error || !done.data.length) { await discard(); continue; }
    saved++;
  }
  return { saved };
});
