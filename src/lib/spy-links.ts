// Links colados na Central de SPY: reconhece o tipo para o trabalhador do PC escolher o roteiro certo.
import { z } from 'zod';

export const spyLinkKinds = ['instagram', 'biblioteca', 'whatsapp', 'outro'] as const;
export type SpyLinkKind = (typeof spyLinkKinds)[number];
export const spyJobStatuses = ['aguardando', 'processando', 'concluida', 'erro'] as const;

/** Instagram (post/reel), Biblioteca de Anúncios da Meta ou WhatsApp (wa.me / api.whatsapp.com). */
export function detectSpyLinkKind(raw: string): SpyLinkKind {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return 'outro'; }
  const host = u.hostname.toLowerCase().replace(/^www\.|^m\./, '');
  if (host === 'instagram.com' || host === 'instagr.am') return 'instagram';
  if ((host === 'facebook.com' || host === 'fb.com') && u.pathname.startsWith('/ads/library')) return 'biblioteca';
  if (host === 'wa.me' || host === 'api.whatsapp.com' || host === 'whatsapp.com' || host === 'wa.link') return 'whatsapp';
  return 'outro';
}

/** Tira espaços e parâmetros de rastreio do Instagram (igsh, utm_*), para o mesmo link não entrar duas vezes. */
export function cleanSpyLink(raw: string): string {
  const u = new URL(raw.trim());
  for (const k of [...u.searchParams.keys()]) if (k === 'igsh' || k === 'igshid' || k === 'knvt' || k === 'jplx' || k.startsWith('utm_')) u.searchParams.delete(k);
  u.hash = '';
  return u.toString();
}

export const spyLinkSchema = z.object({
  url: z.string().trim().max(2000).refine(v => /^https?:\/\//i.test(v), 'Cole um link que comece com http:// ou https://'),
  notes: z.string().trim().max(2000).default(''),
  whatsapp: z.string().trim().max(40).default('').refine(v => !v || v.replace(/\D/g, '').length >= 10, 'Número de WhatsApp incompleto (coloque DDD e, se for de fora, o DDI)'),
  message: z.string().trim().max(1000).default(''),
});
