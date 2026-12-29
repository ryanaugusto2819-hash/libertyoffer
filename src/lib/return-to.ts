// Depois do login, volta para a tela de conexão que pediu o login (só ela).
const KEY = 'dr-voltar';
export function keepReturn(path: string) { try { sessionStorage.setItem(KEY, path); } catch { /* sem armazenamento */ } }
export function takeReturn(): string | null { try { const v = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); return v?.startsWith('/conectar?') ? v : null; } catch { return null; } }
