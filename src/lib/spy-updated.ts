const DIA = 86_400_000;
/** "Atualizado hoje às 13:35", "ontem" ou "há X dias", contando por dia do calendário. */
export function updatedLabel(iso: string | null | undefined, now = new Date()): { text: string; days: number | null } {
  if (!iso) return { text: 'Ainda não atualizado', days: null };
  const d = new Date(iso); const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.max(0, Math.round((day(now) - day(d)) / DIA));
  if (days === 0) return { text: `Atualizado hoje às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`, days };
  return { text: days === 1 ? 'Atualizado ontem' : `Atualizado há ${days} dias`, days };
}
