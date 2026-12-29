import type { QueryClient } from '@tanstack/react-query';
import { getWorkspace } from './dr.functions';
import { getOperations } from './operations.functions';
import { getSpyLibrary, getSpyLibrarySummaries } from './spy-library.functions';

type Area = 'spy' | 'creative' | 'finance' | 'notifications';

// Pedidos usados pelas telas e também adiantados pelas rotas: tudo sai junto, em vez de um esperar o outro.
export const workspaceQuery = { queryKey: ['workspace'], queryFn: () => getWorkspace({ data: { scope: 'all' } }), staleTime: 60_000 };
export const operationsQuery = (area: Area) => ({ queryKey: ['operations', area], queryFn: () => getOperations({ data: area }), staleTime: 60_000 });
export const summariesQuery = { queryKey: ['spy-library-summaries'], queryFn: () => getSpyLibrarySummaries(), staleTime: 300_000 };
export const libraryQuery = (id: string) => ({ queryKey: ['spy-library', id], queryFn: () => getSpyLibrary({ data: { id } }), staleTime: 30_000 });

export const prefetchAreas = (qc: QueryClient, ...areas: Area[]) => { for (const a of areas) void qc.prefetchQuery(operationsQuery(a)); };
