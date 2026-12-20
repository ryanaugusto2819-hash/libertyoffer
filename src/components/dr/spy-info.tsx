// Aba "Informações" da oferta SPY: dados da oferta (a IA vai preencher), observações e capa.
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Globe, Languages, Package, Save, Sparkles, Tag, Target, Wallet, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { saveSpyOffer } from '@/lib/operations.functions';
import { spyOfferSchema } from '@/lib/operations-schemas';
import { getSpyOfferInfo } from '@/lib/spy-library.functions';
import { errorMessage } from './common';

type Offer = { id: string; name: string; product?: string | null; niche?: string | null; country?: string | null; language?: string | null; notes?: string | null } & Record<string, unknown>;

function Field({ icon: Icon, label, value, wide = false }: { icon: typeof Tag; label: string; value: string; wide?: boolean }) {
  return <div className={`rounded-xl border bg-card p-3 ${wide ? 'sm:col-span-2' : ''}`}>
    <p className="muted inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide"><Icon size={12} />{label}</p>
    <p className={`mt-1 text-sm ${value ? 'font-medium whitespace-pre-wrap' : 'muted italic'}`}>{value || 'A IA vai preencher'}</p>
  </div>;
}

export function SpyOfferInfoPanel({ offer, canWrite, cover }: { offer: Offer; canWrite: boolean; cover: ReactNode }) {
  const getInfo = useServerFn(getSpyOfferInfo); const save = useServerFn(saveSpyOffer); const qc = useQueryClient();
  const info = useQuery({ queryKey: ['spy-offer-info', offer.id], queryFn: () => getInfo({ data: { id: offer.id } }) });
  const [notes, setNotes] = useState(offer.notes ?? ''); const [saving, setSaving] = useState(false);
  useEffect(() => { setNotes(offer.notes ?? ''); }, [offer.id, offer.notes]);
  const i = info.data;
  const dirty = notes !== (offer.notes ?? '');

  return <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
    <div className="grid gap-5 content-start">
      <section className="rounded-2xl border bg-gradient-to-br from-primary/10 via-transparent to-transparent p-4 grid gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="text-base font-semibold">Informações da oferta</h2>
            <p className="muted text-xs">A IA vai transcrever os áudios dos anúncios e preencher estes campos{i?.ai_info_at ? ` · gerado em ${new Date(i.ai_info_at).toLocaleString('pt-BR')}` : ''}.</p></div>
          <Button onClick={() => toast.info('Em breve: a IA vai transcrever os anúncios e preencher as informações da oferta.')}><Sparkles />Gerar informações da oferta</Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field icon={Package} label="Produto" value={offer.product ?? ''} />
          <Field icon={Tag} label="Tipo de produto" value={i?.product_type ?? ''} />
          <Field icon={Target} label="Nicho" value={offer.niche ?? ''} />
          <Field icon={Wallet} label="Preço" value={i?.funnel_price ?? ''} />
          <Field icon={Globe} label="País" value={offer.country ?? ''} />
          <Field icon={Languages} label="Idioma" value={offer.language ?? ''} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field icon={Wrench} label="Mecanismo único" value={i?.unique_mechanism ?? ''} />
          <Field icon={Target} label="Mecanismo do problema" value={i?.problem_mechanism ?? ''} />
          <Field icon={Sparkles} label="Descrição da oferta (IA)" value={i?.ai_description ?? ''} wide />
        </div>
      </section>

      <section className="rounded-2xl border bg-card p-4 grid gap-3">
        <div className="flex items-center justify-between gap-2"><h2 className="text-base font-semibold">Observações</h2>
          {canWrite && <Button size="sm" disabled={!dirty || saving} onClick={async () => {
            setSaving(true);
            try { await save({ data: spyOfferSchema.parse({ ...offer, notes }) }); await qc.invalidateQueries({ queryKey: ['operations', 'spy'] }); toast.success('Observação salva'); }
            catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
          }}><Save />{saving ? 'Salvando…' : 'Salvar'}</Button>}
        </div>
        <Textarea value={notes} onChange={e => setNotes(e.target.value)} readOnly={!canWrite} rows={5} placeholder="Escreva suas observações sobre esta oferta: o que chamou atenção, ideias de modelagem, pontos fortes do funil…" />
      </section>
    </div>
    <aside className="rounded-2xl border bg-card p-4 content-start grid gap-3">{cover}</aside>
  </div>;
}
