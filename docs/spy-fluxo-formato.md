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
