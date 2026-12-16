import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { createMcpKey, listMcpKeys, revokeMcpKey } from '@/lib/mcp-keys.functions';
import { errorMessage, Field } from './common';

async function testKey(endpoint: string, key: string): Promise<number> {
  const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'resumo_geral', arguments: {} } }) });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.error || body?.result?.isError) throw new Error(body?.error?.message || body?.result?.content?.[0]?.text || `Erro ${res.status}`);
  return res.status;
}
const when = (v: string | null) => v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca';

export function McpKeys() {
  const list = useServerFn(listMcpKeys), create = useServerFn(createMcpKey), revoke = useServerFn(revokeMcpKey);
  const qc = useQueryClient();
  const keys = useQuery({ queryKey: ['mcp-keys'], queryFn: () => list() });
  const [fresh, setFresh] = useState(''); const [busy, setBusy] = useState(false); const [status, setStatus] = useState(''); const [confirming, setConfirming] = useState('');
  const endpoint = typeof window === 'undefined' ? '' : `${window.location.origin}/api/mcp`;
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); toast.success('Copiado'); } catch { toast.error('Selecione o texto e copie'); } };
  return <section className="settings-section"><h2>MCP</h2>
    <p className="muted text-sm mb-4">Conecte um assistente de IA para usar o LibertyOffer por você. A chave tem os mesmos poderes da sua conta de administrador, inclusive excluir e convidar. Não compartilhe.</p>
    <Field label="Endereço do servidor"><div className="flex gap-2"><Input readOnly value={endpoint} /><Button type="button" variant="outline" size="icon" title="Copiar endereço" onClick={() => copy(endpoint)}><Copy /></Button></div></Field>
    {fresh && <div className="mt-4"><Field label="Sua chave nova (aparece só agora)"><div className="flex gap-2"><Input readOnly value={fresh} onFocus={e => e.currentTarget.select()} /><Button type="button" variant="outline" size="icon" title="Copiar chave" onClick={() => copy(fresh)}><Copy /></Button></div></Field><p className="muted text-sm mt-2">{status}</p></div>}
    <form className="mt-4 flex items-end gap-2" onSubmit={async e => {
      e.preventDefault(); const form = e.currentTarget; setBusy(true);
      try {
        const { key } = await create({ data: { name: String(new FormData(form).get('name')) } });
        setFresh(key); setStatus('Testando a chave…'); form.reset();
        try { await testKey(endpoint, key); setStatus('Chave testada e funcionando. Envie no cabeçalho Authorization: Bearer <chave>.'); } catch (cause) { setStatus(`A chave foi criada, mas o teste falhou: ${errorMessage(cause)}`); }
        await qc.invalidateQueries({ queryKey: ['mcp-keys'] });
      } catch (cause) { toast.error(errorMessage(cause)); } finally { setBusy(false); }
    }}><Field label="Nome da chave"><Input name="name" required maxLength={80} placeholder="Ex.: Grok Bot" /></Field><Button disabled={busy}><KeyRound />Gerar chave</Button></form>
    {!!keys.data?.length && <dl className="details-list mt-4">{keys.data.map(k => <div key={k.id}><dt>{k.name} <span className="muted">({k.prefix}…)</span></dt><dd className="flex items-center gap-3">Último uso: {when(k.last_used_at)}<Button type="button" size="sm" variant={confirming === k.id ? 'destructive' : 'ghost'} title="Revogar chave" onClick={async () => {
      if (confirming !== k.id) { setConfirming(k.id); return; }
      try { await revoke({ data: { id: k.id } }); setConfirming(''); await qc.invalidateQueries({ queryKey: ['mcp-keys'] }); toast.success('Chave revogada'); } catch (cause) { toast.error(errorMessage(cause)); }
    }}><Trash2 />{confirming === k.id ? 'Confirmar' : 'Revogar'}</Button></dd></div>)}</dl>}
    {keys.error && <p className="text-destructive text-sm mt-3">{errorMessage(keys.error)}</p>}
  </section>;
}
