import { z } from 'zod';
import { offerStatuses } from './dr-schemas';
export const spyOfferStatusSchema=z.object({id:z.string().uuid(),status:z.enum(offerStatuses)});
export const deleteSpyOfferSchema=z.object({id:z.string().uuid(),confirmation_name:z.string().trim().min(1).max(160)});
export function isSpyResearchOffer(offer:{operational_offer_id?:string|null}){return !offer.operational_offer_id;}
export const currencies=['BRL','USD','MXN','ARS','ZAR','EUR'] as const;
const url=z.union([z.literal(''),z.string().url().refine(v=>/^https?:\/\//.test(v))]).default('');
export const spySectionSchema=z.enum(['ads','whatsapp_flow','deliverables','cover']);
export const spyOfferSchema=z.object({id:z.string().uuid().optional(),name:z.string().trim().min(1).max(160),product:z.string().max(200).default(''),niche:z.string().max(100).default(''),country:z.string().max(100).default(''),language:z.string().max(100).default('Português'),library_url:url,sales_url:url,whatsapp_url:url,notes:z.string().max(5000).default(''),status:z.enum(offerStatuses).default('Ideia'),archived:z.boolean().default(false)});
export const spySchema=z.object({id:z.string().uuid().optional(),name:z.string().trim().min(1).max(200),platform:z.string().max(100),original_url:url,library_url:url,copy:z.string().max(10000),hook:z.string().max(1000),cta:z.string().max(1000),country:z.string().max(100),language:z.string().max(100),niche:z.string().max(100),product:z.string().max(200),offer_id:z.string().uuid().nullable(),spy_offer_id:z.string().uuid().nullable().optional(),captured_at:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),notes:z.string().max(5000),tags:z.array(z.string().max(60)).max(30),archived:z.boolean().default(false)});
export const publicationSchema=z.object({id:z.string().uuid().optional(),version_id:z.string().uuid(),ad_id:z.string().trim().min(1).max(200),ad_url:url,campaign:z.string().trim().min(1).max(200),ad_set:z.string().max(200),published_at:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),status:z.enum(['Publicado','Pausado','Encerrado'])});
export const reviewSchema=z.object({version_id:z.string().uuid(),decision:z.enum(['Aprovado','Ajustes solicitados']),notes:z.string().max(5000)}).refine(v=>v.decision!=='Ajustes solicitados'||v.notes.trim().length>0,'Informe os ajustes necessários');
const money=z.coerce.number().finite().min(0);
export const performanceSchema=z.object({id:z.string().uuid().optional(),offer_id:z.string().uuid(),item_id:z.string().uuid().nullable(),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),currency:z.enum(currencies),ad_spend:money,revenue:money,orders:z.coerce.number().int().min(0),leads:z.coerce.number().int().min(0),product_cost:money,delivery_cost:money,payment_fees:money,other_cost:money,conversion_currency:z.enum(currencies).nullable(),conversion_rate:z.coerce.number().positive().nullable(),archived:z.boolean().default(false)}).refine(v=>(v.conversion_currency===null)===(v.conversion_rate===null),'Informe moeda e taxa de conversão juntas');
/** Um anúncio pode ter vários status. Ativo ou Pausado vem da Meta; Validado e Testando são marcados à mão. */
export const adStages=['Ativo','Pausado','Validado','Testando'] as const;
export const adStagesSchema=z.object({id:z.string().uuid(),stages:z.array(z.enum(adStages)).max(4).refine(v=>!(v.includes('Ativo')&&v.includes('Pausado')),'Escolha Ativo ou Pausado')});
export function metaStatus(links:{status:string}[]):'Ativo'|'Pausado'|null{return links.some(l=>l.status==='ACTIVE')?'Ativo':links.some(l=>l.status)?'Pausado':null;}
export function adStatuses(stages:readonly string[],links:{status:string}[]):string[]{const meta=metaStatus(links);return adStages.filter(s=>s==='Ativo'||s==='Pausado'?(meta?s===meta:stages.includes(s)):stages.includes(s));}
/** Liga ou desliga um status; Ativo e Pausado nunca ficam juntos. */
export function toggleStage(stages:readonly string[],stage:typeof adStages[number]):typeof adStages[number][]{const on=stages.includes(stage);const other=stage==='Ativo'?'Pausado':stage==='Pausado'?'Ativo':'';return adStages.filter(s=>s===stage?!on:s!==other&&stages.includes(s));}
export const offerAdSchema=z.object({id:z.string().uuid().optional(),offer_id:z.string().uuid(),name:z.string().trim().min(1,'Informe o nome do anúncio').max(160),video_url:url,notes:z.string().max(2000).default(''),cover_file_id:z.string().uuid().nullable().optional(),video_file_id:z.string().uuid().nullable().optional()});
export type FinancialRow={currency:string;ad_spend:number;revenue:number;orders:number;leads:number;product_cost:number;delivery_cost:number;payment_fees:number;other_cost:number;conversion_currency?:string|null;conversion_rate?:number|null;impressions?:number|null;video_3s?:number|null;video_p75?:number|null;covered?:boolean};
/** covered:false = venda ou lead de um anúncio cujo gasto não temos. Entra em vendas, faturamento, leads e conversão, mas não nas contas de custo (CPA, CPL, ROAS, lucro e ROI), que ficariam melhores do que a realidade. */
export function markCovered<T extends {source?:string|null;external_id?:string|null}>(rows:T[],adsWithSpend:ReadonlySet<string>):(T&{covered:boolean})[]{return rows.map(r=>({...r,covered:r.source!=='leona'||adsWithSpend.has(r.external_id??'')}));}
const sum=(rows:FinancialRow[],currency:string)=>rows.reduce((a,r)=>{const rate=r.currency===currency?1:Number(r.conversion_rate);a.spend+=Number(r.ad_spend)*rate;a.revenue+=Number(r.revenue)*rate;a.costs+=(Number(r.product_cost)+Number(r.delivery_cost)+Number(r.payment_fees)+Number(r.other_cost))*rate;a.orders+=r.orders;a.leads+=r.leads;if(r.impressions){a.impressions+=r.impressions;a.adSpend+=Number(r.ad_spend)*rate;if(r.video_3s!=null){a.videoImpressions+=r.impressions;a.v3+=r.video_3s;a.p75+=r.video_p75??0;}}return a;},{spend:0,revenue:0,costs:0,orders:0,leads:0,impressions:0,adSpend:0,videoImpressions:0,v3:0,p75:0});
export function financialMetrics(rows:FinancialRow[],currency:string){
 const matching=rows.filter(r=>r.currency===currency||(r.conversion_currency===currency&&Number(r.conversion_rate)>0));
 const {spend,revenue,costs,orders,leads,impressions,adSpend,videoImpressions,v3,p75}=sum(matching,currency);
 const known=sum(matching.filter(r=>r.covered!==false),currency);
 const investment=spend+costs;const profit=known.revenue-known.spend-known.costs;const knownInvestment=known.spend+known.costs;
 return {spend,revenue,costs,orders,leads,impressions,investment,profit,
  roas:known.spend?known.revenue/known.spend:0,roi:knownInvestment?profit/knownInvestment*100:0,roi_x:knownInvestment?known.revenue/knownInvestment:0,cpa:known.orders?known.spend/known.orders:0,cpl:known.leads?known.spend/known.leads:0,
  conversion:leads?orders/leads*100:0,cpm:impressions?adSpend/impressions*1000:0,hook:videoImpressions?v3/videoImpressions*100:0,body:v3?p75/v3*100:0,
  knownOrders:known.orders,knownLeads:known.leads,knownInvestment,videoImpressions,videoPlays:v3,count:matching.length};
}
