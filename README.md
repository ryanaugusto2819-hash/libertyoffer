# LibertyOffer

App de operação da Liberty (ofertas, demandas, criativos, Central de SPY e performance).

- **Site:** https://libertyoffer.vercel.app (Vercel, publica sozinho a cada commit no branch `migrar-vercel`)
- **Banco, login e arquivos:** Supabase, projeto `libertyoffer` (São Paulo)
- **IA (capas e transcrição):** API da OpenAI

O branch `main` continua ligado ao Lovable, com o banco antigo.

## Chaves secretas (na Vercel, nunca no código)

- `SUPABASE_SERVICE_ROLE_KEY`: convites da equipe e transcrições
- `OPENAI_API_KEY`: capas e transcrições

## MCP

Servidor em `/api/mcp` (HTTP, JSON-RPC). Login: `Authorization: Bearer <chave>`, com a chave gerada em Configurações > MCP por um administrador.
As ferramentas ficam em `src/lib/mcp/tools.server.ts` e rodam com a sessão do dono da chave, então valem as permissões do app. As ações de escrita ficam em `mcp_logs`.

## Desenvolvimento

```sh
bun install
bun run dev
bun run test
```

Banco novo do zero: rodar `drizzle/migrations/*.sql` em ordem de nome e depois `supabase/seguranca.sql`.
