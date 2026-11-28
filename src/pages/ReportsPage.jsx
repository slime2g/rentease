import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { BarChart3, Download, Printer, TrendingUp, Wallet } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { supabase } from '../lib/supabase.js'
import { fetchAllRows } from '../lib/fetchAllRows.js'
import { EmptyState, formatGhs, Notice, PageHeading, SecondaryButton } from '../components/CrudUI.jsx'

const PAYMENT_SELECT='id,amount,payment_date,rent_periods(tenancy_id,tenancies(tenant_id,tenants(full_name),rooms(property_id,room_number,properties(id,name))))'
const PERIOD_SELECT='id,due_date,amount_due,status,payments(amount),tenancies(rooms(property_id,properties(id,name)))'
const expenseNames={electricity:'Electricity',water:'Water',plumbing:'Plumbing',painting:'Painting',security:'Security',repairs:'Repairs',other:'Other'}
const monthName=value=>format(parseISO(`${value}-01`),'MMM yy')
const moneyTick=value=>new Intl.NumberFormat('en-GH',{notation:'compact',maximumFractionDigits:1}).format(Number(value)||0)
const csvCell=value=>`"${String(value??'').replace(/"/g,'""')}"`

export default function ReportsPage(){
  const [payments,setPayments]=useState([]),[periods,setPeriods]=useState([]),[expenses,setExpenses]=useState([]),[maintenance,setMaintenance]=useState([]),[properties,setProperties]=useState([]),[rooms,setRooms]=useState([])
  const [loading,setLoading]=useState(true),[error,setError]=useState('')
  const [dateFrom,setDateFrom]=useState(''),[dateTo,setDateTo]=useState(''),[propertyFilter,setPropertyFilter]=useState('')
  const load=useCallback(async()=>{
    if(!supabase){setLoading(false);setError('Supabase is not configured.');return}
    setLoading(true);setError('')
    const [paymentRows,periodRows,expenseRows,maintenanceRows,propertyRows,roomRows]=await Promise.all([
      fetchAllRows(()=>supabase.from('payments').select(PAYMENT_SELECT).order('payment_date')),
      fetchAllRows(()=>supabase.from('rent_periods').select(PERIOD_SELECT).order('due_date')),
      fetchAllRows(()=>supabase.from('expenses').select('id,property_id,category,amount,expense_date,description,properties(name)').order('expense_date')),
      fetchAllRows(()=>supabase.from('maintenance').select('id,property_id,issue_description,date_reported,repair_cost,status,properties(name)').order('date_reported')),
      fetchAllRows(()=>supabase.from('properties').select('id,name')),
      fetchAllRows(()=>supabase.from('rooms').select('id,property_id,status')),
    ])
    const failed=paymentRows.error||periodRows.error||expenseRows.error||maintenanceRows.error||propertyRows.error||roomRows.error
    if(failed){setError(failed.message);setLoading(false);return}
    setPayments(paymentRows.data||[]);setPeriods(periodRows.data||[]);setExpenses(expenseRows.data||[]);setMaintenance(maintenanceRows.data||[]);setProperties(propertyRows.data||[]);setRooms(roomRows.data||[]);setLoading(false)
  },[])
  useEffect(()=>{load()},[load])

  const withinDate=(date)=>{if(dateFrom&&date<dateFrom)return false;if(dateTo&&date>dateTo)return false;return true}
  const propertyMatches=(id)=>!propertyFilter||id===propertyFilter
  const report=useMemo(()=>{
    const visiblePayments=payments.filter(p=>withinDate(p.payment_date)&&propertyMatches(p.rent_periods?.tenancies?.rooms?.property_id))
    const visibleExpenses=expenses.filter(e=>withinDate(e.expense_date)&&propertyMatches(e.property_id))
    const visibleMaintenance=maintenance.filter(m=>withinDate(m.date_reported)&&propertyMatches(m.property_id))
    const visiblePeriods=periods.filter(p=>withinDate(p.due_date)&&propertyMatches(p.tenancies?.rooms?.property_id)&&p.status!=='waived')
    const collected=visiblePayments.reduce((sum,p)=>sum+Number(p.amount||0),0)
    const outstanding=visiblePeriods.reduce((sum,p)=>{const paid=(p.payments||[]).reduce((n,x)=>n+Number(x.amount||0),0);return sum+Math.max(0,Number(p.amount_due||0)-paid)},0)
    const expenseTotal=visibleExpenses.reduce((sum,e)=>sum+Number(e.amount||0),0)
    const maintenanceTotal=visibleMaintenance.reduce((sum,m)=>sum+Number(m.repair_cost||0),0)
    const byProperty=new Map(),byTenant=new Map(),byYear=new Map(),byMonth=new Map(),byCategory=new Map()
    for(const p of visiblePayments){
      const amount=Number(p.amount||0),lease=p.rent_periods?.tenancies||{},room=lease.rooms||{},property=room.properties||{},tenant=lease.tenants?.full_name||'Tenant'
      const propertyName=property.name||'Property'
      byProperty.set(propertyName,(byProperty.get(propertyName)||0)+amount)
      byTenant.set(tenant,(byTenant.get(tenant)||0)+amount)
      const year=p.payment_date?.slice(0,4)||'Unknown'
      byYear.set(year,(byYear.get(year)||0)+amount)
      const month=p.payment_date?.slice(0,7)
      if(month)byMonth.set(month,(byMonth.get(month)||0)+amount)
    }
    for(const e of visibleExpenses)byCategory.set(expenseNames[e.category]||e.category,(byCategory.get(expenseNames[e.category]||e.category)||0)+Number(e.amount||0))
    const now=new Date(),start=dateFrom||format(new Date(now.getFullYear(),now.getMonth()-11,1),'yyyy-MM'),end=dateTo||format(now,'yyyy-MM-dd')
    const monthStart=start.length===7?start:`${start.slice(0,7)}`,monthEnd=end.slice(0,7)
    const monthSeries=[];let cursor=parseISO(`${monthStart}-01`),last=parseISO(`${monthEnd}-01`)
    while(cursor<=last&&monthSeries.length<120){const key=format(cursor,'yyyy-MM');monthSeries.push({key,label:monthName(key),amount:byMonth.get(key)||0});cursor=new Date(cursor.getFullYear(),cursor.getMonth()+1,1)}
    const annualSeries=[...byYear.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([year,amount])=>({year,amount}))
    const propertySeries=[...byProperty.entries()].sort((a,b)=>b[1]-a[1]).map(([name,amount])=>({name,amount}))
    const tenantSeries=[...byTenant.entries()].sort((a,b)=>b[1]-a[1]).map(([name,amount])=>({name,amount}))
    const categorySeries=[...byCategory.entries()].sort((a,b)=>b[1]-a[1]).map(([name,amount])=>({name,amount}))
    const chosenRooms=rooms.filter(r=>propertyMatches(r.property_id)),occupied=chosenRooms.filter(r=>r.status==='occupied').length,vacant=chosenRooms.filter(r=>r.status==='vacant').length,underMaintenance=chosenRooms.filter(r=>r.status==='under_maintenance').length
    return {visiblePayments,visibleExpenses,visibleMaintenance,collected,outstanding,expenseTotal,maintenanceTotal,net:collected-expenseTotal-maintenanceTotal,monthSeries,annualSeries,propertySeries,tenantSeries,categorySeries,occupied,vacant,underMaintenance,totalRooms:chosenRooms.length,occupancy:chosenRooms.length?Math.round(occupied/chosenRooms.length*100):0}
  },[payments,periods,expenses,maintenance,rooms,dateFrom,dateTo,propertyFilter])

  function exportCsv(){
    const rows=[['RentEase financial report','Value','Date / period','Property or category']]
    rows.push(['Rent collected',report.collected,'',propertyFilter?properties.find(p=>p.id===propertyFilter)?.name:'All properties'],['Outstanding rent',report.outstanding,'',propertyFilter?properties.find(p=>p.id===propertyFilter)?.name:'All properties'],['Recorded expenses',report.expenseTotal,'',propertyFilter?properties.find(p=>p.id===propertyFilter)?.name:'All properties'],['Maintenance expenditure',report.maintenanceTotal,'',propertyFilter?properties.find(p=>p.id===propertyFilter)?.name:'All properties'],['Net after recorded expenses',report.net,'',''])
    rows.push([],['Income by property','Amount (GHS)'],...report.propertySeries.map(x=>[x.name,x.amount]),[],['Income by tenant','Amount (GHS)'],...report.tenantSeries.map(x=>[x.name,x.amount]),[],['Income by year','Amount (GHS)'],...report.annualSeries.map(x=>[x.year,x.amount]),[],['Income by month','Amount (GHS)'],...report.monthSeries.map(x=>[x.label,x.amount]),[],['Expenses by category','Amount (GHS)'],...report.categorySeries.map(x=>[x.name,x.amount]))
    rows.push([],['Occupancy','Rooms'],['Occupied',report.occupied],['Vacant',report.vacant],['Under maintenance',report.underMaintenance],['Occupancy rate',`${report.occupancy}%`])
    const csv='\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download=`rentease-financial-report-${format(new Date(),'yyyy-MM-dd')}.csv`;link.click();URL.revokeObjectURL(url)
  }

  return <div className="space-y-6">
    <style>{`@media print{.no-print{display:none!important}body{background:#fff!important}.report-card{break-inside:avoid;box-shadow:none!important}}`}</style>
    <div className="no-print"><PageHeading eyebrow="Property finances" title="Financial reports" description="Review income, rent balances, property costs and occupancy using your Supabase records." action={<div className="flex flex-wrap gap-2"><SecondaryButton onClick={exportCsv}><Download size={16}/>Excel-compatible CSV</SecondaryButton><SecondaryButton onClick={()=>window.print()}><Printer size={16}/>Print / save PDF</SecondaryButton></div>}/></div>
    {error&&<Notice>{error}</Notice>}
    <div className="no-print grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900"><label className="text-xs font-medium text-slate-500">From date<input type="date" className="form-input mt-1.5" value={dateFrom} onChange={e=>setDateFrom(e.target.value)}/></label><label className="text-xs font-medium text-slate-500">To date<input type="date" className="form-input mt-1.5" value={dateTo} onChange={e=>setDateTo(e.target.value)}/></label><label className="text-xs font-medium text-slate-500">Property<select className="form-input mt-1.5" value={propertyFilter} onChange={e=>setPropertyFilter(e.target.value)}><option value="">All properties</option>{properties.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div>
    {loading?<div className="py-16 text-center text-sm text-slate-500">Loading financial data…</div>:<>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"><Metric label="Rent collected" value={formatGhs(report.collected)} icon={TrendingUp}/><Metric label="Outstanding rent" value={formatGhs(report.outstanding)} icon={Wallet}/><Metric label="Property expenses" value={formatGhs(report.expenseTotal)} icon={BarChart3}/><Metric label="Maintenance" value={formatGhs(report.maintenanceTotal)} icon={BarChart3}/><Metric label="Net after recorded costs" value={formatGhs(report.net)} icon={TrendingUp}/></div>
      <div className="grid gap-5 xl:grid-cols-2"><Chart title="Monthly rental income" subtitle="Collected payments by month" data={report.monthSeries} dataKey="label" empty="No payment data for the selected range"/><Chart title="Annual rental income" subtitle="Collected payments by year" data={report.annualSeries} dataKey="year" empty="No recorded payments yet"/><Chart title="Income by property" subtitle="Collected rent grouped by property" data={report.propertySeries} dataKey="name" empty="No property income in this selection"/><Chart title="Expenses by category" subtitle="Recorded expenses in the selected period" data={report.categorySeries} dataKey="name" empty="No recorded expenses in this selection"/></div>
      <div className="grid gap-5 xl:grid-cols-2"><Breakdown title="Income per tenant" rows={report.tenantSeries.map(x=>[x.name,formatGhs(x.amount)])}/><section className="report-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="mb-4"><h2 className="font-semibold text-slate-900 dark:text-white">Room occupancy</h2><p className="mt-1 text-xs text-slate-500">Current room status{propertyFilter?' for selected property':' across all properties'}.</p></div><div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><Occupancy label="Occupancy rate" value={`${report.occupancy}%`}/><Occupancy label="Occupied" value={report.occupied}/><Occupancy label="Vacant" value={report.vacant}/><Occupancy label="Under maintenance" value={report.underMaintenance}/></div></section></div>
      {!report.visiblePayments.length&&!report.visibleExpenses.length&&!report.visibleMaintenance.length&&<EmptyState title="No financial activity in this range" description="Widen the date range or record a payment or expense to populate these reports."/>}
      <p className="text-right text-xs text-slate-400">Report generated {format(new Date(),'d MMM yyyy, HH:mm')} · All amounts in GHS</p>
    </>}
  </div>
}

function Metric({label,value,icon:Icon}){return <div className="report-card rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="flex items-center justify-between gap-2"><p className="text-xs text-slate-500">{label}</p><Icon size={17} className="text-blue-700 dark:text-blue-300"/></div><p className="mt-2 text-xl font-semibold text-slate-900 dark:text-white">{value}</p></div>}
function Chart({title,subtitle,data,dataKey,empty}){return <section className="report-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="mb-4"><h2 className="font-semibold text-slate-900 dark:text-white">{title}</h2><p className="mt-1 text-xs text-slate-500">{subtitle}</p></div>{data.length?<div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{top:8,right:12,left:4,bottom:4}}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0"/><XAxis dataKey={dataKey} tick={{fontSize:11,fill:'#64748b'}} axisLine={false} tickLine={false}/><YAxis tickFormatter={moneyTick} tick={{fontSize:11,fill:'#64748b'}} axisLine={false} tickLine={false} width={48}/><Tooltip formatter={value=>formatGhs(value)} contentStyle={{borderRadius:12,borderColor:'#e2e8f0'}}/><Bar dataKey="amount" fill="#1d4ed8" radius={[5,5,0,0]} maxBarSize={42}/></BarChart></ResponsiveContainer></div>:<div className="grid h-64 place-items-center text-sm text-slate-400">{empty}</div>}</section>}
function Breakdown({title,rows}){return <section className="report-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"><h2 className="mb-4 font-semibold text-slate-900 dark:text-white">{title}</h2>{rows.length?<div className="max-h-72 divide-y divide-slate-100 overflow-auto dark:divide-slate-800">{rows.map(([label,value])=><div key={label} className="flex items-center justify-between gap-4 py-3 text-sm"><span className="truncate text-slate-600 dark:text-slate-300">{label}</span><strong className="shrink-0 text-slate-800 dark:text-slate-100">{value}</strong></div>)}</div>:<p className="py-10 text-center text-sm text-slate-400">No recorded income in this selection</p>}</section>}
function Occupancy({label,value}){return <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">{value}</p></div>}
