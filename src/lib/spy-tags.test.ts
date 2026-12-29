import { describe, expect, it } from 'vitest';
import { readTags, resolveTags } from './spy-tags';
const auto = { scale: 'teste' as const, operation: 'nutra', source: 'manual', validatedAds: 2 };
describe('etiquetas do Spy', () => {
  it('sem escolha à mão vale o automático', () => expect(resolveTags({}, auto)).toEqual({ scale: 'teste', scaleHidden: false, operation: 'nutra', source: 'manual', validated: '2 VALIDADOS' }));
  it('troca e esconde', () => expect(resolveTags({ scale: 'escalada', operation: 'nenhuma', source: 'nenhuma', validated: 'nenhuma' }, auto)).toEqual({ scale: 'escalada', scaleHidden: false, operation: '', source: '', validated: '' }));
  it('coloca validado sem anúncio validado', () => expect(resolveTags({ scale: 'nenhuma', validated: 'sim' }, { ...auto, validatedAds: 0 })).toMatchObject({ scale: null, scaleHidden: true, validated: 'VALIDADO' }));
  it('ignora valor estranho', () => expect(readTags({ scale: 'x' })).toEqual({}));
});
