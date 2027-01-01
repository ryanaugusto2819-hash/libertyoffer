// Variações de hook do mesmo criativo: AD06-H1, AD06.H2 e AD06 H3 são o criativo AD06.

/** Mesma regra do banco (creative_key): sem símbolos e sem zero à esquerda. AD06 = AD6. */
const key = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/([A-Z])0+([0-9])/g, '$1$2');

/** null quando o nome não termina em hook. O criativo precisa acabar em número, para "TECH2" não virar hook. */
export function splitHook(name: string): { base: string; hook: number } | null {
  const m = /^(.*\d)[\s._-]*H(?:OOK)?[\s._-]*(\d{1,2})$/i.exec(name.trim());
  return m ? { base: m[1]!, hook: Number(m[2]) } : null;
}

export type HookGroup<T> = { id: string; name: string; ads: T[] };
/** Junta os anúncios com a mesma base. Só vira grupo com 2 ou mais, e o original sem hook (AD06) entra junto. */
export function hookGroups<T extends { id: string; name: string }>(ads: readonly T[]): HookGroup<T>[] {
  const found = new Map<string, HookGroup<T> & { hooks: number }>();
  for (const ad of ads) {
    const s = splitHook(ad.name); const base = s?.base ?? ad.name.trim(); const k = key(base);
    if (!k) continue;
    const g = found.get(k) ?? { id: `hooks:${k}`, name: base, ads: [], hooks: 0 };
    g.ads.push(ad); if (s) g.hooks++;
    found.set(k, g);
  }
  return [...found.values()].filter((g) => g.hooks > 0 && g.ads.length > 1)
    .map(({ id, name, ads: list }) => ({ id, name, ads: [...list].sort((a, b) => (splitHook(a.name)?.hook ?? 0) - (splitHook(b.name)?.hook ?? 0)) }));
}
