import { useCallback, useEffect, useState } from 'react'
import { RotateCcw, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { removeTrashedFiles } from '../lib/deleteRecord.js'
import { EmptyState, Notice, PageHeading, SecondaryButton } from '../components/CrudUI.jsx'

const rowLabels={rooms:'room(s)',tenants:'tenant profile(s)',tenancies:'tenancy record(s)',rent_periods:'rent-period record(s)',payments:'payment(s)',agreements:'agreement(s)',maintenance:'maintenance record(s)',expenses:'expense(s)',notification_logs:'notification log(s)',activity_logs:'activity log(s)'}
const dateLabel=value=>new Intl.DateTimeFormat('en-GH',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Accra'}).format(new Date(value))
const money=value=>new Intl.NumberFormat('en-GH',{style:'currency',currency:'GHS'}).format(Number(value||0))

export default function TrashPage(){
  const [items,setItems]=useState([]),[loading,setLoading]=useState(true),[busyId,setBusyId]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const load=useCallback(async()=>{
    setLoading(true);setError('')
    const {data,error:queryError}=await supabase.from('deleted_records').select('id,entity_type,record_name,files,related_counts,deleted_at').eq('status','deleted').order('deleted_at',{ascending:false})
    if(queryError)setError(queryError.message)
    else setItems(data||[])
    setLoading(false)
  },[])
  useEffect(()=>{load()},[load])

  async function restore(item){
    setBusyId(item.id);setError('');setNotice('')
    const {error:restoreError}=await supabase.rpc('restore_deleted_record',{p_record_id:item.id})
    if(restoreError)setError(restoreError.message)
    else{setNotice(`${item.record_name} and its related records were restored.`);await load()}
    setBusyId('')
  }

  async function permanentlyDelete(item){
    const fileCount=Object.values(item.files||{}).reduce((sum,paths)=>sum+(paths||[]).length,0)
    if(!window.confirm(`Permanently delete ${item.record_name} and all saved related records${fileCount?` and ${fileCount} stored file(s)`:''}? This cannot be undone or restored.`))return
    setBusyId(item.id);setError('');setNotice('')
    const {data:files,error:purgeError}=await supabase.rpc('purge_deleted_record',{p_record_id:item.id})
    if(purgeError){setError(purgeError.message);setBusyId('');return}
    const cleanupError=await removeTrashedFiles(files||{})
    setNotice(cleanupError?`${item.record_name} was permanently removed, but some stored files could not be deleted.`:`${item.record_name} was permanently deleted.`)
    await load();setBusyId('')
  }

  return <div>
    <PageHeading eyebrow="Records" title="Trash" description="Restore accidentally removed records, or permanently delete them when you are sure."/>
    {error&&<div className="mb-5"><Notice>{error}</Notice></div>}{notice&&<div className="mb-5"><Notice tone="success">{notice}</Notice></div>}
    {loading?<div className="py-16 text-center text-sm text-slate-500">Loading Trash…</div>:items.length===0?<EmptyState title="Trash is empty" description="Records you move to Trash from Properties, Rooms or Tenants will appear here. Their saved history and files can be restored."/>:<div className="space-y-3">{items.map(item=>{
      const counts=item.related_counts||{},related=Object.entries(rowLabels).filter(([key])=>Number(counts[key])>0).map(([key,label])=>`${counts[key]} ${label}`)
      const fileCount=Object.values(item.files||{}).reduce((sum,paths)=>sum+(paths||[]).length,0)
      return <article key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-slate-900 dark:text-white">{item.record_name}</h2><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs capitalize text-slate-600 dark:bg-slate-800 dark:text-slate-300">{item.entity_type}</span></div>
            <p className="mt-1 text-xs text-slate-500">Moved to Trash {dateLabel(item.deleted_at)}</p>
            <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">Saved records: {related.length?related.join(' · '):'none'}{fileCount?` · ${fileCount} stored file(s)`:''}</p>
            <p className="mt-1 text-xs text-slate-500">Received {money(counts.payment_total)} · Scheduled rent {money(counts.rent_due_total)} · Expenses {money(counts.expense_total)} · Maintenance {money(counts.maintenance_cost_total)}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2"><SecondaryButton disabled={busyId===item.id} onClick={()=>restore(item)}><RotateCcw size={15}/>Restore</SecondaryButton><button disabled={busyId===item.id} onClick={()=>permanentlyDelete(item)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 px-3.5 py-2.5 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/40"><Trash2 size={15}/>Delete permanently</button></div>
        </div>
      </article>
    })}</div>}
  </div>
}
