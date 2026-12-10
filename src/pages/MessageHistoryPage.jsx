import { useCallback, useEffect, useMemo, useState } from 'react'
import { BellRing, ChevronDown, Mail, MessageSquareText, RefreshCw, Search } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { supabase } from '../lib/supabase.js'
import { fetchAllRows } from '../lib/fetchAllRows.js'
import { EmptyState, Notice, PageHeading, Pill, SecondaryButton } from '../components/CrudUI.jsx'

const dateTime=value=>value?format(parseISO(value),'d MMM yyyy, HH:mm'):'—'
const sourceNames={automatic:'Automatic reminder',manual_reminder:'Manual reminder',manual_message:'Manual email'}

export default function MessageHistoryPage(){
  const [logs,setLogs]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState('')
  const [status,setStatus]=useState('all'),[channel,setChannel]=useState('all'),[source,setSource]=useState('all'),[search,setSearch]=useState('')
  const load=useCallback(async()=>{
    if(!supabase){setError('Supabase is not configured.');setLoading(false);return}
    setLoading(true);setError('')
    const {data,error:loadError}=await fetchAllRows(()=>supabase.from('notification_logs')
      .select('id,source,subject,message,channel,recipient,status,provider_reference,error_message,sent_at,created_at,attempt_count,notifications(name,event),tenancies(tenants(full_name),rooms(room_number,properties(name)))')
      .order('created_at',{ascending:false}))
    if(loadError){setError(loadError.message);setLoading(false);return}
    setLogs(data||[]);setLoading(false)
  },[])
  useEffect(()=>{load()},[load])

  const filtered=useMemo(()=>logs.filter(log=>{
    if(status!=='all'&&log.status!==status)return false
    if(channel!=='all'&&log.channel!==channel)return false
    if(source!=='all'&&log.source!==source)return false
    const tenancy=log.tenancies||{},room=tenancy.rooms||{},property=room.properties||{}
    const haystack=[log.recipient,log.subject,log.message,log.notifications?.name,tenancy.tenants?.full_name,room.room_number,property.name].join(' ').toLowerCase()
    return !search.trim()||haystack.includes(search.trim().toLowerCase())
  }),[logs,status,channel,source,search])
  const sentCount=logs.filter(log=>log.status==='sent').length
  const failedCount=logs.filter(log=>log.status==='failed').length

  return <div>
    <PageHeading eyebrow="Communications" title="Message history" description="Review automatic reminders, manual reminders, and emails sent to tenants." action={<SecondaryButton onClick={load}><RefreshCw size={15}/>Refresh</SecondaryButton>}/>
    {error&&<div className="mb-5"><Notice>{error}</Notice></div>}
    <div className="mb-5 grid gap-3 sm:grid-cols-3">
      <Summary label="Messages logged" value={logs.length} icon={BellRing}/>
      <Summary label="Accepted by provider" value={sentCount} icon={Mail} tone="green"/>
      <Summary label="Failed attempts" value={failedCount} icon={MessageSquareText} tone="red"/>
    </div>
    <p className="mb-4 rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs leading-5 text-blue-900 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">“Accepted by provider” means the email or SMS provider accepted the request. It does not confirm delivery to the tenant’s inbox or phone.</p>
    <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(220px,1fr)_160px_160px_180px]">
      <label className="relative"><Search size={16} className="absolute left-3 top-3.5 text-slate-400"/><input className="form-input pl-9" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search tenant, subject, recipient"/></label>
      <select className="form-input" value={status} onChange={event=>setStatus(event.target.value)}><option value="all">All statuses</option><option value="sent">Accepted</option><option value="failed">Failed</option><option value="queued">Queued</option></select>
      <select className="form-input" value={channel} onChange={event=>setChannel(event.target.value)}><option value="all">All channels</option><option value="email">Email</option><option value="sms">SMS</option></select>
      <select className="form-input" value={source} onChange={event=>setSource(event.target.value)}><option value="all">All message types</option><option value="automatic">Automatic reminders</option><option value="manual_reminder">Manual reminders</option><option value="manual_message">Manual emails</option></select>
    </div>
    {loading?<div className="py-16 text-center text-sm text-slate-500">Loading message history…</div>:filtered.length?<div className="space-y-3">{filtered.map(log=>{
      const tenancy=log.tenancies||{},room=tenancy.rooms||{},property=room.properties||{}
      const title=log.subject||log.notifications?.name||sourceNames[log.source]||'Message'
      const statusTone=log.status==='sent'?'green':log.status==='failed'?'red':'amber'
      return <article key={log.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-slate-900 dark:text-white">{title}</h2><Pill>{sourceNames[log.source]||'Message'}</Pill><Pill>{log.channel?.toUpperCase()}</Pill></div><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{tenancy.tenants?.full_name||'Tenant'}{room.room_number?` · ${property.name||'Property'} · Room ${room.room_number}`:''}</p><p className="mt-1 text-xs text-slate-400">To {log.recipient||'No recipient'} · {dateTime(log.sent_at||log.created_at)}</p></div>
          <div className="flex items-center gap-2"><Pill tone={statusTone}>{log.status==='sent'?'Accepted by provider':log.status}</Pill>{log.attempt_count>0&&<span className="text-xs text-slate-400">{log.attempt_count} attempt{log.attempt_count===1?'':'s'}</span>}</div>
        </div>
        {log.error_message&&<p className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{log.error_message}</p>}
        {(log.subject||log.message||log.provider_reference)&&<details className="group mt-3 border-t border-slate-100 pt-3 dark:border-slate-800"><summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-blue-800 dark:text-blue-300"><ChevronDown size={15} className="transition group-open:rotate-180"/>View message details</summary><div className="mt-3 space-y-3 text-sm">{log.subject&&<p><span className="text-xs font-medium text-slate-400">Subject</span><span className="mt-1 block text-slate-700 dark:text-slate-200">{log.subject}</span></p>}{log.message&&<p><span className="text-xs font-medium text-slate-400">Message</span><span className="mt-1 block whitespace-pre-wrap text-slate-700 dark:text-slate-200">{log.message}</span></p>}{log.provider_reference&&<p className="break-all text-xs text-slate-400">Provider reference: {log.provider_reference}</p>}</div></details>}
      </article>
    })}</div>:<EmptyState title={logs.length?'No matching messages':'No message history yet'} description={logs.length?'Change the filters or search term.':'Automatic reminders and manual tenant emails will appear here after they are attempted.'}/>}
  </div>
}

function Summary({label,value,icon:Icon,tone='blue'}){
  const colors={blue:'bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-300',green:'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',red:'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300'}
  return <article className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"><span className={`grid size-10 place-items-center rounded-xl ${colors[tone]}`}><Icon size={18}/></span><div><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{value}</p></div></article>
}
