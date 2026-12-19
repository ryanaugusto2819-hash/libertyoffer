import { describe, expect, it } from 'vitest';
import { cleanSpyLink, detectSpyLinkKind, spyLinkSchema } from './spy-links';

describe('links do SPY', () => {
  it('reconhece o tipo de link', () => {
    expect(detectSpyLinkKind('https://www.instagram.com/reel/DAbc123/?igsh=xyz')).toBe('instagram');
    expect(detectSpyLinkKind('https://instagram.com/p/C1/')).toBe('instagram');
    expect(detectSpyLinkKind('https://www.facebook.com/ads/library/?id=4669353266642743')).toBe('biblioteca');
    expect(detectSpyLinkKind('https://www.facebook.com/helena.especialista')).toBe('outro');
    expect(detectSpyLinkKind('https://wa.me/5511999998888?text=Ol%C3%A1')).toBe('whatsapp');
    expect(detectSpyLinkKind('https://api.whatsapp.com/send?phone=5511999998888')).toBe('whatsapp');
    expect(detectSpyLinkKind('não é link')).toBe('outro');
  });
  it('limpa rastreio sem perder o que importa', () => {
    expect(cleanSpyLink(' https://www.instagram.com/reel/DAbc123/?igsh=xyz&utm_source=ig#x ')).toBe('https://www.instagram.com/reel/DAbc123/');
    expect(cleanSpyLink('https://www.facebook.com/ads/library/?id=1&country=BR')).toBe('https://www.facebook.com/ads/library/?id=1&country=BR');
  });
  it('recusa o que não é link', () => {
    expect(spyLinkSchema.safeParse({ url: 'javascript:alert(1)' }).success).toBe(false);
    expect(spyLinkSchema.parse({ url: ' https://wa.me/55 ' })).toEqual({ url: 'https://wa.me/55', notes: '' });
  });
});
