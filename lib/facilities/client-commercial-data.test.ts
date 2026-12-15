import {describe,it,expect,vi} from 'vitest';
import {commercialReport,loadClientCommercialData,type ClientCommercialData} from './client-commercial-data';
import type {FacilityWorkspace} from './workspace-types';
const workspace={client:{id:'client'},facilities:[{id:'north'}]} as FacilityWorkspace;
const invoice={id:'invoice',invoice_number:'INV-1',service_start:'2026-12-01',service_end:'2026-12-31',issued_at:'2026-12-11',due_at:'2027-01-01',currency:'USD',status:'issued'};
const line={id:'line',facility_id:'north',description:'Regular time',service_date:'2026-12-10',quantity:8,unit_rate:50,amount:400};
function database(rows: Record<string,unknown[]>){
 const queries:{table:string;filters:unknown[][]}[]=[];
 const sb={from:vi.fn((table:string)=>{
  const filters:unknown[][]=[];queries.push({table,filters});
  const chain={select:vi.fn(()=>chain),eq:(...a:unknown[])=>{filters.push(['eq',...a]);return chain;},in:(...a:unknown[])=>{filters.push(['in',...a]);return chain;},is:(...a:unknown[])=>{filters.push(['is',...a]);return chain;},neq:(...a:unknown[])=>{filters.push(['neq',...a]);return chain;},order:()=>chain,range:async(start:number,end:number)=>({data:(rows[table]??[]).slice(start,end+1),error:null})};return chain;
 })};return {sb:sb as never,queries};
}
describe('facility commercial records',()=>{
 it('scopes every query to tenant and granted facilities and excludes draft requests',async()=>{
  const db=database({job_requisitions:[],client_billing_invoice_lines:[{...line,invoice}],facility_monthly_budgets:[]});
  const result=await loadClientCommercialData(db.sb,'tenant',workspace,'reports');
  expect(result.invoices).toEqual([{...invoice,lines:[line]}]);
  expect(db.queries).toHaveLength(3);
  for(const q of db.queries){expect(q.filters).toContainEqual(['eq','tenant_id','tenant']);expect(q.filters).toContainEqual(['in','facility_id',['north']]);}
  expect(db.queries[0].filters).toContainEqual(['neq','status','draft']);
  expect(db.queries[1].filters).toContainEqual(['eq','client_id','client']);
  expect(db.queries[1].filters).toContainEqual(['in','invoice.status',['issued','paid','disputed','void']]);
 });
 it('paginates instead of silently truncating financial totals',async()=>{
  const db=database({client_billing_invoice_lines:Array.from({length:1001},(_,i)=>({...line,id:String(i),invoice}))});
  const result=await loadClientCommercialData(db.sb,'tenant',workspace,'invoices');expect(result.invoices[0].lines).toHaveLength(1001);
 });
 it('does not query when all facility access is revoked',async()=>{
  const db=database({});expect(await loadClientCommercialData(db.sb,'tenant',{...workspace,facilities:[]},'reports')).toEqual({staffRequests:[],invoices:[],budgets:[]});expect(db.queries).toHaveLength(0);
 });
 it('computes scoped monthly spend, excludes voids and distinguishes absent and zero budgets',()=>{
  const data:ClientCommercialData={staffRequests:[],invoices:[{...invoice,lines:[line,{...line,id:'hidden',facility_id:'hidden',amount:9999}]},{...invoice,id:'void',status:'void',lines:[{...line,amount:1000}]}],budgets:[{id:'budget',facility_id:'north',month:'2026-12-01',currency:'USD',amount:1000}]};
  expect(commercialReport(data,['north'],'spend','2026-12').rows[0].cells).toEqual(['north','2026-12','USD','$400.00','$1,000.00','$600.00','40.0%']);
  expect(commercialReport({...data,budgets:[]},['north'],'spend','2026-12').rows[0].cells[4]).toBe('Not set');
  expect(commercialReport({...data,budgets:[{...data.budgets[0],amount:0}]},['north'],'spend','2026-12').rows[0].cells[4]).toBe('$0.00');
  expect(commercialReport(data,['north'],'spend','2027-01').rows).toEqual([]);
  expect(commercialReport(data,['north'],'trend','').rows[0].cells).toEqual(['2026-12','USD','$400.00','$400.00']);
 });
 it('keeps currencies separate and counts only requests in the selected facility',()=>{
  const data:ClientCommercialData={staffRequests:[{facility_id:'north',status:'open',positions_count:2},{facility_id:'hidden',status:'open',positions_count:8}] as never,invoices:[{...invoice,lines:[line]},{...invoice,id:'euro',currency:'EUR',lines:[line]}],budgets:[]};
  expect(commercialReport(data,['north'],'trend','').rows).toHaveLength(2);
  expect(commercialReport(data,['north'],'requests','').rows[0].cells).toEqual(['open',1,2]);
 });
});
