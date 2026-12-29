import { expect, it } from 'vitest';
import { updatedLabel } from './spy-updated';
const now = new Date(2026, 11, 29, 19, 0);
it('mostra quando a oferta foi atualizada', () => {
  expect(updatedLabel(new Date(2026, 11, 29, 13, 35).toISOString(), now).text).toBe('Atualizado hoje às 13:35');
  expect(updatedLabel(new Date(2026, 11, 28, 23, 50).toISOString(), now).text).toBe('Atualizado ontem');
  expect(updatedLabel(new Date(2026, 11, 21, 0, 1).toISOString(), now)).toEqual({ text: 'Atualizado há 8 dias', days: 8 });
  expect(updatedLabel(null, now).days).toBeNull();
});
