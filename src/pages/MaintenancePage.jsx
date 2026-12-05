import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Clock3, Pencil, Plus, Search, Wrench } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { supabase } from '../lib/supabase.js'
import { EmptyState, Field, formatGhs, Input, Modal, Notice, PageHeading, Pill, PrimaryButton, SecondaryButton, Select, Textarea } from '../components/CrudUI.jsx'

const today=()=>new Date().toISOString().slice(0,10)
const dateLabel=value=>value?format(parseISO(value),'d MMM yyyy'):'—'
const statusLabels={reported:'Reported',in_progress:'In progress',completed:'Completed'}

export default function MaintenancePage(){
  const [items,setItems]=useState([]),[properties,setProperties]=useState([]),[rooms,setRooms]=useState([])
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const [search,setSearch]=useState(''),[propertyFilter,setPropertyFilter]=useState(''),[statusFilter,setStatusFilter]=useState('')
  const [formOpen,setFormOpen]=useState(false),[editing,setEditing]=useState(null)
  const load=useCallback(async()=>{
    if(!supabase){setLoading(false);setError('Supabase is not configured.');return}
    setLoading(true);setError('')
    const [maintenance,propertyRows,roomRows]=await Promise.all([
      supabase.from('maintenance').select('id,property_id,room_id,tenant_id,issue_description,date_reported,repair_cost,assigned_technician,completion_date,status,created_at,properties(name,location),rooms(room_number),tenants(full_name)').order('date_reported',{ascending:false}),
      supabase.from('properties').select('id,name,location').order('name'),
      supabase.from('rooms').select('id,property_id,room_number').order('room_number'),
    ])
    const failed=maintenance.error||propertyRows.error||roomRows.error
    if(failed){setError(failed.message);setLoading(false);return}
    setItems(maintenance.data||[]);setProperties(propertyRows.data||[]);setRooms(roomRows.data||[]);setLoading(false)
  },[])
  useEffect(()=>{load()},[load])
  const filtered=useMemo(()=>items.filter(item=>{
    if(propertyFilter&&item.property_id!==propertyFilter)return false
    if(statusFilter&&item.status!==statusFilter)return false
    const q=search.trim().toLowerCase()
    return !q||[item.issue_description,item.assigned_technician,item.properties?.name,item.rooms?.room_number,item.tenants?.full_name].some(x=>x?.toLowerCase().includes(q))
  }),[items,propertyFilter,statusFilter,search])
  const openCount=items.filter(x=>x.status!=='completed').length
  const completedCount=items.filter(x=>x.status==='completed').length
  const totalCost=items.reduce((sum,x)=>sum+Number(x.repair_cost||0),0)

  async function save(event){event.preventDefault();setError('');setNotice('');setBusy(true)
    try{
      const form=new FormData(event.currentTarget),status=String(form.get('status')),reported=String(form.get('date_reported')||today())
      const payload={property_id:String(form.get('property_id')),room_id:String(form.get('room_id')||'')||null,issue_description:String(form.get('issue_description')||'').trim(),date_reported:reported,repair_cost:Number(form.get('repair_cost')||0),assigned_technician:String(form.get('assigned_technician')||'').trim()||null,status,completion_date:String(form.get('completion_date')||'')||(status==='completed'?today():null)}
      if(!payload.property_id||!payload.issue_description)throw new Error('Choose a property and describe the maintenance issue.')
      if(!Number.isFinite(payload.repair_cost)||payload.repair_cost<0)throw new Error('Enter a valid repair cost.')
      if(payload.completion_date&&payload.completion_date<payload.date_reported)throw new Error('Completion date cannot be before the report date.')
      const result=editing?await supabase.from('maintenance').update(payload).eq('id',editing.id):await supabase.from('maintenance').insert(payload)
      if(result.error)throw result.error
      setFormOpen(false);setEditing(null);setNotice(editing?'Maintenance record updated.':'Maintenance issue recorded.');await load()
    }catch(e){setError(e.message||'Could not save the maintenance record.')}
    finally{setBusy(false)}
  }
  const closeForm=()=>{setFormOpen(false);setEditing(null)}
  return <div>
    <PageHeading eyebrow="Property operations" title="Maintenance" description="Record repair work, track progress and review maintenance expenditure." action={<PrimaryButton onClick={()=>{setEditing(null);setFormOpen(true)}}><Plus size={17}/>Record issue</PrimaryButton>}/>
    {error&&<div className="mb-5"><Notice>{error}</Notice></div>}{notice&&<div className="mb-5"><Notice tone="success">{notice}</Notice></div>}
    <div className="mb-5 grid gap-4 sm:grid-cols-3"><Summary label="Open issues" value={openCount} icon={Clock3}/><Summary label="Completed records" value={completedCount} icon={CheckCircle2}/><Summary label="Repair expenditure" value={formatGhs(totalCost)} icon={Wrench}/></div>
    <div className="mb-4 grid gap-3 lg:grid-cols-[minmax(220px,1fr)_220px_200px]"><label className="relative"><Search size={17} className="absolute left-3 top-3.5 text-slate-400"/><input className="form-input pl-10" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search issue, room or technician"/></label><select className="form-input" value={propertyFilter} onChange={e=>setPropertyFilter(e.target.value)}><option value="">All properties</option>{properties.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><select className="form-input" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">All statuses</option><option value="reported">Reported</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select></div>
    {loading?<div className="py-16 text-center text-sm text-slate-500">Loading maintenance…</div>:filtered.length===0?<EmptyState title={items.length?'No matching maintenance records':'No maintenance recorded'} description={items.length?'Change the search or filters.':'Record an issue to build a repair history for your properties.'} action={!items.length&&<PrimaryButton onClick={()=>setFormOpen(true)}><Plus size={16}/>Record issue</PrimaryButton>}/>:<div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400"><tr><th className="px-5 py-3.5 font-medium">Issue</th><th className="px-4 py-3.5 font-medium">Property / room</th><th className="px-4 py-3.5 font-medium">Reported</th><th className="px-4 py-3.5 font-medium">Technician</th><th className="px-4 py-3.5 font-medium">Cost</th><th className="px-4 py-3.5 font-medium">Status</th><th className="px-5 py-3.5 text-right font-medium">Action</th></tr></thead><tbody>{filtered.map(item=><tr key={item.id} className="border-t border-slate-100 dark:border-slate-800"><td className="max-w-72 px-5 py-4"><p className="truncate font-semibold text-slate-800 dark:text-slate-100" title={item.issue_description}>{item.issue_description}</p>{item.tenants?.full_name&&<p className="text-xs text-blue-700 dark:text-blue-300">Tenant request · {item.tenants.full_name}</p>}{item.completion_date&&<p className="text-xs text-slate-400">Completed {dateLabel(item.completion_date)}</p>}</td><td className="px-4 py-4"><p className="font-medium text-slate-700 dark:text-slate-200">{item.properties?.name||'Property'}</p><p className="text-xs text-slate-400">{item.rooms?.room_number?`Room ${item.rooms.room_number}`:item.properties?.location}</p></td><td className="px-4 py-4 text-slate-600 dark:text-slate-300">{dateLabel(item.date_reported)}</td><td className="px-4 py-4 text-slate-600 dark:text-slate-300">{item.assigned_technician||'—'}</td><td className="px-4 py-4 font-medium text-slate-700 dark:text-slate-200">{formatGhs(item.repair_cost)}</td><td className="px-4 py-4"><Pill tone={item.status==='completed'?'green':item.status==='in_progress'?'blue':'amber'}>{statusLabels[item.status]}</Pill></td><td className="px-5 py-4 text-right"><button title="Edit maintenance record" onClick={()=>{setEditing(item);setFormOpen(true)}} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><Pencil size={16}/></button></td></tr>)}</tbody></table></div></div>}
    {formOpen&&<MaintenanceForm key={editing?.id||'new'} editing={editing} properties={properties} rooms={rooms} busy={busy} onClose={closeForm} onSave={save}/>}
  </div>
}

function MaintenanceForm({editing,properties,rooms,busy,onClose,onSave}){const [propertyId,setPropertyId]=useState(editing?.property_id||'');const roomOptions=rooms.filter(r=>r.property_id===propertyId);return <Modal title={editing?'Update maintenance issue':'Record maintenance issue'} description="Track the issue, assigned technician, cost and completion." onClose={onClose}><form onSubmit={onSave} className="space-y-4"><Field label="Property" required><Select name="property_id" required value={propertyId} onChange={e=>setPropertyId(e.target.value)}><option value="">Choose a property</option>{properties.map(p=><option key={p.id} value={p.id}>{p.name} · {p.location}</option>)}</Select></Field><Field label="Room (optional)"><Select name="room_id" defaultValue={editing?.room_id||''}><option value="">Property-wide issue</option>{roomOptions.map(r=><option key={r.id} value={r.id}>{r.room_number}</option>)}</Select></Field><Field label="Issue description" required><Textarea name="issue_description" required defaultValue={editing?.issue_description||''} placeholder="Describe the repair or maintenance issue"/></Field><div className="grid gap-4 sm:grid-cols-2"><Field label="Date reported" required><Input name="date_reported" type="date" required defaultValue={editing?.date_reported||today()}/></Field><Field label="Repair cost (GHS)"><Input name="repair_cost" type="number" min="0" step="0.01" defaultValue={editing?.repair_cost??0}/></Field><Field label="Assigned technician"><Input name="assigned_technician" defaultValue={editing?.assigned_technician||''} placeholder="Optional"/></Field><Field label="Completion date"><Input name="completion_date" type="date" defaultValue={editing?.completion_date||''}/></Field></div><Field label="Status"><Select name="status" defaultValue={editing?.status||'reported'}><option value="reported">Reported</option><option value="in_progress">In progress</option><option value="completed">Completed</option></Select></Field><div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800"><SecondaryButton type="button" onClick={onClose}>Cancel</SecondaryButton><PrimaryButton type="submit" loading={busy}>{editing?'Save changes':'Save issue'}</PrimaryButton></div></form></Modal>}
function Summary({label,value,icon:Icon}){return <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"><span className="grid size-10 place-items-center rounded-xl bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-300"><Icon size={19}/></span><div><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{value}</p></div></div>}
