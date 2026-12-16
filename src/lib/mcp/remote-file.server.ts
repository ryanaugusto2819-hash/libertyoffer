// Baixa um arquivo público da internet com limites: só https, sem endereços internos e até 50 MB.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { ToolError } from './protocol';

export const MAX_BYTES = 50 * 1024 * 1024;

export function isPrivateAddress(ip: string): boolean {
  const v = ip.toLowerCase();
  if (isIP(v) === 6) {
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped?.[1]) return isPrivateAddress(mapped[1]);
    return !/^[23]/.test(v); // só endereços globais (2000::/3)
  }
  const [a = 0, b = 0] = v.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
}

async function check(url: URL) {
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw new ToolError('Use um link https público.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((x) => x.address);
  if (!ips.length || ips.some(isPrivateAddress)) throw new ToolError('Este link não aponta para um endereço público.');
}

export async function downloadPublicFile(link: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string; name: string }> {
  let url = new URL(link);
  for (let hop = 0; hop < 5; hop++) {
    await check(url);
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(120_000) });
    const next = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && next) { url = new URL(next, url); continue; }
    if (!res.ok || !res.body) throw new ToolError(`Não foi possível baixar o arquivo (HTTP ${res.status}).`);
    if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) throw new ToolError('O arquivo passa de 50 MB.');
    const parts: Uint8Array[] = []; let size = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) { await reader.cancel(); throw new ToolError('O arquivo passa de 50 MB.'); }
      parts.push(value);
    }
    const bytes = new Uint8Array(size); let at = 0;
    for (const part of parts) { bytes.set(part, at); at += part.length; }
    return { bytes, type: (res.headers.get('content-type') ?? '').split(';')[0]!.trim(), name: decodeURIComponent(url.pathname.split('/').pop() || 'arquivo') };
  }
  throw new ToolError('O link redireciona vezes demais.');
}
