import { describe as group, expect, it } from 'vitest';
import { handleMessage, hideKeys, describe as info } from './protocol';
import { tools } from './tools.server';
import { downloadPublicFile, isPrivateAddress } from './remote-file.server';

const calls: any[] = []; const logs: any[] = [];
const A = '11111111-1111-4111-8111-111111111111';
function fakeDb(rows: Record<string, any>) {
  const chain = (table: string, op = 'select', payload?: any): any => new Proxy(() => {}, {
    get(_t, p: string) {
      if (p === 'then') { const r = { data: rows[table] ?? [], error: null, count: 1 }; return (ok: any) => Promise.resolve(r).then(ok); }
      return (...a: any[]) => {
        if (['insert', 'update', 'delete'].includes(p)) { calls.push({ table, op: p, payload: a[0] }); return chain(table, p, a[0]); }
        if (p === 'maybeSingle' || p === 'single') return Promise.resolve({ data: op === 'select' ? rows[table] : { id: A, ...payload }, error: null });
        return chain(table, op, payload);
      };
    },
  });
  return { from: (t: string) => chain(t), rpc: async (fn: string, args: any) => { calls.push({ rpc: fn, args }); return { data: rows['rpc:' + fn] ?? null, error: null }; }, storage: { from: () => ({ remove: async (p: string[]) => { calls.push({ removed: p }); return { error: null }; } }) } };
}
const run = (name: string, args: unknown, rows: Record<string, any> = {}) => handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, tools, { origin: 'https://x', userId: A, token: 't', db: fakeDb(rows), admin: async () => ({}), removeStored: async (p: string[]) => { calls.push({ removed: p }); return 0; } }, async (...l) => { logs.push(l); }) as Promise<any>;
const offer = { id: A, name: 'Oferta', product_name: '', niche: 'saúde', country: 'México', language: 'Espanhol', currency: 'MXN', sale_price: 999, product_type: 'physical', payment_model: '', sales_url: '', checkout_url: '', whatsapp_url: '', start_date: null, responsible_id: null, description: '', notes: '', status: 'Ideia', archived: false };

group('mcp', () => {
  it('descreve todas as ferramentas com esquema válido e nome único', () => {
    const list = tools.map(info);
    expect(new Set(list.map(t => t.name)).size).toBe(list.length);
    for (const t of list) { expect((t.inputSchema as any).type).toBe('object'); expect((t.inputSchema as any).additionalProperties).toBe(false); }
    console.log(list.length, 'ferramentas,', JSON.stringify(list).length, 'caracteres');
  });
  it('edita só o que mudou e preserva o resto', async () => {
    const r = await run('editar_oferta', { id: A, status: 'Em teste' }, { offers: offer });
    expect(r.result.isError).toBe(false);
    expect(calls.at(-1).payload).toMatchObject({ status: 'Em teste', niche: 'saúde', currency: 'MXN', start_date: null, archived: false });
    expect(logs.at(-1)[0]).toBe('editar_oferta');
  });
  it('recusa campo desconhecido, valor inválido e ferramenta inexistente', async () => {
    expect((await run('criar_oferta', { name: 'x', hack: 1 })).result.isError).toBe(true);
    expect((await run('criar_oferta', { name: 'x', sales_url: 'javascript:alert(1)' })).result.content[0].text).toMatch(/sales_url/);
    expect((await run('nada', {})).error.code).toBe(-32602);
  });
  it('cria demanda pelo mesmo caminho do app e escolhe o tipo', async () => {
    await run('criar_demanda', { title: 'T', offer_id: A, items: [{ name: 'a' }, { name: 'b' }] }, { demands: { id: A }, 'rpc:create_demand': A });
    expect(calls.find(c => c.rpc === 'create_demand').args.payload).toMatchObject({ kind: 'batch', priority: 'Média' });
  });
  it('exige o nome para excluir e limpa os arquivos', async () => {
    expect((await run('excluir_oferta', { id: A })).result.isError).toBe(true);
    const r = await run('excluir_oferta', { id: A, confirmation_name: 'Oferta' }, { 'rpc:delete_operational_offer': ['p1'] });
    expect(r.result.structuredContent.arquivos_removidos).toBe(1);
  });
  it('lança e edita performance e anúncio spy a partir de linhas do banco', async () => {
    expect((await run('lancar_performance', { offer_id: A, date: '2026-12-16', currency: 'MXN', revenue: 10 })).result.isError).toBe(false);
    const spy = { id: A, name: 'n', platform: '', original_url: '', library_url: '', copy: '', hook: '', cta: '', country: '', language: '', niche: '', product: '', offer_id: null, spy_offer_id: null, captured_at: '2026-12-16', notes: '', tags: [], archived: false, created_by: A };
    expect((await run('editar_anuncio_spy', { id: A, hook: 'novo' }, { spy_references: spy })).result.isError).toBe(false);
    expect(calls.at(-1).payload.created_by).toBeUndefined();
  });
  it('registra captura do SPY pela função do banco e valida o pacote', async () => {
    const pacote = { oferta: { page_name: 'Helena', ad_text: 'PAGUE SOMENTE NA ENTREGA', whatsapp_phone: '(11) 99999-8888', pais: 'BR' }, paginas: [{ page_id: '544261512107297', active_ads: 66 }], anuncios: [{ library_ad_id: '4669353266642743', reach: 12500 }] };
    const ok: any = await run('registrar_captura_spy', pacote, { 'rpc:ingest_spy_capture': { spy_offer_id: A, criada: true } });
    expect(ok.result.isError).toBeFalsy();
    expect(calls.at(-1)).toEqual({ rpc: 'ingest_spy_capture', args: { payload: pacote } });
    const bad: any = await run('registrar_captura_spy', { paginas: [{ page_id: 'abc' }] });
    expect(bad.result.isError).toBe(true);
    await run('revisar_oferta_spy', { id: A, decisao: 'reprovada' });
    expect(calls.at(-1)).toEqual({ rpc: 'review_spy_offer', args: { target_spy: A, decision: 'reprovada' } });
  });
  it('fila de links: limpa, classifica e entrega ao trabalhador', async () => {
    const add: any = await run('adicionar_link_spy', { url: 'https://www.instagram.com/reel/DAbc/?igsh=1' });
    expect(add.result.isError).toBeFalsy();
    expect(calls.at(-1)).toMatchObject({ table: 'spy_jobs', op: 'insert', payload: { url: 'https://www.instagram.com/reel/DAbc/', kind: 'instagram' } });
    expect((await run('adicionar_link_spy', { url: 'javascript:alert(1)' })).result.isError).toBe(true);
    const next: any = await run('pegar_proximo_link_spy', {}, { 'rpc:claim_spy_job': [] });
    expect(JSON.parse(next.result.content[0].text)).toEqual({ link: null });
    await run('concluir_link_spy', { id: A, ok: false, erro: 'Instagram pediu login' });
    expect(calls.at(-1)).toEqual({ rpc: 'finish_spy_job', args: { target: A, ok: false, result_offer: null, message: 'Instagram pediu login' } });
  });
  it('valida o anúncio de origem pela função do banco', async () => {
    await run('validar_origem_spy', { id: A, resultado: 'confirmada', library_ad_id: '1531171235544748', observacao: 'texto igual' });
    expect(calls.at(-1)).toEqual({ rpc: 'set_spy_offer_origin', args: { target_spy: A, result: 'confirmada', library_ad: '1531171235544748', observation: 'texto igual' } });
    expect((await run('validar_origem_spy', { id: A, resultado: 'talvez' })).result.isError).toBe(true);
  });
  it('bloqueia endereços internos', async () => {
    for (const ip of ['127.0.0.1', '10.1.1.1', '169.254.169.254', '192.168.0.1', '172.20.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) expect(isPrivateAddress(ip)).toBe(true);
    for (const ip of ['8.8.8.8', '2606:4700::1111']) expect(isPrivateAddress(ip)).toBe(false);
    await expect(downloadPublicFile('http://example.com/a.mp4')).rejects.toThrow(/https/);
    await expect(downloadPublicFile('https://127.0.0.1/a.mp4')).rejects.toThrow(/público/);
  });
  it('apaga chaves das mensagens de erro', () => {
    expect(hideKeys('"sb_secret_abcDEF\nabcdefghijklmnopqrst" is invalid')).toBe('"sb_secret_***" is invalid');
    expect(hideKeys('sk-proj-abcdef123456 e task-manager')).toBe('sk-*** e task-manager');
  });
});
