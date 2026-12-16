// Apaga do armazenamento os arquivos cujo registro o banco já excluiu (depois de conferir a permissão).
// Precisa da chave de serviço: os usuários não têm regra de exclusão no armazenamento, e a tentativa falharia calada.
import { supabaseAdmin } from '@/integrations/supabase/client.server';

/** Devolve quantos arquivos não puderam ser apagados. */
export async function removeStored(paths: (string | null | undefined)[]): Promise<number> {
  const list = paths.filter((p): p is string => !!p);
  if (!list.length) return 0;
  try {
    const r = await supabaseAdmin.storage.from('dr-files').remove(list);
    if (r.error) { console.error('[storage]', r.error.message); return list.length; }
    return list.length - r.data.length;
  } catch (e) { console.error('[storage]', e); return list.length; }
}

/** Apaga arquivos sem registro no sistema, com mais de 1 hora. */
export async function removeOrphans(): Promise<{ encontrados: number; pendentes: number }> {
  const bucket = supabaseAdmin.storage.from('dr-files');
  const listAll = async (dir: string) => {
    const out: { name: string; id: string | null; created_at: string | null }[] = [];
    for (let offset = 0; ; offset += 1000) {
      const r = await bucket.list(dir, { limit: 1000, offset });
      if (r.error) throw new Error(r.error.message);
      out.push(...r.data);
      if (r.data.length < 1000) return out;
    }
  };
  const orphans: string[] = [];
  for (const dir of await listAll('')) {
    if (dir.id) continue;
    const files = (await listAll(dir.name)).filter((f) => f.id && f.created_at && Date.parse(f.created_at) < Date.now() - 3_600_000).map((f) => `${dir.name}/${f.name}`);
    for (let i = 0; i < files.length; i += 100) {
      const part = files.slice(i, i + 100);
      const known = await supabaseAdmin.from('files').select('path').in('path', part);
      if (known.error) throw new Error(known.error.message);
      const set = new Set(known.data.map((k) => k.path));
      orphans.push(...part.filter((p) => !set.has(p)));
    }
  }
  return { encontrados: orphans.length, pendentes: await removeStored(orphans) };
}
