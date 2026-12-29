import { createFileRoute } from '@tanstack/react-router';
import { serverDoc } from '@/lib/mcp/oauth';
const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' };
export const Route = createFileRoute('/.well-known/oauth-authorization-server')({ server: { handlers: { GET: async ({ request }) => Response.json(serverDoc(new URL(request.url).origin), { headers }) } } });
