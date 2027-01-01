import { describe, expect, it } from 'vitest';
import { hookGroups, splitHook } from './ad-hooks';

const ads = (...names: string[]) => names.map((name) => ({ id: name, name }));
const shape = (...names: string[]) => hookGroups(ads(...names)).map((g) => [g.name, g.ads.map((a) => a.name)]);

describe('hooks do mesmo criativo', () => {
  it('reconhece os jeitos de escrever', () => {
    for (const n of ['AD06-H3', 'AD06.H3', 'AD06 h3', 'AD06H3', 'AD06 - HOOK 3', 'AD06_H03']) expect(splitHook(n)).toEqual({ base: 'AD06', hook: 3 });
    for (const n of ['AD06', 'IMG10', 'TECH2', 'H2', 'ADT36', 'PODV7', 'AD06-H']) expect(splitHook(n)).toBeNull();
  });
  it('agrupa e ordena pelos hooks', () => {
    expect(shape('AD06-H3', 'AD02.H2', 'AD06-H1', 'AD03', 'AD02.H1', 'AD06-H2')).toEqual([['AD06', ['AD06-H1', 'AD06-H2', 'AD06-H3']], ['AD02', ['AD02.H1', 'AD02.H2']]]);
  });
  it('junta o original e ignora zero à esquerda', () => { expect(shape('AD6-H2', 'AD06')).toEqual([['AD6', ['AD06', 'AD6-H2']]]); });
  it('não agrupa hook sozinho nem nomes repetidos sem hook', () => { expect(shape('AD06-H1', 'AD07', 'AD10', 'AD1')).toEqual([]); expect(shape('AD07', 'AD7')).toEqual([]); });
});
