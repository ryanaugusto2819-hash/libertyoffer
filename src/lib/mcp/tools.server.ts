// Ferramentas do MCP. As gravações passam pelos mesmos esquemas e funções do banco que a tela usa.
import * as z from 'zod/v4';
import { demandSchema, inviteSchema, itemSchema, itemStatuses, offerSchema, offerStatuses, priorities, roles, validateFile, batchProgress } from '../dr-schemas';
import { currencies, financialMetrics, markCovered, performanceSchema, publicationSchema, reviewSchema, spyOfferSchema, spySchema } from '../operations-schemas';
import { downloadPublicFile, MAX_BYTES } from './remote-file.server';
import { ToolError, hideKeys, type Ctx, type Tool } from './protocol';
import { cleanSpyLink, detectSpyLinkKind, spyJobStatuses, spyLinkSchema } from '../spy-links';
import { analyzeSpyScreen } from '../spy-vision.server';
import { LT_DEFAULT, pickKeywords, waitReason, type LtConfig, type LtKeyword } from '../low-ticket';

const BUCKET = 'dr-files';
const id = (what: string) => z.uuid().describe(`ID ${what}`);
const day = (d: string) => z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Use AAAA-MM-DD').describe(`${d} (AAAA-MM-DD)`);
const str = (d: string) => z.string().describe(d);
const limit = z.int().min(1).max(200).default(50).describe('Máximo de registros');
const page = z.int().min(1).default(1);
const archived = z.boolean().default(false).describe('true mostra só os arquivados');
const perf = ['Não testado', 'Em teste', 'Vencedor', 'Perdedor', 'Pausado'] as const;

/** Desembrulha a resposta do banco, transformando erro em mensagem. */
async function get<T = any>(q: PromiseLike<{ data: any; error: { message: string } | null }>): Promise<T> {
  const r = await q;
  if (r.error) throw new ToolError(r.error.message);
  return r.data as T;
}
async function one(q: any, what: string): Promise<any> {
  const row = await get(q.maybeSingle());
  if (!row) throw new ToolError(`${what} não encontrado(a) ou sem acesso.`);
  return row;
}
const ltPages = z.array(z.object({ page_id: z.string().regex(/^\d+$/), page_name: z.string().max(200).default(''), decisao: z.enum(['low_ticket', 'descartada', 'sem_escala', 'sem_dados']), produto: z.string().max(200).default(''), motivo: z.string().max(300).default(''), alcance: z.int().min(0).nullable().default(null), anuncios: z.int().min(0).nullable().default(null), dias: z.int().min(0).nullable().default(null), rever_em_dias: z.number().min(0).max(120).optional() }));
/** Guarda a decisão de cada página e quando vale olhar de novo. */
async function saveLtPages(db: any, country: 'BR' | 'MX', pages: any[]) {
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const recheck: Record<string, string | null> = { low_ticket: null, descartada: iso(60), sem_escala: iso(5), sem_dados: iso(0.1) };
  const rows = [...new Map(pages.map(p => [p.page_id, p])).values()];
  for (let i = 0; i < rows.length; i += 500) await get(db.from('lt_pages').upsert(rows.slice(i, i + 500).map(p => ({ page_id: p.page_id, country, page_name: p.page_name, decision: p.decisao, product: p.produto, reason: p.motivo, reach: p.alcance, active_ads: p.anuncios, days: p.dias, recheck_at: p.rever_em_dias !== undefined ? iso(p.rever_em_dias) : recheck[p.decisao], updated_at: new Date().toISOString() })), { onConflict: 'page_id,country' }).select('page_id'));
}
/** Grava palavras inteligentes novas (sem repetir as que já existem no país). */
async function addSmartKeywords(db: any, country: 'BR' | 'MX', terms: string[], note: string): Promise<number> {
  if (!terms.length) return 0;
  const has = new Set((await get<any[]>(db.from('lt_keywords').select('term').eq('country', country).limit(2000))).map(k => k.term.toLowerCase()));
  const rows: any[] = [];
  for (const raw of terms) { const term = raw.replace(/\s+/g, ' ').trim(); if (term.length >= 2 && !has.has(term.toLowerCase())) { has.add(term.toLowerCase()); rows.push({ term, country, source: 'inteligente', note }); } }
  if (rows.length) await get(db.from('lt_keywords').insert(rows).select('id'));
  return rows.length;
}
const search = (v: string) => `%${v.replace(/[%_\\,()]/g, ' ').trim()}%`;
const range = (q: any, a: { limite: number; pagina: number }) => q.range((a.pagina - 1) * a.limite, a.pagina * a.limite - 1);
/** Junta o registro atual com o que mudou; null vira '' onde o esquema do app espera texto. */
const merge = (row: any, changes: any, blank: string[] = []) => {
  const base: any = { ...row };
  for (const k of blank) base[k] = base[k] ?? '';
  for (const [k, v] of Object.entries(changes)) if (v !== undefined) base[k] = v;
  return base;
};
const orNull = (o: any, keys: string[]) => { const r = { ...o }; for (const k of keys) r[k] = r[k] || null; return r; };
async function removeFiles(ctx: Ctx, paths: (string | null)[] | string | null) {
  const list = (Array.isArray(paths) ? paths : [paths]).filter(Boolean) as string[];
  const pending = await ctx.removeStored(list);
  return { excluido: true, arquivos_removidos: list.length - pending, arquivos_pendentes: pending };
}

// ---------- Arquivos ----------
const target = {
  offer_id: id('da oferta').optional(), demand_id: id('da demanda').optional(), item_id: id('do criativo').optional(),
  spy_id: id('do anúncio SPY').optional(), spy_offer_id: id('da oferta SPY').optional(),
  spy_section: z.enum(['ads', 'whatsapp_flow', 'deliverables', 'cover']).default('ads').describe('Só para spy_offer_id'),
  purpose: z.enum(['reference', 'final', 'product', 'ad']).default('reference').describe('ad = capa ou vídeo de um anúncio da oferta; final = nova versão de um criativo (exige item_id); product = material do produto da oferta'),
};
const MIME: Record<string, string> = { mp4: 'video/mp4', mov: 'video/quicktime', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf', txt: 'text/plain', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ogg: 'audio/ogg', opus: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4' };
const extOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';

async function registerFile(ctx: Ctx, a: any, name: string, size: number) {
  const ids = ['offer_id', 'demand_id', 'item_id', 'spy_id', 'spy_offer_id'].filter((k) => a[k]);
  if (ids.length !== 1) throw new ToolError('Informe exatamente um destino: offer_id, demand_id, item_id, spy_id ou spy_offer_id.');
  if (a.purpose === 'final' && !a.item_id) throw new ToolError('Versão final exige item_id.');
  validateFile(name, size);
  const row = { name: name.slice(0, 255), mime_type: MIME[extOf(name)] ?? 'application/octet-stream', size_bytes: size, purpose: a.purpose, spy_section: a.spy_section, offer_id: a.offer_id ?? null, demand_id: a.demand_id ?? null, item_id: a.item_id ?? null, spy_id: a.spy_id ?? null, spy_offer_id: a.spy_offer_id ?? null, path: `${ctx.userId}/${crypto.randomUUID()}.${extOf(name)}`, uploaded_by: ctx.userId };
  return get(ctx.db.from('files').insert(row).select('id,path,mime_type').single());
}
async function finishFile(ctx: Ctx, fileId: string) {
  const f = await one(ctx.db.from('files').select('*').eq('id', fileId), 'Arquivo');
  const there = await ctx.db.storage.from(BUCKET).createSignedUrl(f.path, 60);
  if (there.error) throw new ToolError('O envio do arquivo ainda não terminou.');
  const version = f.purpose === 'final' && f.item_id ? await get(ctx.db.rpc('append_creative_version', { target_item: f.item_id, target_file: f.id })) : null;
  const status = version ? await sendToApproval(ctx, f.item_id, version) : null;
  return { arquivo_id: f.id, nome: f.name, ...(version ? { versao_id: version, status } : {}) };
}
/** Versão final entregue pela IA: o criativo vai sozinho para "Aguardando aprovação" e os administradores são avisados. */
async function sendToApproval(ctx: Ctx, itemId: string, versionId: unknown): Promise<string> {
  const item = await one(ctx.db.from('demand_items').select('status').eq('id', itemId), 'Criativo');
  // Criativo cancelado fica como está; versão que já foi revisada não volta para a fila se o envio for repetido.
  const reviews = await get(ctx.db.from('creative_reviews').select('id').eq('version_id', versionId).limit(1)) as unknown[];
  if (item.status === 'Cancelado' || item.status === 'Aguardando aprovação' || reviews.length) return item.status;
  return (await one(ctx.db.from('demand_items').update({ status: 'Aguardando aprovação' }).eq('id', itemId).select('status'), 'Criativo')).status;
}
async function storeFile(ctx: Ctx, a: any, name: string, bytes: Uint8Array) {
  const saved = await registerFile(ctx, a, name, bytes.length);
  const up = await ctx.db.storage.from(BUCKET).upload(saved.path, bytes, { contentType: saved.mime_type, upsert: false });
  if (up.error) { await ctx.db.from('files').delete().eq('id', saved.id); throw new ToolError(`Falha ao guardar o arquivo: ${up.error.message}`); }
  return finishFile(ctx, saved.id);
}
const FILE_COLS = 'id,name,mime_type,size_bytes,purpose,offer_id,demand_id,item_id,spy_id,spy_offer_id,spy_section,uploaded_by,created_at';

async function requireAdmin(ctx: Ctx) {
  if (await get(ctx.db.rpc('has_role', { _user_id: ctx.userId, _role: 'admin' })) !== true) throw new ToolError('Apenas administradores podem fazer isso.');
}
async function sendInvite(ctx: Ctx, email: string) {
  const r = await (await ctx.admin()).auth.admin.inviteUserByEmail(email, { redirectTo: `${ctx.origin}/reset-password` });
  return r.error as { message: string } | null;
}

const offerFields = {
  name: str('Nome da oferta'), product_name: str('Produto'), niche: str('Nicho'), country: str('País'), language: str('Idioma'),
  currency: z.enum(currencies), sale_price: z.number().min(0).describe('Preço de venda'), product_type: z.enum(['digital', 'physical']),
  payment_model: str('Modelo de pagamento'), sales_url: str('Link da página de vendas'), checkout_url: str('Link do checkout'), whatsapp_url: str('Link do WhatsApp'),
  start_date: day('Data de início; vazio limpa'), responsible_id: str('ID do responsável (listar_equipe); vazio limpa'),
  description: str('Descrição'), notes: str('Observações'), status: z.enum(offerStatuses),
};
const itemFields = {
  name: str('Nome do criativo'), assigned_to: str('ID do editor responsável (precisa ter a função editor); vazio deixa sem responsável'), hook: str('Gancho'), copy: str('Copy completa'),
  instructions: str('Instruções de edição'), format: str('Formato, ex.: 9:16'), language: str('Idioma'), due_date: day('Prazo; vazio limpa'),
};
const spyOfferFields = {
  name: str('Nome'), product: str('Produto'), niche: str('Nicho'), country: str('País'), language: str('Idioma'), library_url: str('Link da biblioteca de anúncios'),
  sales_url: str('Link da página de vendas'), whatsapp_url: str('Link do WhatsApp'), notes: str('Observações'), archived: z.boolean(),
};
const spyAdFields = {
  name: str('Nome do anúncio'), platform: str('Plataforma, ex.: Facebook, TikTok'), original_url: str('Link do anúncio'), library_url: str('Link na biblioteca de anúncios'), copy: str('Copy'), hook: str('Gancho'), cta: str('Chamada para ação'),
  country: str('País'), language: str('Idioma'), niche: str('Nicho'), product: str('Produto'), offer_id: z.uuid().nullable().describe('Oferta operacional ligada'), spy_offer_id: z.uuid().nullable().describe('Oferta SPY a que pertence'),
  captured_at: day('Data da captura'), notes: str('Observações'), tags: z.array(z.string()).describe('Etiquetas'), archived: z.boolean(),
};
const pubFields = {
  version_id: id('da versão aprovada do criativo'), ad_id: str('ID do anúncio na plataforma'), ad_url: str('Link do anúncio'), campaign: str('Campanha'), ad_set: str('Conjunto de anúncios'),
  published_at: day('Data da publicação'), status: z.enum(['Publicado', 'Pausado', 'Encerrado']),
};
const perfFields = {
  offer_id: id('da oferta'), item_id: z.uuid().nullable().describe('Criativo; null lança na oferta inteira'), date: day('Dia do resultado'), currency: z.enum(currencies),
  ad_spend: z.number().min(0).describe('Gasto com anúncios'), revenue: z.number().min(0).describe('Receita'), orders: z.int().min(0).describe('Pedidos'), leads: z.int().min(0),
  product_cost: z.number().min(0), delivery_cost: z.number().min(0), payment_fees: z.number().min(0), other_cost: z.number().min(0),
  conversion_currency: z.enum(currencies).nullable().describe('Moeda de conversão (junto com a taxa)'), conversion_rate: z.number().positive().nullable(), archived: z.boolean().describe('true tira o lançamento dos resultados'),
};
const partial = (shape: any) => Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, (v as z.ZodType).optional()])) as any;

// Pacote da captura do SPY (ver docs/spy-fluxo-formato.md). Tudo opcional: cada etapa manda o que tem.
const digits = (d: string) => z.string().regex(/^\d+$/, 'Só números').describe(d);
const spyCaptureShape = {
  oferta: z.object({
    spy_offer_id: z.uuid().optional().describe('Quando já se sabe qual oferta é'),
    nome: z.string().max(200).optional(), page_name: z.string().max(200).optional().describe('Nome/@ do perfil no Instagram'),
    ad_text: z.string().max(5000).optional().describe('Texto do anúncio'), whatsapp_phone: z.string().max(40).optional().describe('Número do WhatsApp do anunciante (qualquer formato)'),
    whatsapp_prefill: z.string().max(1000).optional().describe('Mensagem pronta do anúncio'), search_term: z.string().max(200).optional().describe('Termo usado no aquecimento'),
    source: z.enum(['nativo', 'biblioteca', 'manual']).optional(), nicho: z.string().max(100).optional(), produto: z.string().max(200).optional(),
    pais: z.string().max(40).optional().describe('BR, MX... (define o DDI de números sem +)'), idioma: z.string().max(40).optional(),
    sales_url: z.string().max(2000).optional().describe('Página de vendas para onde o anúncio leva'), library_url: z.string().max(2000).optional(), post_url: z.string().max(2000).optional().describe('Link do post/anúncio no Instagram (a IA pega a capa do vídeo por ele)'), notas: z.string().max(5000).optional(), ai_tags: z.record(z.string(), z.unknown()).optional().describe('Tags da IA (nicho, ângulo, preço...)'),
  }).optional(),
  paginas: z.array(z.object({
    page_id: digits('ID da página no Facebook'), page_name: z.string().max(200).optional(), library_url: z.string().max(2000).optional(),
    active_ads: z.int().min(0).optional().describe('Anúncios ativos na página'), currency: z.string().max(10).optional(),
  })).max(50).optional(),
  anuncios: z.array(z.object({
    library_ad_id: digits('ID do anúncio na Biblioteca'), page_id: z.string().max(40).optional(), title: z.string().max(500).optional(),
    snapshot_url: z.string().max(2000).optional(), started_on: day('Início da veiculação').optional(), active: z.boolean().optional(),
    reach: z.int().min(0).optional().describe('Alcance'), demographics: z.record(z.string(), z.unknown()).optional().describe('Segmentação: idade, gênero, local'),
    file_id: z.uuid().optional().describe('Vídeo/imagem já enviado com preparar_envio/concluir_envio (spy_offer_id, seção ads)'),
    body_text: z.string().max(10000).optional().describe('Texto do anúncio'), cta_text: z.string().max(100).optional(), link_url: z.string().max(2000).optional(),
    display_format: z.string().max(40).optional().describe('VIDEO, IMAGE, DCO...'), platforms: z.array(z.string().max(40)).max(10).optional(),
    impressions_text: z.string().max(60).optional().describe('Faixa de impressões mostrada pela Biblioteca'), impressions_index: z.int().min(0).optional(),
    cover_url: z.string().max(4000).optional().describe('Capa do vídeo/imagem (link da Meta)'), video_url: z.string().max(4000).optional().describe('Vídeo (link da Meta, vence em alguns dias)'),
    ended_on: day('Fim da veiculação').optional(), variations: z.int().min(0).optional().describe('Quantas variações a Biblioteca agrupou'),
  })).max(500).optional(),
  paginas_completas: z.array(z.string().regex(/^\d+$/)).max(50).optional().describe('Páginas puxadas por inteiro agora: anúncio delas que não veio mais fica inativo'),
  fluxo: z.array(z.object({
    position: z.int().min(1), sender: z.enum(['anunciante', 'cliente']),
    kind: z.enum(['texto', 'audio', 'imagem', 'video', 'documento', 'link', 'contato', 'localizacao']),
    content: z.string().max(5000).optional(), transcript: z.string().max(10000).optional(), file_id: z.uuid().optional(),
    delay_seconds: z.int().min(0).optional(), trigger: z.enum(['sequencia', 'resposta_cliente']).optional(), notes: z.string().max(1000).optional(),
  })).max(200).optional().describe('Fluxo completo do WhatsApp; substitui o anterior'),
};

const T = (name: string, title: string, kind: Tool['kind'], description: string, shape: any, run: Tool['run'], external = false): Tool =>
  ({ name, title, kind, description, input: z.strictObject(shape), run, external });

export const tools: Tool[] = [
  // ---------- Consultas ----------
  T('resumo_geral', 'Resumo da operação', 'read', 'Visão geral: ofertas e criativos por status, demandas abertas, atrasos, fila de aprovação e de publicação, ofertas SPY e quem está conectado.', {}, async (_a, { db, userId }) => {
    const [offers, demands, items, spy, me, mine, pubs, versions] = await Promise.all([
      get(db.from('offers').select('status').eq('archived', false)), get(db.from('demands').select('id').eq('archived', false)),
      get(db.from('demand_items').select('id,name,status,due_date,demand_id')), get(db.from('spy_offers').select('status,operational_offer_id').eq('archived', false)),
      get(db.from('profiles').select('display_name').eq('id', userId).single()), get(db.from('user_roles').select('role').eq('user_id', userId)),
      get(db.from('publications').select('version_id')), get(db.from('creative_versions').select('id,item_id')),
    ]);
    const open = new Set(demands.map((d: any) => d.id));
    const active = items.filter((i: any) => open.has(i.demand_id));
    const count = (rows: any[]) => rows.reduce((o, r) => ({ ...o, [r.status]: (o[r.status] ?? 0) + 1 }), {} as Record<string, number>);
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const published = new Set(versions.filter((v: any) => pubs.some((p: any) => p.version_id === v.id)).map((v: any) => v.item_id));
    return {
      conectado_como: me.display_name, funcoes: mine.map((r: any) => r.role), ofertas: { total: offers.length, por_status: count(offers) }, demandas_abertas: demands.length,
      criativos: { total: active.length, por_status: count(active), atrasados: active.filter((i: any) => i.due_date && i.due_date < today && !['Aprovado', 'Cancelado'].includes(i.status)).map((i: any) => ({ id: i.id, nome: i.name, prazo: i.due_date })) },
      aguardando_aprovacao: active.filter((i: any) => i.status === 'Aguardando aprovação').length, aprovados_sem_publicar: active.filter((i: any) => i.status === 'Aprovado' && !published.has(i.id)).length,
      ofertas_spy: spy.filter((s: any) => !s.operational_offer_id).length,
    };
  }),
  T('listar_ofertas', 'Listar ofertas', 'read', 'Lista as ofertas operacionais.', { busca: str('Trecho do nome, produto ou nicho').optional(), status: z.enum(offerStatuses).optional(), arquivadas: archived, limite: limit, pagina: page }, async (a, { db }) => {
    let q = db.from('offers').select('id,name,product_name,niche,country,language,currency,sale_price,status,responsible_id,start_date,archived,created_at', { count: 'exact' }).eq('archived', a.arquivadas);
    if (a.status) q = q.eq('status', a.status);
    if (a.busca) { const s = search(a.busca); q = q.or(`name.ilike.${s},product_name.ilike.${s},niche.ilike.${s}`); }
    const r = await range(q.order('created_at', { ascending: false }), a);
    if (r.error) throw new ToolError(r.error.message);
    return { total: r.count, ofertas: r.data };
  }),
  T('obter_oferta', 'Ver uma oferta', 'read', 'Todos os dados de uma oferta, com demandas, criativos, arquivos e pesquisa SPY de origem.', { id: id('da oferta') }, async (a, { db }) => {
    const offer = await one(db.from('offers').select('*').eq('id', a.id), 'Oferta');
    const demands = await get(db.from('demands').select('id,title,kind,priority,due_date,archived,demand_items(id,name,status,performance_status,assigned_to,due_date)').eq('offer_id', a.id).order('created_at', { ascending: false }));
    const [files, spy, ads] = await Promise.all([get(db.from('files').select(FILE_COLS).eq('offer_id', a.id)), get(db.from('spy_offers').select('id,name').eq('operational_offer_id', a.id)), get(db.from('spy_references').select('id,name,platform').eq('offer_id', a.id))]);
    return { oferta: offer, demandas: demands.map((d: any) => ({ ...d, progresso: batchProgress(d.demand_items) })), arquivos: files, oferta_spy_de_origem: spy, anuncios_spy: ads };
  }),
  T('listar_demandas', 'Listar demandas', 'read', 'Lista as demandas de produção com o progresso dos criativos.', { offer_id: id('da oferta').optional(), busca: str('Trecho do título').optional(), prioridade: z.enum(priorities).optional(), arquivadas: archived, limite: limit, pagina: page }, async (a, { db }) => {
    let q = db.from('demands').select('id,title,offer_id,kind,priority,due_date,archived,created_at,demand_items(status)', { count: 'exact' }).eq('archived', a.arquivadas);
    if (a.offer_id) q = q.eq('offer_id', a.offer_id);
    if (a.prioridade) q = q.eq('priority', a.prioridade);
    if (a.busca) q = q.ilike('title', search(a.busca));
    const r = await range(q.order('created_at', { ascending: false }), a);
    if (r.error) throw new ToolError(r.error.message);
    return { total: r.count, demandas: r.data.map(({ demand_items, ...d }: any) => ({ ...d, criativos: demand_items.length, progresso: batchProgress(demand_items) })) };
  }),
  T('obter_demanda', 'Ver uma demanda', 'read', 'Dados de uma demanda com todos os criativos e arquivos.', { id: id('da demanda') }, async (a, { db }) => {
    const d = await one(db.from('demands').select('*,demand_items(*)').eq('id', a.id), 'Demanda');
    return { demanda: d, progresso: batchProgress(d.demand_items), arquivos: await get(db.from('files').select(FILE_COLS).eq('demand_id', a.id)) };
  }),
  T('listar_criativos', 'Listar criativos', 'read', 'Lista os criativos (itens das demandas). Use status "Aguardando aprovação" para a fila de revisão e "Aprovado" para a de publicação.', { offer_id: id('da oferta').optional(), demand_id: id('da demanda').optional(), status: z.enum(itemStatuses).optional(), performance_status: z.enum(perf).optional(), assigned_to: id('do editor').optional(), busca: str('Trecho do nome').optional(), limite: limit, pagina: page }, async (a, { db }) => {
    let q = db.from('demand_items').select('id,name,item_number,status,performance_status,assigned_to,format,language,due_date,demand_id,demands!inner(title,offer_id)', { count: 'exact' });
    if (a.offer_id) q = q.eq('demands.offer_id', a.offer_id);
    for (const k of ['demand_id', 'status', 'performance_status', 'assigned_to']) if (a[k]) q = q.eq(k, a[k]);
    if (a.busca) q = q.ilike('name', search(a.busca));
    const r = await range(q.order('created_at', { ascending: false }), a);
    if (r.error) throw new ToolError(r.error.message);
    return { total: r.count, criativos: r.data };
  }),
  T('obter_criativo', 'Ver um criativo', 'read', 'Copy, instruções, versões, revisões, comentários, arquivos e publicações de um criativo.', { id: id('do criativo') }, async (a, { db }) => {
    const item = await one(db.from('demand_items').select('*,demands(title,offer_id,briefing)').eq('id', a.id), 'Criativo');
    const versions = await get(db.from('creative_versions').select('*').eq('item_id', a.id).order('version', { ascending: false }));
    const vids = versions.map((v: any) => v.id);
    const [comments, files, reviews, pubs] = await Promise.all([get(db.from('item_comments').select('*').eq('item_id', a.id).order('created_at')), get(db.from('files').select(FILE_COLS).eq('item_id', a.id)), vids.length ? get(db.from('creative_reviews').select('*').in('version_id', vids).order('created_at', { ascending: false })) : [], vids.length ? get(db.from('publications').select('*').in('version_id', vids)) : []]);
    return { criativo: item, versoes: versions, revisoes: reviews, comentarios: comments, arquivos: files, publicacoes: pubs };
  }),
  T('listar_ofertas_spy', 'Listar ofertas SPY', 'read', 'Lista as ofertas pesquisadas na Central de SPY. Por padrão, esconde as que já viraram oferta operacional.', { busca: str('Trecho do nome, produto ou nicho').optional(), status: z.enum(offerStatuses).optional(), incluir_promovidas: z.boolean().default(false), arquivadas: archived, limite: limit, pagina: page }, async (a, { db }) => {
    let q = db.from('spy_offers').select('*', { count: 'exact' }).eq('archived', a.arquivadas);
    if (!a.incluir_promovidas) q = q.is('operational_offer_id', null);
    if (a.status) q = q.eq('status', a.status);
    if (a.busca) { const s = search(a.busca); q = q.or(`name.ilike.${s},product.ilike.${s},niche.ilike.${s}`); }
    const r = await range(q.order('created_at', { ascending: false }), a);
    if (r.error) throw new ToolError(r.error.message);
    return { total: r.count, ofertas_spy: r.data };
  }),
  T('obter_oferta_spy', 'Ver uma oferta SPY', 'read', 'Dados de uma oferta SPY com anúncios, arquivos e transcrições.', { id: id('da oferta SPY') }, async (a, { db }) => {
    const offer = await one(db.from('spy_offers').select('*').eq('id', a.id), 'Oferta SPY');
    const [ads, files] = await Promise.all([get(db.from('spy_references').select('*').eq('spy_offer_id', a.id).order('captured_at', { ascending: false })), get(db.from('files').select(FILE_COLS).eq('spy_offer_id', a.id))]);
    const adFiles = ads.length ? await get(db.from('files').select(FILE_COLS).in('spy_id', ads.map((x: any) => x.id))) : [];
    const texts = adFiles.length ? await get(db.from('spy_transcriptions').select('file_id,status,text,error').in('file_id', adFiles.map((f: any) => f.id))) : [];
    return { oferta_spy: offer, anuncios: ads, arquivos: files, arquivos_dos_anuncios: adFiles, transcricoes: texts };
  }),
  T('listar_anuncios_spy', 'Listar anúncios SPY', 'read', 'Lista os anúncios salvos na Central de SPY.', { spy_offer_id: id('da oferta SPY').optional(), offer_id: id('da oferta operacional').optional(), busca: str('Trecho do nome, gancho ou copy').optional(), so_favoritos: z.boolean().default(false), arquivados: archived, limite: limit, pagina: page }, async (a, { db, userId }) => {
    const fav = new Set((await get(db.from('spy_favorites').select('reference_id').eq('user_id', userId))).map((f: any) => f.reference_id));
    let q = db.from('spy_references').select('*', { count: 'exact' }).eq('archived', a.arquivados);
    if (a.spy_offer_id) q = q.eq('spy_offer_id', a.spy_offer_id);
    if (a.offer_id) q = q.eq('offer_id', a.offer_id);
    if (a.so_favoritos) q = q.in('id', [...fav]);
    if (a.busca) { const s = search(a.busca); q = q.or(`name.ilike.${s},hook.ilike.${s},copy.ilike.${s}`); }
    const r = await range(q.order('captured_at', { ascending: false }), a);
    if (r.error) throw new ToolError(r.error.message);
    return { total: r.count, anuncios: r.data.map((x: any) => ({ ...x, favorito: fav.has(x.id) })) };
  }),
  T('listar_publicacoes', 'Listar publicações', 'read', 'Anúncios publicados, com campanha e status.', { status: z.enum(['Publicado', 'Pausado', 'Encerrado']).optional(), limite: limit, pagina: page }, async (a, { db }) => {
    let q = db.from('publications').select('*,creative_versions(version,item_id,demand_items(name))', { count: 'exact' });
    if (a.status) q = q.eq('status', a.status);
    const r = await range(q.order('published_at', { ascending: false }), a);
    if (r.error) throw new ToolError(r.error.message);
    return { total: r.count, publicacoes: r.data };
  }),
  T('relatorio_performance', 'Relatório de performance', 'read', 'Resultados financeiros do período: gasto, receita, lucro, ROAS, ROI, CPA, CPL e taxa de conversão (conversion = vendas ÷ leads, em %), CPM, hook (3s ÷ impressões) e body (75% ÷ 3s). roi_x = faturamento ÷ investimento (é o ROI mostrado no sistema); roi = lucro em %. Custos (CPA, CPL, ROI, lucro) consideram só anúncios com gasto importado, na moeda escolhida, mais os lançamentos. Moedas diferentes só entram quando o lançamento tem taxa de conversão.', { moeda: z.enum(currencies).default('BRL'), offer_id: id('da oferta').optional(), item_id: id('do criativo').optional(), data_inicio: day('Início').optional(), data_fim: day('Fim').optional() }, async (a, { db }) => {
    let q = db.from('performance_daily').select('*').eq('archived', false);
    if (a.offer_id) q = q.eq('offer_id', a.offer_id);
    else { const off = await get(db.from('offers').select('id').eq('archived', true)); if (off.length) q = q.not('offer_id', 'in', `(${off.map((o: any) => o.id).join(',')})`); }
    if (a.item_id) q = q.eq('item_id', a.item_id);
    if (a.data_inicio) q = q.gte('date', a.data_inicio);
    if (a.data_fim) q = q.lte('date', a.data_fim);
    const rows: any[] = [];
    for (let from = 0; ; from += 1000) { const part = await get(q.order('date', { ascending: false }).range(from, from + 999)); rows.push(...part); if (part.length < 1000) break; }
    const { count, ...totals } = financialMetrics(markCovered(rows, new Set((await get(db.from('ad_links').select('ad_id').eq('has_spend', true))).map((x: any) => x.ad_id))), a.moeda);
    return { moeda: a.moeda, totais: totals, lancamentos_somados: count, lancamentos_em_outra_moeda: rows.length - count, lancamentos: rows.slice(0, 200), lista_cortada: rows.length > 200 };
  }),
  T('listar_equipe', 'Listar equipe', 'read', 'Pessoas, funções e convites pendentes. Use os IDs como responsável ou editor.', {}, async (_a, { db }) => {
    const [people, r, invites] = await Promise.all([get(db.from('profiles').select('id,display_name,created_at').order('display_name')), get(db.from('user_roles').select('user_id,role')), get(db.from('team_invitations').select('id,email,display_name,roles,created_at').is('accepted_at', null))]);
    return { pessoas: people.map((p: any) => ({ ...p, funcoes: r.filter((x: any) => x.user_id === p.id).map((x: any) => x.role) })), convites_pendentes: invites };
  }),
  T('listar_arquivos', 'Listar arquivos', 'read', 'Arquivos anexados, filtrando pelo destino.', { offer_id: target.offer_id, demand_id: target.demand_id, item_id: target.item_id, spy_id: target.spy_id, spy_offer_id: target.spy_offer_id, limite: limit, pagina: page }, async (a, { db }) => {
    let q = db.from('files').select(FILE_COLS, { count: 'exact' });
    for (const k of ['offer_id', 'demand_id', 'item_id', 'spy_id', 'spy_offer_id']) if (a[k]) q = q.eq(k, a[k]);
    const r = await range(q.order('created_at', { ascending: false }), a);
    if (r.error) throw new ToolError(r.error.message);
    return { total: r.count, arquivos: r.data };
  }),
  T('link_arquivo', 'Link de um arquivo', 'read', 'Gera um link temporário (10 minutos) para ver ou baixar um arquivo privado.', { id: id('do arquivo'), baixar: z.boolean().default(false) }, async (a, { db }) => {
    const f = await one(db.from('files').select('path,name').eq('id', a.id), 'Arquivo');
    const r = await db.storage.from(BUCKET).createSignedUrl(f.path, 600, { download: a.baixar ? f.name : false });
    if (r.error) throw new ToolError(r.error.message);
    return { nome: f.name, link: r.data.signedUrl, expira_em_segundos: 600 };
  }),
  T('listar_notificacoes', 'Listar notificações', 'read', 'Notificações do usuário conectado.', { so_nao_lidas: z.boolean().default(false), limite: limit }, async (a, { db, userId }) => {
    await get(db.rpc('refresh_deadline_notifications'));
    let q = db.from('notifications').select('id,title,body,item_id,read_at,created_at').eq('user_id', userId);
    if (a.so_nao_lidas) q = q.is('read_at', null);
    return { notificacoes: await get(q.order('created_at', { ascending: false }).limit(a.limite)) };
  }),
  T('historico_atividade', 'Histórico de atividade', 'read', 'Últimas mudanças no sistema e últimas ações feitas pelo MCP.', { limite: limit }, async (a, { db }) => {
    const [activity, mcp] = await Promise.all([get(db.from('activity_log').select('*').order('created_at', { ascending: false }).limit(a.limite)), get(db.from('mcp_logs').select('tool,args,ok,error,created_at').order('created_at', { ascending: false }).limit(a.limite))]);
    return { sistema: activity, mcp };
  }),

  // ---------- Ofertas ----------
  T('criar_oferta', 'Criar oferta', 'write', 'Cria uma oferta operacional. Padrão: Brasil, Português, BRL, digital, status Ideia.', { ...partial(offerFields), name: offerFields.name }, async (a, { db, userId }) => {
    const { id: _id, ...v } = offerSchema.parse({ country: 'Brasil', language: 'Português', currency: 'BRL', sale_price: 0, product_type: 'digital', status: 'Ideia', ...a });
    return { oferta: await get(db.from('offers').insert({ ...orNull(v, ['start_date', 'responsible_id']), created_by: userId }).select('*').single()) };
  }),
  T('editar_oferta', 'Editar oferta', 'write', 'Altera os campos enviados de uma oferta. archived arquiva ou restaura.', { id: id('da oferta'), ...partial(offerFields), archived: z.boolean().optional() }, async (a, { db }) => {
    const row = await one(db.from('offers').select('*').eq('id', a.id), 'Oferta');
    const { id: _id, ...v } = offerSchema.parse(merge(row, a, ['start_date', 'responsible_id']));
    return { oferta: await get(db.from('offers').update({ ...orNull(v, ['start_date', 'responsible_id']), archived: a.archived ?? row.archived }).eq('id', a.id).select('*').single()) };
  }),
  T('excluir_oferta', 'Excluir oferta', 'delete', 'Exclui DEFINITIVAMENTE a oferta com demandas, criativos, publicações, resultados e arquivos. Para só esconder, use editar_oferta com archived: true.', { id: id('da oferta'), confirmation_name: str('Nome exato da oferta') }, async (a, ctx) =>
    removeFiles(ctx, await get(ctx.db.rpc('delete_operational_offer', { target_offer: a.id, confirmation_name: a.confirmation_name })))),

  // ---------- Demandas e criativos ----------
  T('criar_demanda', 'Criar demanda', 'write', 'Cria uma demanda com 1 a 100 criativos. individual = um criativo; batch = lote.', { title: str('Título'), offer_id: id('da oferta'), kind: z.enum(['individual', 'batch']).optional().describe('Se faltar, é escolhido pela quantidade'), briefing: str('Briefing').optional(), priority: z.enum(priorities).default('Média'), due_date: day('Prazo').optional(), items: z.array(z.strictObject({ ...partial(itemFields), name: itemFields.name })).min(1).max(100) }, async (a, { db }) => {
    const payload = demandSchema.parse({ ...a, kind: a.kind ?? (a.items.length > 1 ? 'batch' : 'individual') });
    const demand = await get<string>(db.rpc('create_demand', { payload }));
    return { demanda: await get(db.from('demands').select('*,demand_items(id,name,item_number,status,assigned_to)').eq('id', demand).single()) };
  }),
  T('editar_demanda', 'Editar demanda', 'write', 'Altera título, briefing, prioridade ou prazo. archived arquiva ou restaura.', { id: id('da demanda'), title: z.string().trim().min(1).max(200).optional(), briefing: z.string().max(10000).optional(), priority: z.enum(priorities).optional(), due_date: day('Prazo; vazio limpa').optional(), archived: z.boolean().optional() }, async (a, { db }) => {
    const { id: demand, ...v } = a;
    if (!Object.keys(v).length) throw new ToolError('Envie ao menos um campo para mudar.');
    if (v.due_date !== undefined) v.due_date = v.due_date || null;
    return { demanda: await one(db.from('demands').update(v).eq('id', demand).select('*'), 'Demanda') };
  }),
  T('excluir_demanda', 'Excluir demanda', 'delete', 'Exclui DEFINITIVAMENTE a demanda com criativos, versões e arquivos.', { id: id('da demanda'), confirmation_name: str('Título exato da demanda') }, async (a, ctx) =>
    removeFiles(ctx, await get(ctx.db.rpc('delete_demand', { target_demand: a.id, confirmation_name: a.confirmation_name })))),
  T('adicionar_criativo', 'Adicionar criativo', 'write', 'Adiciona um criativo a uma demanda do tipo lote (batch).', { demand_id: id('da demanda'), ...partial(itemFields), name: itemFields.name }, async (a, { db }) => {
    const d = await one(db.from('demands').select('kind').eq('id', a.demand_id), 'Demanda');
    if (d.kind !== 'batch') throw new ToolError('Só demandas do tipo lote aceitam mais criativos. Crie outra demanda.');
    const last = await get(db.from('demand_items').select('item_number').eq('demand_id', a.demand_id).order('item_number', { ascending: false }).limit(1).maybeSingle());
    const v = orNull(itemSchema.parse(a), ['assigned_to', 'due_date']);
    return { criativo: await get(db.from('demand_items').insert({ ...v, demand_id: a.demand_id, item_number: (last?.item_number ?? 0) + 1 }).select('*').single()) };
  }),
  T('editar_criativo', 'Editar criativo', 'write', 'Altera nome, editor, gancho, copy, instruções, formato, idioma ou prazo.', { id: id('do criativo'), ...partial(itemFields) }, async (a, { db }) => {
    const row = await one(db.from('demand_items').select('*').eq('id', a.id), 'Criativo');
    const v = orNull(itemSchema.parse(merge(row, a, ['assigned_to', 'due_date'])), ['assigned_to', 'due_date']);
    return { criativo: await get(db.from('demand_items').update(v).eq('id', a.id).select('*').single()) };
  }),
  T('mudar_status_criativo', 'Mudar status do criativo', 'write', 'Muda a etapa de produção. Para aprovar ou pedir ajustes, use revisar_criativo.', { id: id('do criativo'), status: z.enum(itemStatuses) }, async (a, { db }) =>
    ({ criativo: await one(db.from('demand_items').update({ status: a.status }).eq('id', a.id).select('id,name,status'), 'Criativo') })),
  T('classificar_criativo', 'Classificar resultado do criativo', 'write', 'Marca o resultado do teste: Em teste, Vencedor, Perdedor, Pausado.', { id: id('do criativo'), performance_status: z.enum(perf) }, async (a, { db }) =>
    ({ criativo: await one(db.from('demand_items').update({ performance_status: a.performance_status }).eq('id', a.id).select('id,name,performance_status'), 'Criativo') })),
  T('comentar_criativo', 'Comentar no criativo', 'write', 'Adiciona um comentário ao criativo.', { item_id: id('do criativo'), body: z.string().trim().min(1).max(3000).describe('Comentário') }, async (a, { db, userId }) =>
    ({ comentario: await get(db.from('item_comments').insert({ ...a, author_id: userId }).select('*').single()) })),
  T('revisar_criativo', 'Aprovar ou pedir ajustes', 'write', 'Revisa uma versão final enviada. Ajustes exigem explicação em notes. O editor é avisado.', { version_id: id('da versão (obter_criativo)'), decision: z.enum(['Aprovado', 'Ajustes solicitados']), notes: z.string().default('').describe('Observações') }, async (a, { db }) => {
    const v = reviewSchema.parse(a);
    await get(db.rpc('review_creative', { target_version: v.version_id, verdict: v.decision, observation: v.notes }));
    return { versao_id: v.version_id, decisao: v.decision };
  }),
  T('excluir_criativo', 'Excluir criativo', 'delete', 'Exclui DEFINITIVAMENTE um criativo com versões, revisões, publicações, resultados e arquivos.', { id: id('do criativo'), confirmation_name: str('Nome exato do criativo') }, async (a, ctx) =>
    removeFiles(ctx, await get(ctx.db.rpc('delete_offer_creative', { target_item: a.id, confirmation_name: a.confirmation_name })))),
  T('excluir_versao', 'Excluir versão', 'delete', 'Exclui DEFINITIVAMENTE uma versão final de um criativo.', { id: id('da versão') }, async (a, ctx) => removeFiles(ctx, await get(ctx.db.rpc('delete_creative_version', { target_version: a.id })))),

  // ---------- SPY ----------
  T('criar_oferta_spy', 'Criar oferta SPY', 'write', 'Cadastra uma oferta pesquisada na Central de SPY.', { ...partial(spyOfferFields), name: spyOfferFields.name }, async (a, { db, userId }) => {
    const { id: _id, ...v } = spyOfferSchema.parse(a);
    return { oferta_spy: await get(db.from('spy_offers').insert({ ...v, created_by: userId }).select('*').single()) };
  }),
  T('editar_oferta_spy', 'Editar oferta SPY', 'write', 'Altera os campos enviados. Para o status, use mudar_status_oferta_spy.', { id: id('da oferta SPY'), ...partial(spyOfferFields) }, async (a, { db }) => {
    const row = await one(db.from('spy_offers').select('*').eq('id', a.id), 'Oferta SPY');
    const { id: _id, status: _status, ...v } = spyOfferSchema.parse(merge(row, a));
    return { oferta_spy: await get(db.from('spy_offers').update(v).eq('id', a.id).select('*').single()) };
  }),
  T('mudar_status_oferta_spy', 'Mudar status da oferta SPY', 'write', 'Muda o status da pesquisa. "Em teste" transforma a pesquisa em oferta operacional e leva os anúncios junto.', { id: id('da oferta SPY'), status: z.enum(offerStatuses) }, async (a, { db }) =>
    ({ id: a.id, status: a.status, oferta_operacional_id: await get(db.rpc('set_spy_offer_status', { target_spy: a.id, new_status: a.status })) })),
  T('excluir_oferta_spy', 'Excluir oferta SPY', 'delete', 'Exclui DEFINITIVAMENTE uma oferta SPY com anúncios, transcrições e arquivos.', { id: id('da oferta SPY'), confirmation_name: str('Nome exato da oferta SPY') }, async (a, ctx) =>
    removeFiles(ctx, await get(ctx.db.rpc('delete_spy_offer', { target_spy_offer: a.id, confirmation_name: a.confirmation_name })))),
  // ---------- SPY automático (celular + Biblioteca de Anúncios) ----------
  T('registrar_captura_spy', 'Registrar captura do SPY', 'write', 'Grava o que o spy, o agente da Biblioteca ou um script coletou. Junta na oferta já existente (pelo spy_offer_id, número do WhatsApp, página conhecida ou nome + texto do anúncio) em vez de duplicar. Oferta nova entra como "pendente" na fila de aprovação. Campos vazios não apagam dados. Envie só os blocos que tiver.', spyCaptureShape, async (a, { db }) => {
    const resultado = await get(db.rpc('ingest_spy_capture', { payload: a })) as { spy_offer_id?: string } | null;
    const rawPost = (a.oferta?.post_url ?? '').trim();
    const postUrl = /^https?:\/\//i.test(rawPost) ? cleanSpyLink(rawPost) : '';
    // Guarda o link do post só se a oferta ainda não tinha um (o primeiro é o anúncio que o spy viu).
    if (postUrl && resultado?.spy_offer_id) await get(db.from('spy_offers').update({ post_url: postUrl }).eq('id', resultado.spy_offer_id).eq('post_url', '').select('id'));
    const salesUrl = (a.oferta?.sales_url ?? '').trim();
    if (/^https?:\/\//i.test(salesUrl) && resultado?.spy_offer_id) await get(db.from('spy_offers').update({ sales_url: salesUrl }).eq('id', resultado.spy_offer_id).eq('sales_url', '').select('id'));
    // Detalhes da Biblioteca (texto, capa, vídeo, impressões...) e anúncios que pararam.
    const detalhes = (a.anuncios ?? []).filter((x: Record<string, unknown>) => ['body_text', 'cover_url', 'video_url', 'impressions_text', 'platforms', 'cta_text'].some(k => x[k] !== undefined));
    let biblioteca = null;
    if (resultado?.spy_offer_id && (detalhes.length || a.paginas_completas?.length))
      biblioteca = await get(db.rpc('set_spy_library_details', { target_spy: resultado.spy_offer_id, ads: a.anuncios ?? [], full_pages: a.paginas_completas ?? [] }));
    return { resultado, biblioteca };
  }),
  T('listar_paginas_biblioteca_spy', 'Páginas da Biblioteca para atualizar', 'read', 'Páginas do Facebook de todas as ofertas SPY ativas (não arquivadas), para o script do PC puxar os anúncios da Biblioteca 1x por dia.', { limite: z.int().min(1).max(500).default(200) }, async (a, { db }) => {
    const r = await db.from('spy_offer_pages').select('spy_offer_id,page_id,page_name,library_url,active_ads,updated_at,spy_offers!inner(name,archived,review_status)').eq('spy_offers.archived', false).neq('spy_offers.review_status', 'reprovada').order('updated_at', { ascending: true }).limit(a.limite);
    if (r.error) throw new ToolError(r.error.message);
    return { paginas: (r.data ?? []).map(({ spy_offers: o, ...p }: any) => ({ ...p, oferta: o?.name ?? '' })) };
  }),
  T('analisar_tela_spy', 'IA: olhar a tela do celular do SPY', 'read', 'Uma IA com visão olha o print do celular (links mandados à mão) e diz se o anúncio está na tela, onde fica o botão do anúncio (x/y de 0 a 1) e o nome do anunciante. Custa uma chamada de IA barata.', { imagem: z.string().min(100).max(2_000_000).describe('Print em base64 (sem o prefixo data:)'), tipo: z.enum(['image/jpeg', 'image/png']).default('image/jpeg') }, async (a) => {
    // Chaves do MCP são só de administradores (ver auth.server.ts).
    try { return { tela: await analyzeSpyScreen(a.imagem, a.tipo) }; } catch (e) { throw new ToolError(e instanceof Error ? e.message : 'Falha na IA.'); }
  }),
  T('listar_funis_spy', 'Funis do WhatsApp para visitar', 'read', 'Ofertas SPY cujo funil do WhatsApp precisa ser capturado agora: novas (com WhatsApp e sem captura) e as com revisita vencida.', { limite: z.int().min(1).max(50).default(10) }, async (a, { db }) => {
    const cols = 'id,name,page_name,whatsapp_phone,whatsapp_prefill,funnel_status,funnel_visits,funnel_next_check,funnel_summary';
    const [novos, vencidos] = await Promise.all([
      get(db.from('spy_offers').select(cols).eq('archived', false).neq('whatsapp_phone', '').eq('funnel_status', '').order('created_at', { ascending: false }).limit(a.limite)),
      get(db.from('spy_offers').select(cols).eq('archived', false).not('funnel_next_check', 'is', null).lte('funnel_next_check', new Date().toISOString()).order('funnel_next_check').limit(a.limite)),
    ]) as [any[], any[]];
    const lista = [...novos.map(o => ({ ...o, visita: 'primeira' })), ...vencidos.map(o => ({ ...o, visita: 'revisita' }))].slice(0, a.limite);
    // Mensagem escolhida no formulário do link (número do vendedor + mensagem) tem prioridade.
    const ids = lista.map(o => o.id);
    if (ids.length) {
      const jobs = await get(db.from('spy_jobs').select('spy_offer_id,whatsapp_message,created_at').in('spy_offer_id', ids).neq('whatsapp_message', '').order('created_at', { ascending: false })) as any[];
      for (const o of lista) { const j = jobs.find(x => x.spy_offer_id === o.id); if (j) o.whatsapp_prefill = j.whatsapp_message; }
    }
    return { funis: lista };
  }),
  T('enviar_midia_funil_spy', 'Guardar mídia do funil do WhatsApp', 'write', 'Guarda um áudio, imagem, vídeo ou PDF recebido no funil do WhatsApp (conteúdo em base64, até 15 MB). Devolve arquivo_id para usar no file_id da mensagem em registrar_funil_spy.', { spy_offer_id: id('da oferta SPY'), nome: str('Nome com extensão: audio.ogg, foto.jpg, video.mp4, arquivo.pdf'), base64: z.string().max(21_000_000), secao: z.enum(['whatsapp_flow', 'cover']).default('whatsapp_flow').describe('cover = capa da oferta (imagem do post)') }, async (a, ctx) => {
    const bytes = Uint8Array.from(atob(a.base64.replace(/^data:[^,]*,/, '')), c => c.charCodeAt(0));
    if (bytes.length > 15 * 1024 * 1024) throw new ToolError('Arquivo maior que 15 MB.');
    return storeFile(ctx, { spy_offer_id: a.spy_offer_id, spy_section: a.secao, purpose: 'reference' }, a.nome, bytes);
  }),
  T('listar_midias_funil_spy', 'Mídias que faltam no funil', 'read', 'Ofertas SPY cujo funil tem áudio, imagem, vídeo ou documento do vendedor sem o arquivo guardado. Traz todas as mídias de cada conversa, em ordem, para conferir quais faltam.', { limite: z.int().min(1).max(50).default(20) }, async (a, { db }) => {
    const kinds = ['audio', 'imagem', 'video', 'documento'];
    const missing = await get(db.from('spy_flow_steps').select('spy_offer_id').eq('sender', 'anunciante').in('kind', kinds).is('file_id', null).limit(1000)) as any[];
    const ids = [...new Set(missing.map(m => m.spy_offer_id))];
    if (!ids.length) return { ofertas: [] };
    const offers = await get(db.from('spy_offers').select('id,name,whatsapp_phone').in('id', ids).eq('archived', false).neq('whatsapp_phone', '').limit(a.limite)) as any[];
    if (!offers.length) return { ofertas: [] };
    const steps = await get(db.from('spy_flow_steps').select('id,spy_offer_id,position,kind,content,notes,sent_at,file_id').in('spy_offer_id', offers.map(o => o.id)).eq('sender', 'anunciante').in('kind', kinds).order('position').limit(1000)) as any[];
    return { ofertas: offers.map(o => ({ ...o, midias: steps.filter(s => s.spy_offer_id === o.id).map(({ spy_offer_id, ...s }) => s) })) };
  }),
  T('anexar_midia_funil_spy', 'Ligar arquivo a uma mensagem do funil', 'write', 'Liga um arquivo já guardado (da mesma oferta) a uma mensagem do funil, sem regravar a conversa.', { mensagem_id: id('da mensagem do funil'), file_id: id('do arquivo') }, async (a, { db }) => {
    const step = await one(db.from('spy_flow_steps').select('id,spy_offer_id,file_id').eq('id', a.mensagem_id), 'Mensagem');
    const file = await one(db.from('files').select('id,spy_offer_id').eq('id', a.file_id), 'Arquivo');
    if (file.spy_offer_id !== step.spy_offer_id) throw new ToolError('O arquivo é de outra oferta.');
    // Trocou o arquivo: a transcrição antiga era de outro áudio.
    const changed = step.file_id && step.file_id !== file.id;
    await get(db.from('spy_flow_steps').update({ file_id: file.id, ...(changed ? { transcript: '' } : {}) }).eq('id', step.id).select('id').single());
    return { ok: true };
  }),
  T('registrar_funil_spy', 'Registrar funil do WhatsApp', 'write', 'Grava a conversa completa do funil (substitui a anterior), o resumo, o preço e quando voltar na conversa.', {
    spy_offer_id: id('da oferta SPY'),
    mensagens: z.array(z.object({
      sender: z.enum(['anunciante', 'cliente']), kind: z.enum(['texto', 'audio', 'imagem', 'video', 'documento', 'link', 'contato', 'localizacao']),
      content: z.string().max(5000).default(''), transcript: z.string().max(10000).optional(), file_id: z.uuid().optional(),
      sent_at: z.string().max(40).optional().describe('Horário como aparece no WhatsApp, ex.: 21:09 19/12/2026'), notes: z.string().max(1000).optional(),
    })).max(300),
    status: z.enum(['em_andamento', 'finalizado', 'sem_resposta', 'erro']),
    resumo: z.string().max(3000).default(''), preco: z.string().max(200).default(''),
    proxima_visita: z.string().datetime({ offset: true }).optional().describe('Quando voltar na conversa (vazio = não voltar mais)'),
  }, async (a, { db }) => ({ resultado: await get(db.rpc('save_spy_funnel', { target_spy: a.spy_offer_id, steps: a.mensagens, status: a.status, summary: a.resumo, price: a.preco, next_check: a.proxima_visita ?? null })) })),
  T('buscar_ofertas_spy', 'Buscar ofertas SPY existentes', 'read', 'Procura ofertas SPY já cadastradas pelo nome, página, texto do anúncio ou nome das páginas da Biblioteca (para não duplicar a mesma oferta).', { termo: z.string().min(2).max(120) }, async (a, { db }) => {
    const t = `%${a.termo.replace(/[%_]/g, ' ')}%`;
    const [byOffer, byPage] = await Promise.all([
      get(db.from('spy_offers').select('id,name,page_name,whatsapp_phone,review_status').or(`name.ilike.${t},page_name.ilike.${t},ad_text.ilike.${t}`).limit(15)),
      get(db.from('spy_offer_pages').select('spy_offer_id,page_name').ilike('page_name', t).limit(30)),
    ]) as [any[], any[]];
    const ids = [...new Set([...byOffer.map(o => o.id), ...byPage.map(p => p.spy_offer_id)])].slice(0, 15);
    if (!ids.length) return { ofertas: [] };
    const [offers, pages] = await Promise.all([
      get(db.from('spy_offers').select('id,name,page_name,whatsapp_phone,review_status').in('id', ids)),
      get(db.from('spy_offer_pages').select('spy_offer_id,page_id,page_name,active_ads').in('spy_offer_id', ids)),
    ]) as [any[], any[]];
    return { ofertas: offers.map(o => ({ ...o, paginas: pages.filter(p => p.spy_offer_id === o.id).map(({ spy_offer_id, ...p }) => p) })) };
  }),
  T('juntar_ofertas_spy', 'Juntar ofertas SPY duplicadas', 'write', 'Junta uma oferta duplicada (origem) dentro da principal (destino): move páginas, anúncios, funil e arquivos e apaga a duplicada. A unidade é a OFERTA, não a página.', { origem: id('da oferta duplicada (some)'), destino: id('da oferta principal (fica)') }, async (a, { db }) =>
    ({ resultado: await get(db.rpc('merge_spy_offers', { src: a.origem, dst: a.destino })) })),
  T('obter_filtro_spy', 'Critérios do filtro da IA', 'read', 'Configuração do pré-filtro de ofertas: se está ligado e os critérios (prompt) escritos pelo administrador.', {}, async (_a, { db }) => {
    const r = await db.from('spy_settings').select('value').eq('key', 'filtro').maybeSingle();
    if (r.error) throw new ToolError(r.error.message);
    return { filtro: r.data?.value ?? { ativo: false, criterios: '' } };
  }),
  T('transcrever_anuncio_spy', 'Transcrever anúncio da Biblioteca', 'write', 'Transcreve o áudio do vídeo de um anúncio da Biblioteca (guarda a transcrição; não cobra de novo).', { library_ad_id: z.string().regex(/^\d+$/) }, async (a, { db }) => {
    const ad = await one(db.from('spy_library_ads').select('id,library_ad_id,video_url,transcript').eq('library_ad_id', a.library_ad_id), 'Anúncio');
    if (ad.transcript) return { transcricao: ad.transcript, reaproveitada: true };
    const { transcribeLibraryAd } = await import('../library-transcript.server');
    try { const r = await transcribeLibraryAd(db, ad); return { transcricao: r.text, ...(r.motivo ? { motivo: r.motivo } : {}) }; } catch (e) { throw new ToolError(e instanceof Error ? e.message : 'Transcrição falhou.'); }
  }),
  T('registrar_filtro_spy', 'Registrar decisão do filtro da IA', 'write', 'Grava a decisão do pré-filtro numa oferta e no log: recusada vai para Recusadas; manual (link colado) é aprovada direto; aprovada/analise ficam Pendente.', {
    spy_offer_id: id('da oferta SPY'), decisao: z.enum(['aprovada', 'recusada', 'analise', 'manual']), categoria: z.string().max(200).default(''),
    motivo: z.string().max(2000).default(''), library_ad_id: z.string().max(40).default(''), analisado: z.string().max(4000).default('').describe('Trecho do que foi analisado (transcrição/texto)'),
  }, async (a, { db }) => {
    await get(db.rpc('apply_spy_filter', { target_spy: a.spy_offer_id, decision: a.decisao, category: a.categoria, reason: a.motivo, ad_id: a.library_ad_id, analyzed: a.analisado }));
    return { ok: true };
  }),
  T('ofertas_para_filtrar_spy', 'Ofertas para o filtro da IA', 'read', 'Ofertas novas (pendentes, ainda sem decisão do filtro) com o anúncio de maior alcance de cada uma.', { limite: z.int().min(1).max(30).default(10) }, async (a, { db }) => {
    const offers = await get(db.from('spy_offers').select('id,name,page_name,ad_text,source,whatsapp_phone,post_url').eq('review_status', 'pendente').eq('archived', false).eq('ai_filter_status', '').order('created_at').limit(a.limite)) as any[];
    if (!offers.length) return { ofertas: [] };
    const ads = await get(db.from('spy_library_ads').select('spy_offer_id,library_ad_id,body_text,cta_text,link_url,display_format,cover_url,video_url,reach,active,transcript').in('spy_offer_id', offers.map(o => o.id))) as any[];
    return { ofertas: offers.map(o => {
      const mine = ads.filter(x => x.spy_offer_id === o.id).sort((x, y) => Number(y.active) - Number(x.active) || (y.reach ?? 0) - (x.reach ?? 0));
      return { ...o, anuncios_na_biblioteca: mine.length, anuncio_principal: mine[0] ?? null };
    }) };
  }),
  T('listar_nichos_spy', 'Nichos do spy pela Biblioteca', 'read', 'Nichos com palavras-chave para achar ofertas na Biblioteca. Indica o que está pendente: gerar palavras-chave e/ou buscar.', {}, async (_a, { db }) => {
    const rows = await get(db.from('spy_niches').select('*').order('created_at')) as any[];
    const day = Date.now() - 23 * 3600_000;
    return { nichos: rows.map(n => ({ ...n,
      gerar_palavras: n.keywords_status === 'pendente',
      buscar: n.keywords.length > 0 && ((n.search_requested_at && (!n.last_search_at || n.search_requested_at > n.last_search_at)) || (n.auto_search && (!n.last_search_at || new Date(n.last_search_at).getTime() < day))) })) };
  }),
  T('transcrever_exemplo_nicho_spy', 'Transcrever vídeo de exemplo do nicho', 'write', 'Transcreve um vídeo escolhido para gerar as palavras-chave do nicho: anúncio de oferta SPY (tipo spy, id = library_ad_id) ou vídeo das minhas ofertas (tipo minha, id = file_id). Guarda a transcrição.', { tipo: z.enum(['spy', 'minha']), id: z.string().min(1).max(80) }, async (a, ctx) => {
    const apiKey = process.env['OPENAI_API_KEY']?.replace(/\s+/g, '');
    if (!apiKey) throw new ToolError('A chave de IA não está configurada.');
    const { transcribe } = await import('../ai/transcribe.server');
    const run = async (blob: Blob, name: string) => {
      if (blob.size > 20 * 1024 * 1024) return '';
      const r = await transcribe({ baseURL: 'https://api.openai.com', apiKey, model: 'gpt-transcribe', maxFileBytes: 20 * 1024 * 1024, audioOnly: false }, new File([blob], name, { type: 'video/mp4' }), { buffered: true });
      const body = await r.json().catch(() => null) as { text?: string; error?: { message?: string } } | null;
      if (!r.ok) throw new ToolError(body?.error?.message || `Transcrição falhou (${r.status}).`);
      return (body?.text ?? '').trim();
    };
    if (a.tipo === 'spy') {
      const ad = await one(ctx.db.from('spy_library_ads').select('id,video_url,transcript,body_text').eq('library_ad_id', a.id), 'Anúncio');
      if (ad.transcript || !ad.video_url) return { texto: ad.body_text, transcricao: ad.transcript };
      const v = await fetch(ad.video_url);
      if (!v.ok) throw new ToolError('O link do vídeo venceu; ele é renovado na atualização diária da Biblioteca.');
      const text = await run(await v.blob(), `${a.id}.mp4`);
      await get(ctx.db.from('spy_library_ads').update({ transcript: text }).eq('id', ad.id).select('id'));
      return { texto: ad.body_text, transcricao: text };
    }
    const admin = await ctx.admin();
    const cached = await admin.from('spy_transcriptions').select('status,text').eq('file_id', a.id).maybeSingle();
    if (cached.data?.status === 'completed') return { texto: '', transcricao: cached.data.text };
    const f = await one(ctx.db.from('files').select('id,path,name').eq('id', a.id), 'Arquivo');
    const dl = await admin.storage.from('dr-files').download(f.path);
    if (dl.error || !dl.data) throw new ToolError('Não consegui ler o vídeo.');
    const text = await run(dl.data, f.name || 'video.mp4');
    await admin.from('spy_transcriptions').upsert({ file_id: a.id, status: 'completed', text, updated_at: new Date().toISOString() });
    return { texto: '', transcricao: text };
  }),
  T('salvar_palavras_nicho_spy', 'Salvar palavras-chave do nicho', 'write', 'Grava as palavras-chave geradas pela IA para um nicho.', { id: id('do nicho'), palavras: z.array(z.string().min(2).max(80)).max(60), status: z.enum(['pronto', 'erro']), nota: z.string().max(2000).default('') }, async (a, { db }) =>
    ({ nicho: await get(db.from('spy_niches').update({ keywords: a.palavras, keywords_status: a.status, keywords_note: a.nota, updated_at: new Date().toISOString() }).eq('id', a.id).select('id,keywords').single()) })),
  T('registrar_busca_nicho_spy', 'Registrar busca do nicho', 'write', 'Registra o resultado de uma busca de ofertas na Biblioteca por um nicho (log por palavra-chave).', { id: id('do nicho'), novas_ofertas: z.int().min(0), log: z.array(z.object({ palavra: z.string().max(80), paginas: z.int().min(0), novas: z.int().min(0), nota: z.string().max(500).default('') })).max(80) }, async (a, { db }) => {
    if (a.log.length) await get(db.from('spy_niche_log').insert(a.log.map((l: { palavra: string; paginas: number; novas: number; nota: string }) => ({ niche_id: a.id, keyword: l.palavra, pages_found: l.paginas, new_offers: l.novas, note: l.nota }))).select('id'));
    return { nicho: await get(db.from('spy_niches').update({ last_search_at: new Date().toISOString(), last_search_new: a.novas_ofertas }).eq('id', a.id).select('id').single()) };
  }),
  T('paginas_conhecidas_spy', 'Páginas já no SPY', 'read', 'IDs de todas as páginas da Biblioteca que já estão ligadas a alguma oferta SPY (para não trazer de novo).', {}, async (_a, { db }) => {
    const rows = await get(db.from('spy_offer_pages').select('page_id').limit(20000)) as { page_id: string }[];
    return { page_ids: [...new Set(rows.map(r => r.page_id))] };
  }),
  // ---------- Operação (Low Ticket / Nutra) e spy de Low Ticket ----------
  T('ofertas_para_classificar_spy', 'Ofertas sem categoria', 'read', 'Ofertas SPY que a IA ainda precisa classificar em low_ticket ou nutra (ou reavaliar porque chegou informação nova, como o funil do WhatsApp). Não traz as que foram definidas à mão.', { limite: z.int().min(1).max(40).default(20) }, async (a, { db }) => {
    const offers = await get<any[]>(db.from('spy_offers').select('id,name,product,niche,page_name,ad_text,funnel_summary,funnel_price,operation_basis').eq('archived', false).neq('operation_by', 'manual').order('created_at', { ascending: false }).limit(500));
    if (!offers.length) return { ofertas: [] };
    const ads = await get<any[]>(db.from('spy_library_ads').select('spy_offer_id,title,body_text,cta_text,transcript,reach').in('spy_offer_id', offers.map(o => o.id)).order('reach', { ascending: false, nullsFirst: false }).limit(1000));
    const out: any[] = [];
    for (const { operation_basis, ...o } of offers) {
      const mine = ads.filter(x => x.spy_offer_id === o.id); const withText = mine.find(x => x.body_text) ?? mine[0]; const transcript = mine.find(x => x.transcript)?.transcript ?? '';
      const texto = withText?.body_text || o.ad_text || '';
      // Só volta para a IA quando aparece um tipo de informação que ela ainda não tinha visto.
      const base = [texto && 'anuncio', transcript && 'video', o.funnel_summary && 'funil'].filter(Boolean).join('+');
      if (!base || base === operation_basis) continue;
      out.push({ id: o.id, base, nome: o.name, produto: o.product, nicho: o.niche, titulo: withText?.title ?? '', texto_anuncio: texto.slice(0, 700), transcricao: transcript.slice(0, 900), funil: o.funnel_summary.slice(0, 700), preco: o.funnel_price.slice(0, 200) });
      if (out.length >= a.limite) break;
    }
    return { ofertas: out };
  }),
  T('classificar_ofertas_spy', 'Gravar categoria das ofertas SPY', 'write', 'Grava a categoria decidida pela IA: low_ticket (entrega digital: PDF, vídeo-aula, arquivo) ou nutra (produto físico); vazio = não deu para saber. Nunca muda a categoria definida à mão.', {
    itens: z.array(z.object({ id: id('da oferta SPY'), operacao: z.enum(['', 'low_ticket', 'nutra']), motivo: z.string().max(500).default(''), base: z.string().max(60).default('') })).min(1).max(40),
  }, async (a, { db }) => {
    let n = 0;
    for (const i of a.itens) {
      // Sem certeza não apaga uma categoria que já existia.
      const r = await get<any[]>(db.from('spy_offers').update({ operation_basis: i.base, operation_at: new Date().toISOString(), ...(i.operacao ? { operation: i.operacao, operation_by: 'ia', operation_reason: i.motivo } : {}) }).eq('id', i.id).neq('operation_by', 'manual').select('id'));
      n += r?.length ?? 0;
    }
    return { gravadas: n };
  }),
  T('proximo_termo_low_ticket', 'Próxima palavra do spy de Low Ticket', 'read', 'Usado pelo robô do PC: devolve a configuração e a próxima palavra a pesquisar (cria a busca diária quando estiver na hora). termo null = nada a fazer.', {}, async (_a, { db }) => {
    const [cfg, kw, runs, log] = await Promise.all([
      db.from('spy_settings').select('value').eq('key', 'low_ticket').maybeSingle(), get<LtKeyword[]>(db.from('lt_keywords').select('*').limit(1000)),
      get<any[]>(db.from('lt_runs').select('*').order('created_at', { ascending: false }).limit(20)),
      get<any[]>(db.from('lt_search_log').select('cost_usd,created_at').gte('created_at', new Date(Date.now() - 86_400_000).toISOString()).limit(1000)),
    ]);
    if (cfg.error) throw new ToolError(cfg.error.message);
    const config: LtConfig = { ...LT_DEFAULT, ...(cfg.data?.value ?? {}) };
    const gasto = log.reduce((s, l) => s + Number(l.cost_usd), 0);
    if (gasto >= config.gasto_dia_usd) return { termo: null, motivo: `limite de gasto do dia atingido (US$ ${gasto.toFixed(3)})` };
    const espera = waitReason(config, log.map(l => l.created_at), new Date());
    if (espera) return { termo: null, motivo: espera };
    let run = runs.find(r => r.status === 'rodando');
    if (!run) {
      const last = runs.find(r => r.origin === 'diaria');
      if (!config.diario || (last && Date.now() - Date.parse(last.created_at) < 23 * 3_600_000)) return { termo: null };
      const queue = pickKeywords(kw, { paises: config.paises, fontes: config.fontes, limite: config.termos_por_busca, now: new Date(), diaria: true }).map(k => k.id);
      if (!queue.length) return { termo: null };
      run = await get(db.from('lt_runs').insert({ origin: 'diaria', countries: config.paises, sources: config.fontes, queue, total: queue.length }).select('*').single());
    }
    const next = (run.queue as string[]).map(q => kw.find(k => k.id === q)).find(Boolean);
    if (!next) { await get(db.from('lt_runs').update({ status: 'concluida', queue: [], finished_at: new Date().toISOString() }).eq('id', run.id).select('id')); return { termo: null }; }
    // Supervisão: nas primeiras palavras o robô ainda lê 1.000 anúncios, para medir o que o limite menor deixaria para trás.
    const conferidas = config.conferir_palavras ? (await get<any[]>(db.from('lt_search_log').select('id').eq('audited', true).limit(100))).length : 0;
    return { config, conferir: conferidas < config.conferir_palavras, busca: { id: run.id, feitas: run.done, total: run.total }, termo: { id: next.id, texto: next.term, pais: next.country }, gasto_24h: gasto };
  }),
  T('paginas_low_ticket', 'Páginas já avaliadas (Low Ticket)', 'read', 'Das páginas informadas, devolve as que não precisam ser analisadas de novo: já decididas pela IA (e ainda no prazo) ou já cadastradas no SPY.', { pais: z.enum(['BR', 'MX']), page_ids: z.array(z.string().regex(/^\d+$/)).max(3000) }, async (a, { db }) => {
    const cadastradas: string[] = []; const pular = new Set<string>(); const reaproveitar: Record<string, string> = {}; const now = Date.now();
    for (let i = 0; i < a.page_ids.length; i += 200) {
      const ids = a.page_ids.slice(i, i + 200);
      const [seen, known] = await Promise.all([get<any[]>(db.from('lt_pages').select('page_id,decision,product,recheck_at').eq('country', a.pais).in('page_id', ids)), get<any[]>(db.from('spy_offer_pages').select('page_id').in('page_id', ids))]);
      known.forEach(p => { pular.add(p.page_id); cadastradas.push(p.page_id); });
      for (const p of seen) {
        if (!p.recheck_at || Date.parse(p.recheck_at) > now) pular.add(p.page_id);
        else if (p.decision === 'sem_escala' || p.decision === 'sem_dados') reaproveitar[p.page_id] = p.product; // a IA já disse que é low ticket: só mede a escala de novo
      }
    }
    return { pular: [...pular], ja_low_ticket: reaproveitar, cadastradas };
  }),
  T('registrar_termo_low_ticket', 'Registrar resultado de uma palavra (Low Ticket)', 'write', 'Usado pelo robô do PC: grava o resultado de uma palavra pesquisada, as decisões por página, o custo e as palavras novas que a IA descobriu, e avança a fila.', {
    busca_id: id('da busca'), termo_id: id('da palavra'), termo: z.string().max(80), pais: z.enum(['BR', 'MX']),
    anuncios_total: z.int().min(0).default(0), anuncios_vistos: z.int().min(0).default(0), anuncios_whatsapp: z.int().min(0).default(0), paginas_novas: z.int().min(0).default(0),
    paginas_low_ticket: z.int().min(0).default(0), paginas_com_escala: z.int().min(0).default(0), ofertas: z.int().min(0).default(0), custo_usd: z.number().min(0).default(0), nota: z.string().max(1000).default(''), falhou: z.boolean().default(false),
    paginas: ltPages.max(3000).default([]),
    palavras_novas: z.array(z.string().min(2).max(80)).max(40).default([]),
    conferida: z.boolean().default(false), detalhes: z.array(z.object({ produto: z.string().max(200).default(''), pagina: z.string().max(200).default(''), page_id: z.string().max(40), posicao: z.int().min(0), dias: z.int().min(0), anuncios: z.int().min(0), alcance: z.int().min(0).nullable().default(null), decisao: z.string().max(40), motivo: z.string().max(300).default('') })).max(300).default([]),
  }, async (a, { db }) => {
    await saveLtPages(db, a.pais, a.paginas);
    await get(db.from('lt_search_log').insert({ run_id: a.busca_id, keyword_id: a.termo_id, term: a.termo, country: a.pais, ads_total: a.anuncios_total, ads_seen: a.anuncios_vistos, ads_whatsapp: a.anuncios_whatsapp, pages_new: a.paginas_novas, pages_low_ticket: a.paginas_low_ticket, pages_scaled: a.paginas_com_escala, offers: a.ofertas, cost_usd: a.custo_usd, note: a.nota, audited: a.conferida, details: a.detalhes }).select('id'));
    const [k, run] = await Promise.all([get<any>(db.from('lt_keywords').select('*').eq('id', a.termo_id).maybeSingle()), get<any>(db.from('lt_runs').select('*').eq('id', a.busca_id).maybeSingle())]);
    // Falha técnica (Biblioteca fora do ar) não conta contra a palavra.
    if (k && !a.falhou) await get(db.from('lt_keywords').update({ searches: k.searches + 1, ads_seen: k.ads_seen + a.anuncios_vistos, ads_whatsapp: k.ads_whatsapp + a.anuncios_whatsapp, pages_new: k.pages_new + a.paginas_novas, offers_found: k.offers_found + a.ofertas, last_search_at: new Date().toISOString() }).eq('id', k.id).select('id'));
    let restam = 0;
    if (run) {
      const queue = (run.queue as string[]).filter(q => q !== a.termo_id); restam = queue.length;
      await get(db.from('lt_runs').update({ queue, done: run.done + 1, ...(!queue.length && run.status === 'rodando' ? { status: 'concluida', finished_at: new Date().toISOString() } : {}) }).eq('id', run.id).select('id'));
    }
    return { restam, palavras_criadas: await addSmartKeywords(db, a.pais, a.palavras_novas, `descoberta em "${a.termo}"`) };
  }),
  T('paginas_para_medir_low_ticket', 'Páginas de Low Ticket para medir', 'read', 'Páginas que a IA já aprovou como Low Ticket e que ainda precisam de medição de escala (a Biblioteca não respondeu, ou estavam pequenas e já passou o prazo). Traz também a configuração.', { limite: z.int().min(1).max(30).default(6) }, async (a, { db }) => {
    const [cfg, rows] = await Promise.all([db.from('spy_settings').select('value').eq('key', 'low_ticket').maybeSingle(),
      get<any[]>(db.from('lt_pages').select('page_id,country,page_name,product,reason').in('decision', ['sem_dados', 'sem_escala']).lt('recheck_at', new Date().toISOString()).order('decision').order('recheck_at').limit(a.limite))]);
    if (cfg.error) throw new ToolError(cfg.error.message);
    return { config: { ...LT_DEFAULT, ...(cfg.data?.value ?? {}) }, paginas: rows };
  }),
  T('registrar_paginas_low_ticket', 'Registrar medição de páginas (Low Ticket)', 'write', 'Grava o resultado da medição de páginas já aprovadas pela IA, fora de uma busca.', { pais: z.enum(['BR', 'MX']), paginas: ltPages.min(1).max(100) }, async (a, { db }) => { await saveLtPages(db, a.pais, a.paginas); return { ok: true }; }),
  T('exemplos_low_ticket', 'Transcrições para palavras inteligentes', 'read', 'Anúncios de ofertas de Low Ticket ainda não usados para criar palavras inteligentes, com texto e transcrição, e as palavras que já existem.', {}, async (_a, { db }) => {
    const usados = await db.from('spy_settings').select('value').eq('key', 'low_ticket_usados').maybeSingle();
    if (usados.error) throw new ToolError(usados.error.message);
    const done = new Set<string>(usados.data?.value?.ids ?? []);
    const offers = await get<any[]>(db.from('spy_offers').select('id,name,country').eq('operation', 'low_ticket').eq('archived', false).neq('review_status', 'reprovada').limit(500));
    if (!offers.length) return { anuncios: [], palavras: [] };
    // Já há palavras inteligentes de sobra esperando a vez: não gasta IA criando mais.
    const kw = await get<any[]>(db.from('lt_keywords').select('term,country,source,searches,active').limit(2000));
    if (kw.filter(k => k.source === 'inteligente' && k.active && !k.searches).length >= 40) return { anuncios: [], palavras: [] };
    const all = (await get<any[]>(db.from('spy_library_ads').select('spy_offer_id,library_ad_id,body_text,transcript,video_url,reach').in('spy_offer_id', offers.map(o => o.id)).order('reach', { ascending: false, nullsFirst: false }).limit(1000)));
    // No máximo 2 anúncios por oferta no total: página com 80 anúncios não pode gerar 80 listas parecidas.
    const usadosPor = new Map<string, number>();
    for (const x of all) if (done.has(x.library_ad_id)) usadosPor.set(x.spy_offer_id, (usadosPor.get(x.spy_offer_id) ?? 0) + 1);
    const ads = all.filter(x => !done.has(x.library_ad_id) && (usadosPor.get(x.spy_offer_id) ?? 0) < 2);
    // No máximo 1 anúncio por oferta a cada vez e 8 por rodada: variedade em vez de repetição.
    const por = new Map<string, any>();
    for (const x of ads) { const cur = por.get(x.spy_offer_id); if (!cur || (!cur.transcript && x.transcript)) por.set(x.spy_offer_id, x); }
    return { anuncios: [...por.values()].slice(0, 8).map(x => { const o = offers.find(y => y.id === x.spy_offer_id); return { library_ad_id: x.library_ad_id, oferta: o.name, pais: /mx|m[eé]xico/i.test(o.country) ? 'MX' : 'BR', texto: (x.body_text ?? '').slice(0, 900), transcricao: (x.transcript ?? '').slice(0, 1800), tem_video: !!x.video_url }; }), palavras: kw.map(k => ({ term: k.term, country: k.country })) };
  }),
  T('salvar_palavras_inteligentes', 'Salvar palavras inteligentes (Low Ticket)', 'write', 'Grava palavras criadas pela IA a partir das transcrições e marca os anúncios como usados. Ignora as que já existem.', { palavras: z.array(z.object({ termo: z.string().min(2).max(80), pais: z.enum(['BR', 'MX']) })).max(80), anuncios_usados: z.array(z.string().regex(/^\d+$/)).max(20).default([]) }, async (a, { db }) => {
    const criadas = await addSmartKeywords(db, 'BR', a.palavras.filter((p: any) => p.pais === 'BR').map((p: any) => p.termo), 'criada das transcrições') + await addSmartKeywords(db, 'MX', a.palavras.filter((p: any) => p.pais === 'MX').map((p: any) => p.termo), 'criada das transcrições');
    if (a.anuncios_usados.length) {
      const cur = await db.from('spy_settings').select('value').eq('key', 'low_ticket_usados').maybeSingle();
      if (cur.error) throw new ToolError(cur.error.message);
      await get(db.from('spy_settings').upsert({ key: 'low_ticket_usados', value: { ids: [...new Set([...(cur.data?.value?.ids ?? []), ...a.anuncios_usados])].slice(-2000) }, updated_at: new Date().toISOString() }).select('key'));
    }
    return { criadas };
  }),
  T('adicionar_link_spy', 'Colocar link na fila do SPY', 'write', 'Coloca o link de um anúncio achado na mão (Instagram, Biblioteca de Anúncios ou wa.me) na fila. O trabalhador do PC processa e cria a oferta pendente.', { url: z.string().max(2000).describe('Link do anúncio'), notas: z.string().max(2000).default(''), whatsapp: z.string().max(40).default('').describe('Número do WhatsApp do vendedor (opcional)'), mensagem: z.string().max(1000).default('').describe('Primeira mensagem a mandar nesse número (opcional)') }, async (a, { db, userId }) => {
    const v = spyLinkSchema.parse({ url: a.url, notes: a.notas, whatsapp: a.whatsapp, message: a.mensagem });
    const url = cleanSpyLink(v.url);
    const r = await db.from('spy_jobs').insert({ url, kind: detectSpyLinkKind(url), notes: v.notes, whatsapp_phone: v.whatsapp, whatsapp_message: v.whatsapp ? v.message : '', created_by: userId }).select('*').single();
    if (r.error) throw new ToolError(r.error.code === '23505' ? 'Esse link já está na fila.' : r.error.message);
    return { link: r.data };
  }),
  T('pegar_proximo_link_spy', 'Pegar próximo link da fila', 'write', 'Usado pelo trabalhador do PC: pega o link mais antigo da fila e marca como "processando". Devolve link null quando a fila está vazia.', {}, async (_a, { db }) => {
    const rows = await get<any[]>(db.rpc('claim_spy_job'));
    return { link: rows?.[0] ?? null };
  }),
  T('concluir_link_spy', 'Concluir link da fila', 'write', 'Usado pelo trabalhador do PC: informa o resultado de um link em processamento (oferta criada/encontrada ou mensagem de erro).', { id: id('do link na fila'), ok: z.boolean(), spy_offer_id: z.uuid().optional(), erro: z.string().max(2000).default('') }, async (a, { db }) =>
    ({ link: await get(db.rpc('finish_spy_job', { target: a.id, ok: a.ok, result_offer: a.spy_offer_id ?? null, message: a.erro })) })),
  T('listar_links_spy', 'Links na fila do SPY', 'read', 'Links enviados para o spy, com status (aguardando, processando, concluida, erro).', { status: z.enum(spyJobStatuses).optional(), limite: limit, pagina: page }, async (a, { db }) => {
    let q = db.from('spy_jobs').select('*', { count: 'exact' }).order('created_at', { ascending: false });
    if (a.status) q = q.eq('status', a.status);
    const r = await range(q, a);
    if (r.error) throw new ToolError(r.error.message);
    return { total: r.count, links: r.data };
  }),
  T('validar_origem_spy', 'Validar anúncio de origem do SPY', 'write', 'Registra se o anúncio que o spy viu no Instagram foi achado na Biblioteca. "confirmada" exige o library_ad_id (já registrado na oferta) e confirma que a Biblioteca é a certa; "a_conferir" quando há dúvida; "nao_encontrada" quando nenhum anúncio bate.', { id: id('da oferta SPY'), resultado: z.enum(['confirmada', 'a_conferir', 'nao_encontrada']), library_ad_id: z.string().regex(/^\d*$/).default('').describe('ID do anúncio de origem na Biblioteca'), observacao: z.string().max(2000).default('').describe('Como foi validado (texto igual, imagem igual, data...)') }, async (a, { db }) =>
    ({ validacao: await get(db.rpc('set_spy_offer_origin', { target_spy: a.id, result: a.resultado, library_ad: a.library_ad_id, observation: a.observacao })) })),
  T('revisar_oferta_spy', 'Aprovar ou reprovar oferta do SPY', 'write', 'Decide uma oferta da fila de aprovação. Reprovada é arquivada (some do painel, mas continua guardada para o spy não capturar de novo). Só administradores.', { id: id('da oferta SPY'), decisao: z.enum(['aprovada', 'reprovada']) }, async (a, { db }) => {
    await get(db.rpc('review_spy_offer', { target_spy: a.id, decision: a.decisao }));
    return { id: a.id, decisao: a.decisao };
  }),
  T('listar_fila_spy', 'Fila de aprovação do SPY', 'read', 'Ofertas capturadas automaticamente que esperam aprovação, com páginas e anúncios ativos.', { limite: limit, pagina: page }, async (a, { db }) => {
    const r = await range(db.from('spy_offers').select('id,name,page_name,ad_text,whatsapp_phone,whatsapp_prefill,niche,source,search_term,ai_tags,relevance_score,first_seen_at,origin_status,origin_ad_id,post_url,spy_offer_pages(page_id,page_name,active_ads,library_url)', { count: 'exact' }).eq('review_status', 'pendente').order('first_seen_at', { ascending: false }), a);
    if (r.error) throw new ToolError(r.error.message);
    return { total: r.count, fila: r.data };
  }),
  T('obter_biblioteca_spy', 'Biblioteca da oferta SPY', 'read', 'Páginas, anúncios da Biblioteca, fluxo do WhatsApp e histórico diário de uma oferta SPY.', { id: id('da oferta SPY') }, async (a, { db }) => {
    const offer = await one(db.from('spy_offers').select('*').eq('id', a.id), 'Oferta SPY');
    const [pages, ads, flow, daily] = await Promise.all([
      get(db.from('spy_offer_pages').select('*').eq('spy_offer_id', a.id).order('active_ads', { ascending: false, nullsFirst: false })),
      get(db.from('spy_library_ads').select('*').eq('spy_offer_id', a.id).order('started_on', { ascending: true })),
      get(db.from('spy_flow_steps').select('*').eq('spy_offer_id', a.id).order('position')),
      get(db.from('spy_offer_daily').select('*').eq('spy_offer_id', a.id).order('day', { ascending: false }).limit(60)),
    ]);
    return { oferta_spy: offer, paginas: pages, anuncios_biblioteca: ads, fluxo_whatsapp: flow, historico_diario: daily };
  }),
  T('criar_anuncio_spy', 'Salvar anúncio SPY', 'write', 'Salva um anúncio pesquisado. O vídeo entra depois, com enviar_arquivo e spy_id.', { ...partial(spyAdFields), name: spyAdFields.name }, async (a, { db }) => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const { id: _id, ...v } = spySchema.parse({ platform: '', original_url: '', library_url: '', copy: '', hook: '', cta: '', country: '', language: 'Português', niche: '', product: '', offer_id: null, spy_offer_id: null, captured_at: today, notes: '', tags: [], ...a });
    return { anuncio: await get(db.from('spy_references').insert(v).select('*').single()) };
  }),
  T('editar_anuncio_spy', 'Editar anúncio SPY', 'write', 'Altera os campos enviados de um anúncio SPY. archived arquiva ou restaura.', { id: id('do anúncio SPY'), ...partial(spyAdFields) }, async (a, { db }) => {
    const row = await one(db.from('spy_references').select('*').eq('id', a.id), 'Anúncio SPY');
    const { id: _id, ...v } = spySchema.parse(merge(row, a));
    return { anuncio: await get(db.from('spy_references').update(v).eq('id', a.id).select('*').single()) };
  }),
  T('favoritar_anuncio_spy', 'Favoritar anúncio SPY', 'write', 'Marca ou desmarca um anúncio como favorito.', { id: id('do anúncio SPY'), favorito: z.boolean() }, async (a, { db, userId }) => {
    await get(a.favorito ? db.from('spy_favorites').upsert({ reference_id: a.id, user_id: userId }, { ignoreDuplicates: true }) : db.from('spy_favorites').delete().eq('reference_id', a.id).eq('user_id', userId));
    return { id: a.id, favorito: a.favorito };
  }),
  T('criar_demanda_de_spy', 'Criar demanda a partir do SPY', 'write', 'Transforma anúncios SPY em criativos de uma demanda nova, ou de uma existente.', { spy_ids: z.array(z.uuid()).min(1).max(100), offer_id: id('da oferta operacional'), title: z.string().trim().min(1).max(200).describe('Título da demanda'), editor_id: id('do editor').optional(), existing_demand_id: id('de uma demanda existente').optional() }, async (a, { db }) =>
    ({ demanda_id: await get(db.rpc('create_from_spy', { reference_ids: a.spy_ids, target_offer: a.offer_id, demand_title: a.title, ...(a.editor_id ? { target_editor: a.editor_id } : {}), ...(a.existing_demand_id ? { existing_demand: a.existing_demand_id } : {}) })) })),
  T('gerar_capa_spy', 'Gerar capa com IA', 'write', 'Gera uma capa com IA para a oferta SPY e salva. GASTA crédito da OpenAI. Pode levar mais de 1 minuto.', { spy_offer_id: id('da oferta SPY') }, async (a, ctx) => {
    const offer = await one(ctx.db.from('spy_offers').select('name').eq('id', a.spy_offer_id), 'Oferta SPY');
    const r = await fetch(`${ctx.origin}/api/spy-cover/${a.spy_offer_id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.token}` }, body: JSON.stringify({ stream: false }) });
    const body = await r.json().catch(() => null) as any;
    const b64 = body?.data?.[0]?.b64_json;
    if (!r.ok || !b64) throw new ToolError(body?.message || 'A IA não retornou uma imagem.');
    const slug = offer.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 80);
    return storeFile(ctx, { spy_offer_id: a.spy_offer_id, spy_section: 'cover', purpose: 'reference' }, `capa-${slug}.png`, new Uint8Array(Buffer.from(b64, 'base64')));
  }, true),
  T('transcrever_anuncio', 'Transcrever vídeo', 'write', 'Transcreve o vídeo (até 20 MB) de um anúncio SPY e salva o texto. GASTA crédito da OpenAI, menos quando já foi transcrito.', { file_id: id('do arquivo de vídeo do anúncio') }, async (a, ctx) => {
    const r = await fetch(`${ctx.origin}/api/spy-transcription/${a.file_id}`, { method: 'POST', headers: { Authorization: `Bearer ${ctx.token}` } });
    const raw = await r.text();
    if (!r.ok) { let m = ''; try { m = JSON.parse(raw).message; } catch { /* texto puro */ } throw new ToolError(m || 'Não foi possível transcrever o vídeo.'); }
    const t = await one(ctx.db.from('spy_transcriptions').select('status,text,error').eq('file_id', a.file_id), 'Transcrição');
    if (t.status !== 'completed') throw new ToolError(t.error || 'A transcrição não terminou.');
    return { arquivo_id: a.file_id, texto: t.text };
  }, true),

  // ---------- Publicação e performance ----------
  T('criar_publicacao', 'Registrar publicação', 'write', 'Registra no sistema o anúncio publicado de uma versão aprovada. Não publica na plataforma de anúncios.', { ...partial(pubFields), version_id: pubFields.version_id, ad_id: pubFields.ad_id, campaign: pubFields.campaign, published_at: pubFields.published_at }, async (a, { db }) => {
    const { id: _id, ...v } = publicationSchema.parse({ ad_url: '', ad_set: '', status: 'Publicado', ...a });
    return { publicacao: await get(db.from('publications').insert(v).select('*').single()) };
  }),
  T('editar_publicacao', 'Editar publicação', 'write', 'Altera os campos enviados de uma publicação, inclusive o status.', { id: id('da publicação'), ...partial(pubFields) }, async (a, { db }) => {
    const row = await one(db.from('publications').select('*').eq('id', a.id), 'Publicação');
    const { id: _id, ...v } = publicationSchema.parse(merge(row, a));
    return { publicacao: await get(db.from('publications').update(v).eq('id', a.id).select('*').single()) };
  }),
  T('lancar_performance', 'Lançar resultado', 'write', 'Lança o resultado de um dia para uma oferta ou um criativo.', { ...partial(perfFields), offer_id: perfFields.offer_id, date: perfFields.date, currency: perfFields.currency }, async (a, { db }) => savePerformance(db, { item_id: null, ad_spend: 0, revenue: 0, orders: 0, leads: 0, product_cost: 0, delivery_cost: 0, payment_fees: 0, other_cost: 0, conversion_currency: null, conversion_rate: null, ...a })),
  T('editar_performance', 'Editar resultado', 'write', 'Altera um lançamento. archived: true tira dos resultados.', { id: id('do lançamento'), ...partial(perfFields) }, async (a, { db }) => savePerformance(db, merge(await one(db.from('performance_daily').select('*').eq('id', a.id), 'Lançamento'), a))),

  // ---------- Arquivos ----------
  T('enviar_arquivo', 'Enviar arquivo', 'write', 'Guarda um arquivo a partir de um link https público (até 50 MB) ou de um texto. Formatos: MP4, MOV, JPG, PNG, WEBP, PDF, TXT, DOCX. Com purpose final e item_id, cria uma nova versão do criativo e muda o status para Aguardando aprovação.', { ...target, url: z.url().optional().describe('Link direto do arquivo'), texto: z.string().max(200_000).optional().describe('Conteúdo para salvar como .txt'), nome: str('Nome com extensão, ex.: video.mp4').optional() }, async (a, ctx) => {
    if (!!a.url === (a.texto !== undefined)) throw new ToolError('Envie url ou texto, um dos dois.');
    if (a.texto !== undefined) return storeFile(ctx, a, `${(a.nome ?? 'texto').replace(/\.txt$/i, '')}.txt`, new TextEncoder().encode(a.texto));
    const f = await downloadPublicFile(a.url);
    let name = a.nome ?? f.name;
    if (!MIME[extOf(name)]) { const ext = Object.entries(MIME).find(([, m]) => m === f.type)?.[0]; if (ext) name = `${name}.${ext}`; }
    if (f.type === 'text/html') throw new ToolError('O link abre uma página, não um arquivo. Use o link direto de download.');
    return storeFile(ctx, a, name, f.bytes);
  }, true),
  T('preparar_envio', 'Preparar envio de arquivo', 'write', 'Para enviar um arquivo que está com você: devolve um endereço temporário que aceita PUT com o conteúdo. Depois chame concluir_envio.', { ...target, nome: str('Nome com extensão'), tamanho_bytes: z.int().min(1).max(MAX_BYTES) }, async (a, ctx) => {
    const saved = await registerFile(ctx, a, a.nome, a.tamanho_bytes);
    const r = await ctx.db.storage.from(BUCKET).createSignedUploadUrl(saved.path);
    if (r.error) { await ctx.db.from('files').delete().eq('id', saved.id); throw new ToolError(r.error.message); }
    return { file_id: saved.id, metodo: 'PUT', endereco: r.data.signedUrl, content_type: saved.mime_type };
  }),
  T('concluir_envio', 'Concluir envio de arquivo', 'write', 'Confirma o arquivo enviado com preparar_envio e, quando for final, cria a versão e muda o status para Aguardando aprovação.', { file_id: id('devolvido por preparar_envio') }, async (a, ctx) => finishFile(ctx, a.file_id)),
  T('excluir_arquivo', 'Excluir arquivo', 'delete', 'Exclui DEFINITIVAMENTE um anexo. Versões finais saem com excluir_versao.', { id: id('do arquivo') }, async (a, ctx) => removeFiles(ctx, await get(ctx.db.rpc('delete_file', { target_file: a.id })))),

  T('limpar_arquivos_orfaos', 'Limpar arquivos órfãos', 'delete', 'Apaga do armazenamento os arquivos que não pertencem mais a nenhum registro do sistema (sobras com mais de 1 hora).', {}, async (_a, ctx) => {
    await requireAdmin(ctx);
    return (await import('../storage-cleanup.server')).removeOrphans();
  }),

  // ---------- Equipe e conta ----------
  T('testar_conexoes', 'Testar conexões', 'read', 'Confere se as chaves do Supabase e da OpenAI configuradas na Vercel estão funcionando. Não mostra as chaves e não gasta crédito.', {}, async (_a, ctx) => {
    await requireAdmin(ctx);
    const kind = (v?: string) => !v?.trim() ? 'não configurada' : /^sb_secret_/.test(v.trim()) ? 'chave secreta do Supabase' : /^sb_publishable_/.test(v.trim()) ? 'chave pública do Supabase' : /^eyJ/.test(v.trim()) ? 'chave antiga do Supabase (JWT)' : /^sk-/.test(v.trim()) ? 'chave da OpenAI' : 'formato não reconhecido';
    const supabase = await (async () => { try { const r = await (await ctx.admin()).from('mcp_keys').select('id').limit(1); return r.error ? hideKeys(r.error.message) : 'ok'; } catch { return 'falhou: confira se a chave foi colada inteira'; } })();
    const openai = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${process.env['OPENAI_API_KEY']?.replace(/\s+/g, '') ?? ''}` } }).then((r) => (r.ok ? 'ok' : `recusada (HTTP ${r.status})`), () => 'sem resposta');
    return { SUPABASE_SERVICE_ROLE_KEY: { tipo: kind(process.env['SUPABASE_SERVICE_ROLE_KEY']), teste: supabase }, OPENAI_API_KEY: { tipo: kind(process.env['OPENAI_API_KEY']), teste: openai } };
  }),
  T('convidar_membro', 'Convidar para a equipe', 'write', 'Envia um convite por e-mail para entrar no sistema com as funções escolhidas. Confirme o e-mail com a pessoa antes.', { email: z.email(), display_name: str('Nome'), roles: z.array(z.enum(roles)).min(1).describe('admin, editor, spy e/ou traffic') }, async (a, ctx) => {
    await requireAdmin(ctx);
    const v = inviteSchema.parse({ ...a, origin: ctx.origin }); const email = v.email.toLowerCase(); const admin = await ctx.admin();
    if ((await admin.from('team_invitations').insert({ email, display_name: v.display_name, roles: v.roles, invited_by: ctx.userId })).error) throw new ToolError('Este e-mail já possui um convite.');
    if (await sendInvite(ctx, email)) { await admin.from('team_invitations').delete().eq('email', email).is('accepted_at', null); throw new ToolError('Não foi possível enviar o convite. Verifique o e-mail ou tente mais tarde.'); }
    return { convidado: email, funcoes: v.roles };
  }, true),
  T('reenviar_convite', 'Reenviar convite', 'write', 'Reenvia o e-mail de um convite pendente.', { id: id('do convite (listar_equipe)') }, async (a, ctx) => {
    await requireAdmin(ctx);
    const i = await one(ctx.db.from('team_invitations').select('email,accepted_at').eq('id', a.id), 'Convite');
    if (i.accepted_at) throw new ToolError('Este convite já foi aceito.');
    if (await sendInvite(ctx, i.email)) throw new ToolError('Não foi possível reenviar o convite.');
    return { reenviado: i.email };
  }, true),
  T('definir_funcoes', 'Definir funções de um membro', 'write', 'Troca TODAS as funções da pessoa pelas enviadas. Muda o que ela pode acessar.', { user_id: id('da pessoa'), roles: z.array(z.enum(roles)).min(1) }, async (a, { db }) => {
    await get(db.rpc('set_member_roles', { target: a.user_id, new_roles: a.roles }));
    return { user_id: a.user_id, funcoes: a.roles };
  }),
  T('marcar_notificacoes_lidas', 'Marcar notificações como lidas', 'write', 'Marca uma notificação, ou todas quando não há id.', { id: id('da notificação').optional() }, async (a, { db, userId }) => {
    let q = db.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', userId).is('read_at', null);
    if (a.id) q = q.eq('id', a.id);
    return { marcadas: (await get(q.select('id'))).length };
  }),
  T('editar_perfil', 'Editar meu nome', 'write', 'Muda o nome de exibição do usuário conectado.', { display_name: z.string().trim().min(1).max(100) }, async (a, { db, userId }) =>
    ({ perfil: await get(db.from('profiles').update(a).eq('id', userId).select('id,display_name').single()) })),
];

async function savePerformance(db: any, input: any) {
  const { id: row, ...v } = performanceSchema.parse(input);
  if (v.item_id) {
    const i = await one(db.from('demand_items').select('demands!inner(offer_id)').eq('id', v.item_id), 'Criativo');
    if (i.demands.offer_id !== v.offer_id) throw new ToolError('Criativo não pertence à oferta.');
  }
  return { lancamento: await get((row ? db.from('performance_daily').update(v).eq('id', row) : db.from('performance_daily').insert(v)).select('*').single()) };
}
