import { z } from 'zod';

// Etiquetas do card do Spy: sem escolha à mão, vale a regra automática.
export const manualTagsSchema = z.object({
  scale: z.enum(['escalada', 'teste', 'nenhuma']).optional(),
  operation: z.enum(['nenhuma']).optional(),
  source: z.enum(['manual', 'biblioteca', 'nativo', 'nenhuma']).optional(),
  validated: z.enum(['sim', 'nenhuma']).optional(),
});
export type ManualTags = z.infer<typeof manualTagsSchema>;
export function readTags(v: unknown): ManualTags { const r = manualTagsSchema.safeParse(v ?? {}); return r.success ? r.data : {}; }

export type Scale = 'escalada' | 'teste' | null;
export type OfferTags = { scale: Scale; scaleHidden: boolean; operation: string; source: string; validated: string };
/** Junta o automático com o que foi escolhido à mão. */
export function resolveTags(manual: ManualTags, auto: { scale: Scale; operation: string; source: string; validatedAds: number }): OfferTags {
  const n = auto.validatedAds;
  return {
    scale: manual.scale ? (manual.scale === 'nenhuma' ? null : manual.scale) : auto.scale,
    scaleHidden: manual.scale === 'nenhuma',
    operation: manual.operation === 'nenhuma' ? '' : auto.operation,
    source: manual.source ? (manual.source === 'nenhuma' ? '' : manual.source) : auto.source,
    validated: manual.validated === 'nenhuma' ? '' : n > 0 ? `${n} VALIDADO${n === 1 ? '' : 'S'}` : manual.validated === 'sim' ? 'VALIDADO' : '',
  };
}
