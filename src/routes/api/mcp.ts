import { createFileRoute } from '@tanstack/react-router';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'authorization, x-api-key, content-type, mcp-protocol-version, mcp-session-id' };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
const error = (code: number, message: string, status: number) => json({ jsonrpc: '2.0', id: null, error: { code, message } }, status);

export const Route = createFileRoute('/api/mcp')({ server: { handlers: {
  OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
  GET: async () => error(-32000, 'Use POST. Este servidor não abre streams.', 405),
  POST: async ({ request }) => {
    const { authenticate, userClient } = await import('@/lib/mcp/auth.server');
    const { handleMessage } = await import('@/lib/mcp/protocol');
    const { tools } = await import('@/lib/mcp/tools.server');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { removeStored } = await import('@/lib/storage-cleanup.server');
    let who: Awaited<ReturnType<typeof authenticate>>;
    try { who = await authenticate(request); } catch (e) { console.error('[mcp] login', e); return error(-32000, 'Não foi possível abrir a sessão do MCP.', 500); }
    if (!who) {
      const r = error(-32001, 'Não autorizado. Conecte com login ou use uma chave criada em Configurações > MCP.', 401);
      r.headers.set('WWW-Authenticate', `Bearer resource_metadata="${new URL(request.url).origin}/.well-known/oauth-protected-resource/api/mcp"`);
      return r;
    }
    const body = await request.json().catch(() => undefined);
    if (body === undefined) return error(-32700, 'JSON inválido.', 400);
    const { userId, token, keyId } = who;
    const ctx = { origin: new URL(request.url).origin, userId, token, db: userClient(token), admin: async () => supabaseAdmin, removeStored };
    const log = async (tool: string, args: unknown, failure?: string) => {
      const text = JSON.stringify(args);
      const r = await supabaseAdmin.from('mcp_logs').insert({ key_id: keyId, user_id: userId, tool, args: text.length > 20_000 ? { resumo: text.slice(0, 2000), cortado: true } : JSON.parse(text), ok: !failure, error: failure ?? null });
      if (r.error) console.error('[mcp] log', r.error.message);
    };
    if (Array.isArray(body)) {
      if (body.length > 20) return error(-32600, 'Envie no máximo 20 mensagens por vez.', 400);
      const out = [];
      for (const m of body) { const r = await handleMessage(m, tools, ctx, log); if (r) out.push(r); }
      return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
    }
    const r = await handleMessage(body, tools, ctx, log);
    return r ? json(r) : new Response(null, { status: 202, headers: CORS });
  },
} } });
