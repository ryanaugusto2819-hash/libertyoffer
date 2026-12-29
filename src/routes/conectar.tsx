import { useEffect, useMemo, useState } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { ShieldCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { drHead } from '@/lib/dr-head';
import { backTo, readAuthRequest } from '@/lib/mcp/oauth';
import { allowMcp } from '@/lib/mcp/oauth.functions';
import { keepReturn } from '@/lib/return-to';

export const Route = createFileRoute('/conectar')({ ssr: false, head: () => drHead('Conectar o Claude', 'Autorizar o Claude a usar o LibertyOffer.'), component: Page });
function Page() {
  const allow = useServerFn(allowMcp); const navigate = useNavigate();
  const query = useMemo(() => Object.fromEntries(new URLSearchParams(window.location.search)), []);
  const req = readAuthRequest(query, window.location.origin);
  const [email, setEmail] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => {
    if (data.session) { setEmail(data.session.user.email ?? ''); return; }
    keepReturn(window.location.pathname + window.location.search); void navigate({ to: '/auth', replace: true });
  }); }, [navigate]);
  return <div className="recovery-page"><Link to="/" className="brand"><span className="brand-mark">lo<span>↗</span></span><span>Liberty <strong>Offer</strong></span></Link>
    <div className="auth-form"><ShieldCheck className="text-primary" /><h2>{req.ok ? 'Conectar o Claude?' : 'Não foi possível conectar'}</h2>
      {!req.ok ? <p>{req.error}</p> : email === null ? <p>Verificando o seu login…</p> : <>
        <p>O Claude vai poder ver, criar, editar e excluir dados do LibertyOffer como <strong>{email}</strong>. Os dados voltam para <strong>{new URL(req.data.redirect_uri).host}</strong>.</p>
        <p className="muted text-sm">Você pode desligar quando quiser em Configurações → MCP.</p>
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
        <Button className="auth-submit" disabled={busy} onClick={async () => { setBusy(true); setError(''); try { window.location.assign((await allow({ data: query })).url); } catch (e) { setError(e instanceof Error ? e.message : 'Tente de novo.'); setBusy(false); } }}>{busy ? 'Conectando…' : 'Permitir'}</Button>
        <Button variant="ghost" className="auth-submit" disabled={busy} onClick={() => window.location.assign(backTo(req.data.redirect_uri, { error: 'access_denied', state: req.data.state }))}>Cancelar</Button>
      </>}</div></div>;
}
