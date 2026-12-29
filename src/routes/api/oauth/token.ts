import { createFileRoute } from '@tanstack/react-router';
export const Route = createFileRoute('/api/oauth/token')({ server: { handlers: { POST: async ({ request }) => {
  const { token } = await import('@/lib/mcp/oauth.server');
  const r = await token(new URLSearchParams(await request.text()));
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
} } } });
