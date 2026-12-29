// Quem abre o site no instante de uma publicação pode guardar um "não encontrado" do arquivo novo (o servidor manda guardar por 1 ano).
// Baixa de novo o arquivo que falhou, ignorando o que o navegador guardou, e só então recarrega.
export const CHUNK_ERROR = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

/** No máximo 1x a cada 30 s. Devolve false quando já tentou há pouco. */
export function recoverChunks(message: string): boolean {
  const last = Number(sessionStorage.getItem('chunk-reload') || 0);
  if (Date.now() - last < 30_000) return false;
  sessionStorage.setItem('chunk-reload', String(Date.now()));
  void reloadFresh(message);
  return true;
}

async function reloadFresh(message: string) {
  const failed = message.match(/https?:\/\/[^\s'"]+\.(?:js|css)/g) ?? [];
  const loaded = performance.getEntriesByType('resource').map(e => e.name).filter(u => u.startsWith(`${location.origin}/assets/`));
  const refresh = Promise.allSettled([...new Set([...failed, ...loaded])].map(u => fetch(u, { cache: 'reload' })));
  await Promise.race([refresh, new Promise(r => setTimeout(r, 8_000))]);
  location.reload();
}
