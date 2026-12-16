// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only; aqui o destino é a Vercel), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// O tipo do pacote não lista a opção `vercel`, mas ele repassa tudo ao Nitro.
const vercelNitro = {
  preset: "vercel",
  vercel: { functions: { maxDuration: 300, regions: ["gru1"] } },
};

export default defineConfig({
  // Publicado na Vercel. gru1 = São Paulo, a mesma região do banco.
  nitro: vercelNitro,
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
