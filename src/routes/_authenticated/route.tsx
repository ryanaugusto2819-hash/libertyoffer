import { createFileRoute,redirect,Outlet } from '@tanstack/react-router';
import { supabase } from '@/integrations/supabase/client';
import { workspaceQuery } from '@/lib/prefetch';
import { WorkspaceProvider } from '@/components/dr/workspace';
import { Shell } from '@/components/dr/shell';
export const Route=createFileRoute('/_authenticated')({ssr:false,// getSession lê o login salvo no navegador (sem ir ao servidor a cada clique). Quem confere o login de verdade é o servidor, em cada pedido de dados.
 beforeLoad:async({context})=>{const {data,error}=await supabase.auth.getSession();if(error||!data.session)throw redirect({to:'/auth'});void context.queryClient.prefetchQuery(workspaceQuery);},component:AuthenticatedLayout});
function AuthenticatedLayout(){return <WorkspaceProvider><Shell><Outlet/></Shell></WorkspaceProvider>;}
