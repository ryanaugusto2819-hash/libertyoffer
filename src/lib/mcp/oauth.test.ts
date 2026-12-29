import { describe, expect, it } from 'vitest';
import { backTo, CALLBACKS, readAuthRequest } from './oauth';
const o = 'https://site.app';
const good = { response_type: 'code', client_id: 'c', redirect_uri: CALLBACKS[0], code_challenge: 'a'.repeat(43), code_challenge_method: 'S256', state: 'x', resource: `${o}/api/mcp` };
describe('login do MCP', () => {
  it('aceita o pedido do Claude', () => expect(readAuthRequest(good, o).ok).toBe(true));
  it('recusa outro endereço de volta', () => { for (const redirect_uri of ['https://mau.com/api/mcp/auth_callback', 'https://claude.ai.mau.com/api/mcp/auth_callback', `${CALLBACKS[0]}/../x`, '']) expect(readAuthRequest({ ...good, redirect_uri }, o).ok).toBe(false); });
  it('exige PKCE S256', () => { expect(readAuthRequest({ ...good, code_challenge_method: 'plain' }, o).ok).toBe(false); expect(readAuthRequest({ ...good, code_challenge: '' }, o).ok).toBe(false); });
  it('recusa outro servidor', () => expect(readAuthRequest({ ...good, resource: 'https://outro.app/api/mcp' }, o).ok).toBe(false));
  it('monta a volta', () => expect(backTo(CALLBACKS[0]!, { code: 'k', state: 'a b' })).toBe(`${CALLBACKS[0]}?code=k&state=a+b`));
});
