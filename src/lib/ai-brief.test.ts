import { describe, expect, it } from 'vitest';
import { briefMissing, emptyBrief, languageOf, offerPrice, readBrief } from './ai-brief';

describe('briefing da IA', () => {
  it('lê demandas antigas, sem briefing, com os valores padrão', () => { expect(readBrief({})).toEqual(emptyBrief()); expect(readBrief({ task: 'invalida' })).toEqual(emptyBrief()); });
  it('avisa o que falta conforme a tarefa', () => {
    expect(briefMissing(emptyBrief(), { reference: false, material: false })).toEqual(['o que fazer', 'o preço']);
    const b = { ...emptyBrief(), task: 'bruto' as const, price: 'R$ 10' };
    expect(briefMissing(b, { reference: true, material: false })).toEqual(['o vídeo para editar']);
    expect(briefMissing(b, { reference: false, material: true })).toEqual([]);
  });
  it('puxa idioma e preço da oferta', () => { expect(languageOf('México')).toBe('Espanhol (México)'); expect(offerPrice({ currency: 'MXN', sale_price: 1500 })).toBe('MXN $ 1.500'); expect(offerPrice({ currency: 'MXN', sale_price: 0 })).toBe(''); });
});
