import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient({
    // Voltar para uma tela já aberta usa o que está guardado e atualiza por trás, sem tela de "carregando".
    defaultOptions: { queries: { staleTime: 30_000, gcTime: 30 * 60_000 } },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Baixa a tela quando o mouse passa no link, antes do clique.
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
  });

  return router;
};
