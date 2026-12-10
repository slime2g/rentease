import { useEffect, useMemo, useState } from 'react'
import { addMonths, format, parseISO, startOfMonth } from 'date-fns'
import { ArrowDownRight, ArrowRight, ArrowUpRight, Building2, CalendarClock, CircleDollarSign, DoorOpen, Send, Sparkles, Users, WalletCards } from 'lucide-react'
import { CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { supabase } from '../lib/supabase.js'
import { fetchAllRows } from '../lib/fetchAllRows.js'
import { useAuth } from '../auth/AuthContext.jsx'

const money = value => new Intl.NumberFormat('en-GH',{style:'currency',currency:'GHS',maximumFractionDigits:0}).format(Number(value)||0)
const accraToday = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Accra',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const PAYMENTS = 'id,amount,payment_date,method,receipt_number,rent_periods(tenancies(tenants(full_name),rooms(room_number,properties(name))))'
const PERIODS = 'id,due_date,period_end,amount_due,status,payments(amount),tenancies(status,tenant_id,tenants(full_name),rooms(room_number,properties(name)))'
const palette = ['#1d4ed8','#93c5fd']

function Metric({title,value,caption,icon:Icon,tint='blue'}) {
  const shades={blue:'bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-300',green:'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',amber:'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300',violet:'bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300'}
  return <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="flex items-start justify-between"><div><p className="text-sm text-slate-500 dark:text-slate-400">{title}</p><p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{value}</p></div><span className={`grid size-10 place-items-center rounded-xl ${shades[tint]}`}><Icon size={19}/></span></div><p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{caption}</p></article>
}

function Panel({title,subtitle,children,action}) { return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="mb-5 flex items-start justify-between gap-4"><div><h2 className="font-semibold text-slate-900 dark:text-white">{title}</h2>{subtitle&&<p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}</div>{action}</div>{children}</section> }

export default function DashboardPage() {
  const { profile } = useAuth()
  const [data,setData]=useState(null), [loading,setLoading]=useState(true), [error,setError]=useState('')
  const [aiPrompt,setAiPrompt]=useState(''), [aiText,setAiText]=useState(''), [aiSubject,setAiSubject]=useState('Message from your landlord'), [aiMode,setAiMode]=useState(''), [selectedTenantId,setSelectedTenantId]=useState(''), [sendSuccess,setSendSuccess]=useState(''), [aiBusy,setAiBusy]=useState(false), [aiError,setAiError]=useState('')
  useEffect(()=>{
    if(!supabase){setError('Connect Supabase to load your real property and rent data.');setLoading(false);return}
    let alive=true
    async function load(){
      setLoading(true);setError('')
      const today=accraToday()
      const [propertyResult,roomResult,tenancyResult,periodResult,recentResult,paymentHistoryResult]=await Promise.all([
        supabase.from('properties').select('id,name,location,archived_at').is('archived_at',null),
        supabase.from('rooms').select('id,property_id,status'),
        supabase.from('tenancies').select('id,tenant_id,room_id,start_date,end_date,status,annual_rent,tenants(full_name,phone,email),rooms(room_number,properties(name))').eq('status','active'),
        fetchAllRows(()=>supabase.from('rent_periods').select(PERIODS)),
        supabase.from('payments').select(PAYMENTS).order('payment_date',{ascending:false}).limit(6),
        fetchAllRows(()=>supabase.from('payments').select('amount,payment_date').order('payment_date',{ascending:false})),
      ])
      const failed=propertyResult.error||roomResult.error||tenancyResult.error||periodResult.error||recentResult.error||paymentHistoryResult.error
      if(failed){if(alive){setError(failed.message);setLoading(false)}return}
      if(alive){setData({properties:propertyResult.data||[],rooms:roomResult.data||[],tenancies:tenancyResult.data||[],periods:periodResult.data||[],payments:paymentHistoryResult.data||[],recentPayments:recentResult.data||[]});setLoading(false)}
    }
    load().catch(e=>{if(alive){setError(e.message||'Could not load dashboard data.');setLoading(false)}})
    return()=>{alive=false}
  },[])

  const computed=useMemo(()=>{
    if(!data)return null
    const today=accraToday(), monthKey=today.slice(0,7), yearKey=today.slice(0,4)
    const rentStatus=data.periods.map(p=>{const paid=(p.payments||[]).reduce((n,payment)=>n+Number(payment.amount||0),0);return {...p,paid,balance:p.status==='waived'?0:Math.max(0,Number(p.amount_due||0)-paid)}})
    const outstanding=rentStatus.filter(p=>p.status!=='waived').reduce((n,p)=>n+p.balance,0)
    const overdue=rentStatus.filter(p=>p.balance>0&&p.due_date<today).sort((a,b)=>a.due_date.localeCompare(b.due_date))
    const collectedYear=data.payments.filter(p=>p.payment_date?.startsWith(yearKey)).reduce((n,p)=>n+Number(p.amount||0),0)
    const dueSoon=rentStatus.filter(p=>p.status!=='waived'&&p.balance>0&&p.due_date>=today&&p.due_date<=format(addMonths(parseISO(today),1),'yyyy-MM-dd')).sort((a,b)=>a.due_date.localeCompare(b.due_date))
    const monthSeries=Array.from({length:6},(_,i)=>{const month=startOfMonth(addMonths(parseISO(`${monthKey}-01`),i-5));const key=format(month,'yyyy-MM');return {label:format(month,'MMM'),amount:data.payments.filter(p=>p.payment_date?.startsWith(key)).reduce((n,p)=>n+Number(p.amount||0),0)}})
    const annualSeries=Array.from({length:5},(_,i)=>{const year=String(Number(yearKey)-4+i);return {label:year,amount:data.payments.filter(p=>p.payment_date?.startsWith(year)).reduce((n,p)=>n+Number(p.amount||0),0)}})
    const occupied=data.rooms.filter(r=>r.status==='occupied').length
    const vacant=data.rooms.filter(r=>r.status==='vacant').length
    const activeTenantIds=new Set(data.tenancies.map(t=>t.tenant_id))
    const upcomingTenancies=data.tenancies.filter(t=>t.end_date>=today).sort((a,b)=>a.end_date.localeCompare(b.end_date)).slice(0,5)
    const recentPayments=data.recentPayments
    const monthlyIncome=monthSeries.at(-1)?.amount||0
    return {rentStatus,outstanding,overdue,collectedYear,dueSoon,monthSeries,annualSeries,occupied,vacant,activeTenants:activeTenantIds.size,upcomingTenancies,recentPayments,monthlyIncome}
  },[data])

  if(loading)return <div className="grid min-h-[50vh] place-items-center text-sm text-slate-500">Loading your rental overview…</div>
  if(error)return <div className="mx-auto mt-12 max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"><h1 className="text-lg font-semibold">Dashboard data is unavailable</h1><p className="mt-2 text-sm leading-6">{error}</p><p className="mt-3 text-xs opacity-80">Check the Supabase connection, apply the initial migration, and sign in with an administrator profile.</p></div>

  const totalRooms=data.rooms.length, occupancy=totalRooms?Math.round(computed.occupied/totalRooms*100):0
  const dueEvents=[...computed.dueSoon.slice(0,3).map(p=>({id:p.id,name:p.tenancies?.tenants?.full_name||'Tenant',room:p.tenancies?.rooms?.room_number,due:p.due_date,balance:p.balance,kind:'Rent due'})),...computed.upcomingTenancies.slice(0,3).map(t=>({id:t.id,name:t.tenants?.full_name||'Tenant',room:t.rooms?.room_number,due:t.end_date,balance:Number(t.annual_rent||0),kind:'Rent expiry'}))].sort((a,b)=>a.due.localeCompare(b.due)).slice(0,5)
  const messageTenants=[...new Map(data.tenancies.filter(t=>t.tenant_id&&t.tenants?.email).map(t=>[t.tenant_id,{id:t.tenant_id,...t.tenants}])).values()]
  async function askAi(mode){
    setAiBusy(true);setAiError('');setAiText('');setSendSuccess('');setAiMode(mode)
    const metrics={properties:data.properties.length,rooms:totalRooms,occupiedRooms:computed.occupied,vacantRooms:computed.vacant,activeTenants:computed.activeTenants,occupancyPercent:occupancy,outstandingRentGhs:Math.round(computed.outstanding),overduePeriods:computed.overdue.length,overdueRentGhs:Math.round(computed.overdue.reduce((n,p)=>n+p.balance,0)),rentDueNext30Days:computed.dueSoon.length,rentDueNext30DaysGhs:Math.round(computed.dueSoon.reduce((n,p)=>n+p.balance,0)),rentCollectedThisMonthGhs:Math.round(computed.monthlyIncome),rentCollectedThisYearGhs:Math.round(computed.collectedYear)}
    try {
      const {data:result,error:invokeError}=await supabase.functions.invoke('rentease-ai',{body:mode==='insights'?{mode,metrics}:{mode,prompt:aiPrompt.trim()}})
      if(invokeError){
        const detail=await invokeError.context?.json?.().catch(()=>null)
        setAiError(detail?.error||invokeError.message||'Could not reach the AI service. Check that the RentEase AI function is deployed.')
        return
      }
      if(result?.error){setAiError(result.error);return}
      setAiText(result?.text||'The AI service returned an empty response.')
    } catch(e) { setAiError(e.message||'Could not reach the AI service.') }
    finally { setAiBusy(false) }
  }
  async function sendAiDraft(){
    const tenant=messageTenants.find(item=>item.id===selectedTenantId)
    if(!tenant?.email){setAiError('Choose an active tenant with an email address.');return}
    if(!aiSubject.trim()||!aiText.trim()){setAiError('Enter an email subject and message.');return}
    if(!window.confirm(`Send this email to ${tenant.full_name} at ${tenant.email}?\n\nSubject: ${aiSubject.trim()}`))return
    setAiBusy(true);setAiError('');setSendSuccess('')
    try{
      const {data:result,error:invokeError}=await supabase.functions.invoke('rentease-ai',{body:{mode:'send_message',tenant_id:tenant.id,subject:aiSubject.trim(),message:aiText.trim()}})
      if(invokeError){const detail=await invokeError.context?.clone?.().json?.().catch(()=>null);setAiError(detail?.error||invokeError.message||'Could not send the email.');return}
      if(result?.error){setAiError(result.error);return}
      setSendSuccess(`Email sent to ${result?.tenant_name||tenant.full_name} at ${result?.recipient||tenant.email}.`)
    }catch(e){setAiError(e.message||'Could not send the email.')}
    finally{setAiBusy(false)}
  }
  return <div className="space-y-7">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-sm font-medium text-blue-800 dark:text-blue-300">Overview</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-white">Good day, {profile?.full_name?.trim() || "Landlord"}</h1><p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Here’s what’s happening with your rentals.</p></div><p className="text-sm text-slate-500 dark:text-slate-400">{new Intl.DateTimeFormat('en-GH',{dateStyle:'full',timeZone:'Africa/Accra'}).format(new Date())}</p></div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Metric title="Properties" value={data.properties.length} caption="Active rental properties" icon={Building2}/>
      <Metric title="Total rooms" value={totalRooms} caption={`${computed.vacant} vacant · ${data.rooms.filter(r=>r.status==='under_maintenance').length} in maintenance`} icon={DoorOpen} tint="violet"/>
      <Metric title="Active tenants" value={computed.activeTenants} caption={`${computed.occupied} occupied rooms · ${occupancy}% occupancy`} icon={Users} tint="green"/>
      <Metric title="Rent collected this year" value={money(computed.collectedYear)} caption={`${money(computed.monthlyIncome)} recorded this month`} icon={CircleDollarSign} tint="green"/>
      <Metric title="Outstanding rent" value={money(computed.outstanding)} caption={`${computed.overdue.length} overdue rent periods`} icon={WalletCards} tint="amber"/>
      <Metric title="Vacant rooms" value={computed.vacant} caption="Available rooms across properties" icon={DoorOpen}/>
      <Metric title="Due in the next 30 days" value={computed.dueSoon.length} caption={computed.dueSoon.length?money(computed.dueSoon.reduce((n,p)=>n+p.balance,0))+' expected':'No rent due soon'} icon={CalendarClock} tint="amber"/>
      <Metric title="Overdue periods" value={computed.overdue.length} caption={computed.overdue.length?money(computed.overdue.reduce((n,p)=>n+p.balance,0))+' outstanding':'No overdue rent'} icon={ArrowDownRight} tint="amber"/>
    </div>
    <Panel title="RentEase AI assistant" subtitle="Get portfolio suggestions or draft a tenant message. Review all AI responses before acting.">
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3"><p className="text-sm font-medium text-slate-800 dark:text-slate-100">Portfolio insights</p><p className="text-xs leading-5 text-slate-500 dark:text-slate-400">Suggestions use rent and occupancy totals only. Tenant names, contact details, and individual payment records are not sent for this analysis.</p><button type="button" disabled={aiBusy} onClick={()=>askAi('insights')} className="inline-flex items-center gap-2 rounded-xl bg-blue-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60"><Sparkles size={16}/>{aiBusy?'Thinking…':'Generate insights'}</button></div>
        <div className="space-y-3"><label htmlFor="ai-message-prompt" className="text-sm font-medium text-slate-800 dark:text-slate-100">Draft and send a tenant email</label><textarea id="ai-message-prompt" value={aiPrompt} onChange={e=>setAiPrompt(e.target.value)} maxLength={1000} rows={3} placeholder="For example: politely remind a tenant that rent is due next week." className="form-input min-h-20 resize-y"/><p className="text-xs leading-5 text-amber-700 dark:text-amber-300">Use a generic situation only. Do not enter names, phone numbers, emails, payment account details, or other identifying tenant information. Google Gemini processes this prompt.</p><button type="button" disabled={aiBusy||!aiPrompt.trim()} onClick={()=>askAi('message')} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"><Sparkles size={16}/>{aiBusy?'Drafting…':'Generate email draft'}</button></div>
      </div>
      {aiError&&<p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{aiError}</p>}
      {sendSuccess&&<p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{sendSuccess}</p>}
      {aiText&&<div className="mt-5 rounded-xl border border-blue-100 bg-blue-50/60 p-4 dark:border-blue-900 dark:bg-blue-950/30"><p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-blue-800 dark:text-blue-300"><Sparkles size={14}/>{aiMode==='message'?'Review your email draft':'AI insights'}</p>{aiMode==='message'?<div className="space-y-3"><label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Send to active tenant with email<select className="form-input mt-1" value={selectedTenantId} onChange={e=>setSelectedTenantId(e.target.value)}><option value="">Choose tenant</option>{messageTenants.map(tenant=><option key={tenant.id} value={tenant.id}>{tenant.full_name} · {tenant.email}</option>)}</select></label><label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Email subject<input className="form-input mt-1" maxLength={120} value={aiSubject} onChange={e=>setAiSubject(e.target.value)}/></label><label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Message<textarea className="form-input mt-1 min-h-36" maxLength={5000} value={aiText} onChange={e=>setAiText(e.target.value)}/></label>{!messageTenants.length&&<p className="text-xs text-amber-700 dark:text-amber-300">There are no active tenants with an email address on file.</p>}<button type="button" disabled={aiBusy||!selectedTenantId||!messageTenants.length} onClick={sendAiDraft} className="inline-flex items-center gap-2 rounded-xl bg-blue-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"><Send size={15}/>{aiBusy?'Sending…':'Review and send email'}</button><p className="text-xs text-slate-500 dark:text-slate-400">The email is sent only after you click the button and confirm the recipient. It does not change automatic rent reminders.</p></div>:<p className="whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-slate-200">{aiText}</p>}</div>}
    </Panel>
    <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
      <Panel title="Rental income" subtitle="Recorded payments, grouped by payment date"><div className="grid gap-6 md:grid-cols-2"><div><p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Last six months</p><div className="h-56"><ResponsiveContainer width="100%" height="100%"><LineChart data={computed.monthSeries} margin={{top:8,right:8,left:0,bottom:0}}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0"/><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{fontSize:11,fill:'#94a3b8'}}/><YAxis width={52} axisLine={false} tickLine={false} tick={{fontSize:10,fill:'#94a3b8'}} tickFormatter={v=>v>=1000?`${Math.round(v/1000)}k`:v}/><Tooltip formatter={v=>money(v)} contentStyle={{borderRadius:12,borderColor:'#e2e8f0',fontSize:12}}/><Line type="monotone" dataKey="amount" stroke="#1d4ed8" strokeWidth={3} dot={{r:3,fill:'#1d4ed8'}} activeDot={{r:5}}/></LineChart></ResponsiveContainer></div></div><div><p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Annual totals</p><div className="h-56"><ResponsiveContainer width="100%" height="100%"><LineChart data={computed.annualSeries} margin={{top:8,right:8,left:0,bottom:0}}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0"/><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{fontSize:11,fill:'#94a3b8'}}/><YAxis width={52} axisLine={false} tickLine={false} tick={{fontSize:10,fill:'#94a3b8'}} tickFormatter={v=>v>=1000?`${Math.round(v/1000)}k`:v}/><Tooltip formatter={v=>money(v)} contentStyle={{borderRadius:12,borderColor:'#e2e8f0',fontSize:12}}/><Line type="monotone" dataKey="amount" stroke="#0f766e" strokeWidth={3} dot={{r:3,fill:'#0f766e'}} activeDot={{r:5}}/></LineChart></ResponsiveContainer></div></div></div></Panel>
      <Panel title="Room occupancy" subtitle={`${computed.occupied} occupied out of ${totalRooms} rooms`}><div className="flex h-[250px] items-center justify-center"><div className="relative h-52 w-52"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={[{name:'Occupied',value:computed.occupied},{name:'Vacant',value:computed.vacant+data.rooms.filter(r=>r.status==='under_maintenance').length}]} dataKey="value" nameKey="name" innerRadius={66} outerRadius={88} paddingAngle={3} stroke="none">{[0,1].map(i=><Cell key={i} fill={palette[i]}/>)}</Pie><Tooltip formatter={v=>`${v} rooms`}/></PieChart></ResponsiveContainer><div className="pointer-events-none absolute inset-0 grid place-content-center text-center"><span className="text-3xl font-semibold text-slate-900 dark:text-white">{occupancy}%</span><span className="mt-1 text-xs text-slate-500">occupied</span></div></div></div><div className="flex justify-center gap-5 text-xs text-slate-500"><span className="flex items-center gap-2"><i className="size-2.5 rounded-full bg-blue-700"/>Occupied {computed.occupied}</span><span className="flex items-center gap-2"><i className="size-2.5 rounded-full bg-blue-300"/>Vacant / maintenance {totalRooms-computed.occupied}</span></div></Panel>
    </div>
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel title="Upcoming rent activity" subtitle="Rent due dates and tenancy expiries"><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-slate-100 text-xs text-slate-400 dark:border-slate-800"><th className="pb-3 font-medium">Tenant / room</th><th className="pb-3 font-medium">Event</th><th className="pb-3 font-medium">Date</th><th className="pb-3 text-right font-medium">Amount</th></tr></thead><tbody>{dueEvents.map(e=><tr key={`${e.kind}-${e.id}`} className="border-b border-slate-50 last:border-0 dark:border-slate-800"><td className="py-3"><p className="font-medium text-slate-800 dark:text-slate-100">{e.name}</p><p className="text-xs text-slate-400">Room {e.room||'—'}</p></td><td className="py-3 text-slate-500">{e.kind}</td><td className="py-3 text-slate-500">{format(parseISO(e.due),'d MMM yyyy')}</td><td className="py-3 text-right font-medium text-slate-700 dark:text-slate-200">{money(e.balance)}</td></tr>)}</tbody></table>{!dueEvents.length&&<p className="py-8 text-center text-sm text-slate-400">No upcoming rent activity found.</p>}</div></Panel>
      <Panel title="Recent payments" subtitle="Latest manually recorded transactions" action={<button onClick={()=>window.location.assign('/payments')} className="flex items-center gap-1 text-xs font-medium text-blue-800 dark:text-blue-300">All payments<ArrowRight size={14}/></button>}><div className="space-y-1">{computed.recentPayments.map(p=>{const tenancy=p.rent_periods?.tenancies,tenant=tenancy?.tenants?.full_name||'Tenant',room=tenancy?.rooms?.room_number||'Room',property=tenancy?.rooms?.properties?.name||'';return <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl px-2 py-2.5"><div className="flex min-w-0 items-center gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"><ArrowUpRight size={17}/></span><div className="min-w-0"><p className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">{tenant}</p><p className="truncate text-xs text-slate-400">{property} · {room} · {p.payment_date?format(parseISO(p.payment_date),'d MMM yyyy'):'—'}</p></div></div><p className="shrink-0 text-sm font-semibold text-slate-800 dark:text-slate-100">{money(p.amount)}</p></div>})}{!computed.recentPayments.length&&<p className="py-8 text-center text-sm text-slate-400">No payments have been recorded yet.</p>}</div></Panel>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Quick to="/properties?new=1" icon={Building2} title="Add property"/><Quick to="/rooms?new=1" icon={DoorOpen} title="Add room"/><Quick to="/tenants?new=1" icon={Users} title="Register tenant"/><Quick to="/payments?new=1" icon={CircleDollarSign} title="Record payment"/></div>
  </div>
}

function Quick({to,icon:Icon,title}) { return <a href={to} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-sm font-medium text-slate-700 shadow-sm transition hover:border-blue-300 hover:text-blue-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-700"><span className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-lg bg-slate-100 text-blue-800 dark:bg-slate-800 dark:text-blue-300"><Icon size={18}/></span>{title}</span><ArrowRight size={16} className="text-slate-400"/></a> }
