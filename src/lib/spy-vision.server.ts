// IA que olha a tela do celular do SPY (só nos links mandados à mão): diz se o anúncio está na tela,
// onde fica o botão do anúncio e qual o nome do anunciante. Modelo barato com visão.
export type SpyScreen = {
  tela: 'anuncio' | 'feed' | 'carregando' | 'outro';
  patrocinado: boolean;
  botao: { x: number; y: number; texto: string; cor: 'verde' | 'azul' | 'cinza' | 'outra' } | null;
  anunciante: string;
  perfil_instagram: string;
  observacao: string;
};

const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['tela', 'patrocinado', 'botao', 'anunciante', 'perfil_instagram', 'observacao'],
  properties: {
    tela: { type: 'string', enum: ['anuncio', 'feed', 'carregando', 'outro'] },
    patrocinado: { type: 'boolean' },
    botao: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['x', 'y', 'texto', 'cor'], properties: {
      x: { type: 'number' }, y: { type: 'number' }, texto: { type: 'string' }, cor: { type: 'string', enum: ['verde', 'azul', 'cinza', 'outra'] } } }] },
    anunciante: { type: 'string' },
    perfil_instagram: { type: 'string' },
    observacao: { type: 'string' },
  },
} as const;

const PROMPT = `Você vê o print da tela de um celular Android com o Instagram aberto. O objetivo é tocar no botão do ANÚNCIO que leva ao WhatsApp.
Responda:
- tela: "anuncio" se a tela mostra um post/Reel patrocinado (ou a página de um anunciante com o anúncio); "feed" se é o feed inicial com stories no topo; "carregando" se a tela está em branco/carregando; "outro" para qualquer outra coisa (perfil, comentários, navegador, WhatsApp...).
- patrocinado: true se aparece "Patrocinado"/"Sponsored".
- botao: o botão do anúncio (faixa larga com texto como "Conversar no WhatsApp", "Enviar mensagem", "Saiba mais"). Dê o CENTRO em fração da imagem (x e y de 0 a 1, a partir do canto superior esquerdo), o texto e a cor do fundo. null se não houver. NUNCA aponte para curtir, comentar, compartilhar, salvar, seguir, caixa de comentário, "Você tem interesse nesse anúncio?" ou o vídeo.
- anunciante: nome do anunciante como aparece ao lado de "Patrocinado" (ex.: "Helena Especialista"); vazio se não houver.
- perfil_instagram: @ do perfil se aparecer; vazio se não.
- observacao: uma frase curta.`;

export async function analyzeSpyScreen(imageBase64: string, mime: string): Promise<SpyScreen> {
  const apiKey = process.env['OPENAI_API_KEY']?.replace(/\s+/g, '');
  if (!apiKey) throw new Error('A chave de IA não está configurada.');
  const model = process.env['SPY_VISION_MODEL'] || 'gpt-5.6-terra';
  const call = (effort: boolean) => fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      // sem raciocínio: é só olhar a tela (mais rápido e barato)
      ...(effort ? { reasoning_effort: 'none' } : {}),
      response_format: { type: 'json_schema', json_schema: { name: 'tela_spy', strict: true, schema: SCHEMA } },
      messages: [{ role: 'user', content: [
        { type: 'text', text: PROMPT },
        { type: 'image_url', image_url: { url: `data:${mime};base64,${imageBase64}`, detail: 'high' } },
      ] }],
    }),
  });
  let r = await call(true);
  if (r.status === 400) {
    const peek = await r.clone().json().catch(() => null) as { error?: { message?: string; param?: string } } | null;
    if (/reasoning/i.test(`${peek?.error?.param ?? ''} ${peek?.error?.message ?? ''}`)) r = await call(false);
  }
  const data = await r.json().catch(() => null) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } } | null;
  if (!r.ok) throw new Error(data?.error?.message || `A IA respondeu com erro ${r.status}.`);
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('A IA não respondeu.');
  const out = JSON.parse(text) as SpyScreen;
  if (out.botao) {
    out.botao.x = Math.min(1, Math.max(0, out.botao.x));
    out.botao.y = Math.min(1, Math.max(0, out.botao.y));
  }
  return out;
}
