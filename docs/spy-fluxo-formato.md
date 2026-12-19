# Formato padrão do fluxo espionado

O agente do funil (WhatsApp no celular em nuvem) grava, o LibertyOffer guarda em `spy_flow_steps`,
e o agente da LEONA lê para recriar o fluxo.

```json
{
  "oferta": {
    "page_name": "Receitas da Vó",
    "ad_text": "Texto do anúncio...",
    "whatsapp_phone": "+5511999999999",
    "whatsapp_prefill": "Olá! Quero saber mais",
    "source": "nativo",
    "search_term": "receitas de natal",
    "library_url": "https://www.facebook.com/ads/library/?..."
  },
  "etapas": [
    { "position": 1, "sender": "cliente",    "kind": "texto",  "content": "Olá! Quero saber mais", "delay_seconds": 0,  "trigger": "sequencia" },
    { "position": 2, "sender": "anunciante", "kind": "audio",  "transcript": "Oi, tudo bem? ...",       "delay_seconds": 4,  "trigger": "resposta_cliente" },
    { "position": 3, "sender": "anunciante", "kind": "imagem", "content": "legenda da imagem",          "delay_seconds": 10, "trigger": "sequencia" },
    { "position": 4, "sender": "anunciante", "kind": "link",   "content": "https://checkout...",        "delay_seconds": 6,  "trigger": "sequencia" }
  ]
}
```

Regras:
- `delay_seconds` = tempo desde a mensagem anterior.
- `trigger`: `sequencia` (vem sozinha depois da anterior) ou `resposta_cliente` (só depois que o cliente responde).
- Mídias ficam em `files` (seção `whatsapp_flow`) e a etapa aponta pelo `file_id`.
- O agente para no checkout: não paga e não envia dados reais.

## Como enviar para o LibertyOffer

Tudo entra pela ferramenta `registrar_captura_spy` do MCP do LibertyOffer (`POST /api/mcp`, chave criada em Configurações > MCP).
O mesmo pacote serve para o spy do celular, o agente da Biblioteca e o script do navegador — cada um manda só o que tem:

```json
{
  "oferta":   { "page_name": "Helena", "ad_text": "📦 PAGUE SOMENTE NA ENTREGA", "whatsapp_phone": "(11) 99999-8888", "pais": "BR" },
  "paginas":  [ { "page_id": "544261512107297", "page_name": "Helena Especialista", "active_ads": 66,
                  "library_url": "https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=BR&view_all_page_id=544261512107297" } ],
  "anuncios": [ { "library_ad_id": "4669353266642743", "page_id": "544261512107297", "started_on": "2026-12-17", "reach": 12500 } ],
  "fluxo":    [ { "position": 1, "sender": "cliente", "kind": "texto", "content": "Olá!" } ]
}
```

Exemplo de chamada (script):

```bash
curl -s -X POST "$LIBERTYOFFER_URL/api/mcp" -H "Authorization: Bearer $LIBERTYOFFER_MCP_KEY" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"registrar_captura_spy","arguments":{ ...pacote... }}}'
```

Regras de junção (função `ingest_spy_capture`):
1. `oferta.spy_offer_id`, se vier.
2. Mesmo número de WhatsApp (normalizado: `(11) 99999-8888` = `+5511999998888`; sem "+", recebe o DDI do `pais`).
3. Alguma página (`page_id`) já ligada a uma oferta.
4. Mesmo nome de página + mesmo texto do anúncio.
5. Senão, cria oferta nova como **pendente** (fila em `listar_fila_spy`, decisão em `revisar_oferta_spy`).

Campos vazios nunca apagam dados já salvos. Um anúncio da Biblioteca já ligado a outra oferta não é movido.
Vídeos e prints: `preparar_envio` / `concluir_envio` com `spy_offer_id` e seção `ads`, depois o `file_id` vai no anúncio.

## Links colados à mão (fila)

Na Central de SPY: **Adicionar por link** (Instagram, Biblioteca de Anúncios ou wa.me) e **Fila** (ofertas pendentes + links enviados).
O trabalhador do PC repete:

1. `pegar_proximo_link_spy` → `{ link: { id, url, kind } }` ou `{ link: null }` (fila vazia: espera alguns minutos).
2. Processa conforme `kind`: `instagram` abre no celular em nuvem; `biblioteca` abre no navegador; `whatsapp` abre o funil.
3. `registrar_captura_spy` com `oferta.source = "manual"` → recebe `spy_offer_id`.
4. `concluir_link_spy` com `ok: true` e o `spy_offer_id` (ou `ok: false` e `erro`).

Link preso em "processando" por mais de 30 min volta para a fila sozinho (até 3 tentativas).

## Validação do anúncio de origem

Depois de achar a Biblioteca, o agente procura entre os anúncios da oferta o que o spy viu no Instagram e registra com `validar_origem_spy`:
- `confirmada` + `library_ad_id` → Biblioteca certa; a Fila mostra "rodando há N dias" pelo início daquele anúncio.
- `a_conferir` → candidatos parecidos, sem certeza.
- `nao_encontrada` → nenhum anúncio bate (Biblioteca pode estar errada).
O anúncio precisa já estar registrado na oferta (`registrar_captura_spy` com `anuncios`).
