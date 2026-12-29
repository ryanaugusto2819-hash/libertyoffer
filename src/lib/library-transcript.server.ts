// Transcrição do vídeo de um anúncio da Biblioteca: usada pela tela e pelo robô (MCP). Guardada no anúncio, não cobra de novo.
import { transcribe } from './ai/transcribe.server';

const META_HOSTS = /(^|\.)(fbcdn\.net|facebook\.com)$/i;
const MAX = 20 * 1024 * 1024;

export async function transcribeLibraryAd(db: any, ad: { id: string; library_ad_id: string; video_url: string }): Promise<{ text: string; motivo?: string }> {
  if (!ad.video_url) return { text: '', motivo: 'anúncio sem vídeo' };
  let host = ''; try { host = new URL(ad.video_url).hostname; } catch { /* link inválido */ }
  if (!META_HOSTS.test(host)) return { text: '', motivo: 'link de vídeo inválido' };
  const apiKey = process.env['OPENAI_API_KEY']?.replace(/\s+/g, '');
  if (!apiKey) throw new Error('A chave de IA não está configurada.');
  const video = await fetch(ad.video_url);
  if (!video.ok) throw new Error('O link do vídeo venceu; ele é renovado na atualização diária da Biblioteca.');
  const blob = await video.blob();
  if (blob.size > MAX) return { text: '', motivo: 'vídeo maior que 20 MB' };
  const r = await transcribe({ baseURL: 'https://api.openai.com', apiKey, model: 'gpt-transcribe', maxFileBytes: MAX, audioOnly: false }, new File([blob], `${ad.library_ad_id}.mp4`, { type: 'video/mp4' }), { buffered: true });
  const body = await r.json().catch(() => null) as { text?: string; error?: { message?: string } } | null;
  if (!r.ok) throw new Error(body?.error?.message || `Transcrição falhou (${r.status}).`);
  const text = (body?.text ?? '').trim();
  const saved = await db.from('spy_library_ads').update({ transcript: text }).eq('id', ad.id).select('id');
  if (saved.error) throw new Error(saved.error.message);
  return text ? { text } : { text, motivo: 'não reconheci fala neste vídeo' };
}
