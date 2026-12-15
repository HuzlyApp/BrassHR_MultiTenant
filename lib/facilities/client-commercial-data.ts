import type { SupabaseClient } from "@supabase/supabase-js";
import type { FacilityWorkspace } from "./workspace-types";

export type ClientStaffRequest = {
 id: string; facility_id: string; title: string; public_description: string | null; job_number: string | null;
 positions_count: number; filled_positions: number; target_start_date: string | null;
 bill_rate: number | null; currency: string; rate_unit: string | null; status: string;
 approval_required: boolean; approved_at: string | null; created_at: string;
};
export type ClientInvoiceLine = { id: string; facility_id: string; description: string; service_date: string; quantity: number; unit_rate: number; amount: number };
export type ClientInvoice = { id: string; invoice_number: string; service_start: string; service_end: string; issued_at: string; due_at: string; currency: string; status: string; lines: ClientInvoiceLine[] };
export type FacilityBudget = { id: string; facility_id: string; month: string; currency: string; amount: number };
export type ClientCommercialData = { staffRequests: ClientStaffRequest[]; invoices: ClientInvoice[]; budgets: FacilityBudget[] };

// Read every page: financial totals must never silently stop at a row limit.
async function readAll<T>(query: (start: number, end: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
 const rows: T[]=[];
 for(let start=0;;start+=1000){
  const result=await query(start,start+999); if(result.error)throw new Error(result.error.message);
  rows.push(...(result.data??[]) as T[]); if((result.data?.length??0)<1000)return rows;
 }
}
export async function loadClientCommercialData(sb: SupabaseClient, tenantId: string, workspace: FacilityWorkspace, view: string): Promise<ClientCommercialData> {
 const result: ClientCommercialData={staffRequests:[],invoices:[],budgets:[]};
 const ids=workspace.facilities.map(f=>f.id), clientId=workspace.client?.id;
 if(!ids.length || !clientId)return result;
 if(view==='staff-requests'||view==='reports'){
  result.staffRequests=await readAll<ClientStaffRequest>((start,end)=>sb.from('job_requisitions')
   .select('id,facility_id,title,public_description,job_number,positions_count,filled_positions,target_start_date,bill_rate,currency,rate_unit,status,approval_required,approved_at,created_at')
   .eq('tenant_id',tenantId).in('facility_id',ids).is('archived_at',null).neq('status','draft').neq('status','archived').order('id').range(start,end));
 }
 if(view==='invoices'||view==='reports'){
  type Joined = ClientInvoiceLine & { invoice: Omit<ClientInvoice,'lines'> };
  const lines=await readAll<Joined>((start,end)=>sb.from('client_billing_invoice_lines')
   .select('id,facility_id,description,service_date,quantity,unit_rate,amount,invoice:client_billing_invoices!inner(id,invoice_number,service_start,service_end,issued_at,due_at,currency,status)')
   .eq('tenant_id',tenantId).eq('client_id',clientId).in('facility_id',ids)
   .eq('invoice.tenant_id',tenantId).eq('invoice.client_id',clientId).in('invoice.status',['issued','paid','disputed','void']).order('id').range(start,end));
  const invoices=new Map<string,ClientInvoice>();
  for(const {invoice,...line} of lines){
   if(!invoices.has(invoice.id))invoices.set(invoice.id,{...invoice,lines:[]});
   invoices.get(invoice.id)!.lines.push(line);
  }
  result.invoices=[...invoices.values()].sort((a,b)=>b.issued_at.localeCompare(a.issued_at));
 }
 if(view==='reports')result.budgets=await readAll<FacilityBudget>((start,end)=>sb.from('facility_monthly_budgets')
  .select('id,facility_id,month,currency,amount').eq('tenant_id',tenantId).eq('client_id',clientId).in('facility_id',ids).order('id').range(start,end));
 return result;
}
export const money=(amount: number,currency='USD')=>new Intl.NumberFormat('en-US',{style:'currency',currency}).format(amount);
export const lineTotal=(lines: ClientInvoiceLine[])=>lines.reduce((sum,line)=>sum+Math.round(Number(line.amount)*100),0)/100;
export const requestStatus=(r: ClientStaffRequest)=>['closed','archived'].includes(r.status)?'other':r.approval_required&&!r.approved_at&&r.status!=='filled'?'pending':r.approved_at||['open','published','paused','filled','approved'].includes(r.status)?'approved':'other';

export function commercialReport(data: ClientCommercialData, facilityIds: string[], report: string, month: string) {
 const invoices=data.invoices.filter(i=>i.status!=='void');
 const lines=invoices.flatMap(i=>i.lines.filter(l=>facilityIds.includes(l.facility_id)).map(l=>({...l,currency:i.currency})));
 if(report==='requests'){
  const requests=data.staffRequests.filter(r=>facilityIds.includes(r.facility_id));
  return {headers:['Status','Requests','Positions'],rows:[...new Set(requests.map(r=>r.status))].sort().map(status=>({id:status,cells:[status,requests.filter(r=>r.status===status).length,requests.filter(r=>r.status===status).reduce((n,r)=>n+r.positions_count,0)]}))};
 }
 if(report==='trend'){
  const keys=[...new Set(lines.map(l=>`${l.service_date.slice(0,7)}:${l.currency}`))].sort();const cumulative: Record<string,number>={};
  return {headers:['Month','Currency','Spend','Cumulative spend'],rows:keys.map(key=>{const [period,currency]=key.split(':');const amount=lineTotal(lines.filter(l=>l.service_date.startsWith(period)&&l.currency===currency));cumulative[currency]=(cumulative[currency]??0)+Math.round(amount*100);return {id:key,cells:[period,currency,money(amount,currency),money(cumulative[currency]/100,currency)]};})};
 }
 const budgets=data.budgets.filter(b=>facilityIds.includes(b.facility_id)&&b.month.startsWith(month));
 const scoped=lines.filter(l=>l.service_date.startsWith(month));
 const keys=[...new Set([...budgets.map(b=>`${b.facility_id}:${b.currency}`),...scoped.map(l=>`${l.facility_id}:${l.currency}`)])].sort();
 return {headers:['Facility','Month','Currency','Spend','Budget','Remaining','Used'],rows:keys.map(key=>{
  const [facility,currency]=key.split(':');const budget=budgets.find(b=>b.facility_id===facility&&b.currency===currency);
  const spend=lineTotal(scoped.filter(l=>l.facility_id===facility&&l.currency===currency));
  return {id:key,cells:[facility,month,currency,money(spend,currency),budget?money(Number(budget.amount),currency):'Not set',budget?money((Math.round(Number(budget.amount)*100)-Math.round(spend*100))/100,currency):'—',budget&&Number(budget.amount)>0?`${(spend/Number(budget.amount)*100).toFixed(1)}%`:'—']};
 })};
}
