import { createFileRoute } from '@tanstack/react-router';
import { resourceDoc } from '@/lib/mcp/oauth';
const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' };
export const Route = createFileRoute('/.well-known/oauth-protected-resource/api/mcp')({ server: { handlers: { GET: async ({ request }) => Response.json(resourceDoc(new URL(request.url).origin), { headers }) } } });
