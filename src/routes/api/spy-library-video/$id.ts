// Baixar o criativo de um anúncio da Biblioteca. O vídeo fica na Meta; esta rota busca e entrega como arquivo.
import { createFileRoute } from '@tanstack/react-router';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const META_HOSTS = /(^|\.)(fbcdn\.net|facebook\.com)$/i;

export const Route = createFileRoute('/api/spy-library-video/$id')({ server: { handlers: { POST: async ({ request, params }) => {
  const id = z.string().uuid().safeParse(params.id);
  if (!id.success) return Response.json({ message: 'Anúncio inválido.' }, { status: 400 });
  const token = request.headers.get('authorization');
  if (!token?.startsWith('Bearer ')) return Response.json({ message: 'Entre na sua conta.' }, { status: 401 });
  const endpoint = process.env['SUPABASE_URL'] || import.meta.env['VITE_SUPABASE_URL'];
  const key = process.env['SUPABASE_PUBLISHABLE_KEY'] || import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'];
  if (!endpoint || !key) return Response.json({ message: 'Serviço não configurado.' }, { status: 500 });
  const s = createClient(endpoint, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: token }, fetch: (input, init) => { const headers = new Headers(init?.headers); headers.set('apikey', key); return fetch(input, { ...init, headers }); } } });
  const auth = await s.auth.getUser(token.slice(7));
  if (auth.error || !auth.data.user) return Response.json({ message: 'Sessão inválida.' }, { status: 401 });
  // A leitura respeita as regras de acesso da tabela: só vê o anúncio quem pode ver a oferta.
  const ad = await (s as any).from('spy_library_ads').select('library_ad_id,video_url,cover_url,display_format').eq('id', id.data).maybeSingle();
  if (ad.error || !ad.data) return Response.json({ message: 'Anúncio não encontrado.' }, { status: 404 });
  const src: string = ad.data.video_url || ad.data.cover_url;
  let host = '';
  try { host = new URL(src).hostname; } catch { /* sem link */ }
  if (!src || !META_HOSTS.test(host)) return Response.json({ message: 'Este anúncio ainda não tem criativo salvo.' }, { status: 404 });
  const upstream = await fetch(src);
  if (!upstream.ok || !upstream.body) return Response.json({ message: 'O link do criativo venceu. Ele é renovado na próxima atualização diária da Biblioteca.' }, { status: 410 });
  const isVideo = Boolean(ad.data.video_url);
  return new Response(upstream.body, { headers: {
    'Content-Type': upstream.headers.get('Content-Type') ?? (isVideo ? 'video/mp4' : 'image/jpeg'),
    'Content-Disposition': `attachment; filename="anuncio-${ad.data.library_ad_id}.${isVideo ? 'mp4' : 'jpg'}"`,
    'Cache-Control': 'private, no-store',
  } });
} } } });
