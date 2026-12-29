import { createFileRoute } from '@tanstack/react-router';
import { drHead } from '@/lib/dr-head';
import { Approvals } from '@/components/dr/approvals';
export const Route=createFileRoute('/_authenticated/aprovacoes')({head:()=>drHead('Aprovação','Vídeos prontos esperando a sua decisão.'),component:Approvals});
