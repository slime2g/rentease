import { useCallback, useEffect, useMemo, useState } from 'react'
import { Archive, CalendarDays, Eye, Mail, Pencil, Phone, Plus, Search, Trash2, UserRound, UserRoundPlus } from 'lucide-react'
import { addYears, format, parseISO } from 'date-fns'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase.js'
import { deleteRecordAndRelated } from '../lib/deleteRecord.js'
import { EmptyState, Field, formatGhs, Input, Modal, Notice, PageHeading, Pill, PrimaryButton, SecondaryButton, Select, Textarea } from '../components/CrudUI.jsx'

const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Accra',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const formDates=()=>{const start=today();return {start,end:format(addYears(parseISO(start),1),'yyyy-MM-dd')}}
const blankPersonal={full_name:'',phone:'',email:'',ghana_card_number:'',emergency_contact_name:'',emergency_contact_phone:'',residential_address:'',notes:''}

export default function TenantsPage(){
  const [searchParams,setSearchParams]=useSearchParams()
  const [tenants,setTenants]=useState([]),[tenancies,setTenancies]=useState([]),[vacantRooms,setVacantRooms]=useState([])
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const [query,setQuery]=useState(searchParams.get('q')||''),[statusFilter,setStatusFilter]=useState('active')
  const [formOpen,setFormOpen]=useState(searchParams.get('new')==='1'),[editing,setEditing]=useState(null),[selected,setSelected]=useState(null),[moveOutOpen,setMoveOutOpen]=useState(false)

  const load=useCallback(async()=>{
    if(!supabase){setLoading(false);setError('Supabase is not configured.');return}
    setLoading(true);setError('')
    const [{data:people,error:te},{data:leases,error:le},{data:rooms,error:re}]=await Promise.all([
      supabase.from('tenants').select('*').order('created_at',{ascending:false}),
      supabase.from('tenancies').select('id,tenant_id,room_id,start_date,end_date,move_in_date,move_out_date,annual_rent,security_deposit,status,rooms(id,room_number,property_id,properties(name,location))').order('start_date',{ascending:false}),
      supabase.from('rooms').select('id,room_number,property_id,annual_rent,properties(name,location)').eq('status','vacant').order('room_number'),
    ])
    const failed=te||le||re;if(failed){setError(failed.message);setLoading(false);return}
    setTenants(people||[]);setTenancies(leases||[]);setVacantRooms(rooms||[]);setLoading(false)
  },[])
  useEffect(()=>{load()},[load])

  const activeByTenant=useMemo(()=>{const map={};for(const lease of tenancies)if(lease.status==='active')map[lease.tenant_id]=lease;return map},[tenancies])
  const filtered=useMemo(()=>tenants.filter(t=>{
    const active=activeByTenant[t.id];if(statusFilter==='active'&&!active)return false;if(statusFilter==='moved_out'&&active)return false;if(statusFilter==='archived'&&!t.archived_at)return false;if(statusFilter!=='archived'&&t.archived_at)return false
    const q=query.trim().toLowerCase();return !q||[t.full_name,t.phone,t.email,t.ghana_card_number,active?.rooms?.room_number,active?.rooms?.properties?.name].some(v=>v?.toLowerCase().includes(q))
  }),[tenants,activeByTenant,query,statusFilter])

  function closeForm(){setFormOpen(false);setEditing(null);if(searchParams.has('new'))setSearchParams({})}
  async function save(event){event.preventDefault();setBusy(true);setError('');setNotice('')
    const form=new FormData(event.currentTarget),personal={full_name:String(form.get('full_name')).trim(),phone:String(form.get('phone')).trim(),email:String(form.get('email')||'').trim()||null,ghana_card_number:String(form.get('ghana_card_number')||'').trim()||null,emergency_contact_name:String(form.get('emergency_contact_name')||'').trim()||null,emergency_contact_phone:String(form.get('emergency_contact_phone')||'').trim()||null,residential_address:String(form.get('residential_address')||'').trim()||null,notes:String(form.get('notes')||'').trim()||null}
    let uploadedPath=null,createdTenantId=null,createdLeaseId=null,createdRoomId=null
    try{
      if(!personal.full_name||!personal.phone)throw new Error('Tenant name and phone number are required.')
      const photo=form.get('photo')
      if(photo instanceof File&&photo.size){const path=`${crypto.randomUUID()}-${photo.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;const {error:e}=await supabase.storage.from('tenant-files').upload(path,photo,{contentType:photo.type||undefined});if(e)throw e;uploadedPath=path;personal.photo_path=path}
      if(editing){if(!uploadedPath)delete personal.photo_path;const {error:e}=await supabase.from('tenants').update(personal).eq('id',editing.id);if(e)throw e;let cleanupError=null;if(uploadedPath&&editing.photo_path){const result=await supabase.storage.from('tenant-files').remove([editing.photo_path]);cleanupError=result.error}setNotice(cleanupError?'Tenant details updated; the old profile photo could not be removed from storage.':'Tenant details updated.')}
      else{
        const tenantResult=await supabase.from('tenants').insert(personal).select('id').single();if(tenantResult.error)throw tenantResult.error;createdTenantId=tenantResult.data.id
        const roomId=String(form.get('room_id')||'');if(!roomId)throw new Error('Choose a vacant room for the tenancy.')
        const start=String(form.get('start_date')),end=String(form.get('end_date')),dueDate=String(form.get('payment_due_date')||start),annualRent=Number(form.get('annual_rent')),deposit=Number(form.get('security_deposit')||0)
        if(!start||!end||end<start)throw new Error('Enter a valid tenancy start date and expiry date.')
        if(!Number.isFinite(annualRent)||annualRent<0||!Number.isFinite(deposit)||deposit<0)throw new Error('Enter valid rent and security deposit amounts.')
        const lease=await supabase.from('tenancies').insert({tenant_id:createdTenantId,room_id:roomId,start_date:start,end_date:end,payment_due_date:dueDate,move_in_date:start,annual_rent:annualRent,security_deposit:deposit,status:'active'}).select('id').single()
        if(lease.error)throw lease.error;createdLeaseId=lease.data.id
        createdRoomId=roomId
        const roomUpdate=await supabase.from('rooms').update({status:'occupied'}).eq('id',roomId)
        if(roomUpdate.error)throw roomUpdate.error
        setNotice('Tenant registered and assigned to the room.')
      }
      closeForm();await load()
    }catch(e){
      const cleanupErrors=[]
      if(createdLeaseId){
        const {data:periods,error:periodError}=await supabase.from('rent_periods').select('id').eq('tenancy_id',createdLeaseId)
        if(periodError)cleanupErrors.push(periodError.message)
        else if(periods?.length){const {error:deletePeriodsError}=await supabase.from('rent_periods').delete().in('id',periods.map(period=>period.id));if(deletePeriodsError)cleanupErrors.push(deletePeriodsError.message)}
        const {error:deleteLeaseError}=await supabase.from('tenancies').delete().eq('id',createdLeaseId)
        if(deleteLeaseError)cleanupErrors.push(deleteLeaseError.message)
        else if(createdRoomId){const {error:roomError}=await supabase.from('rooms').update({status:'vacant'}).eq('id',createdRoomId);if(roomError)cleanupErrors.push(roomError.message)}
      }
      if(createdTenantId){const {error:deleteTenantError}=await supabase.from('tenants').delete().eq('id',createdTenantId);if(deleteTenantError)cleanupErrors.push(deleteTenantError.message)}
      if(uploadedPath){const {error:photoError}=await supabase.storage.from('tenant-files').remove([uploadedPath]);if(photoError)cleanupErrors.push(photoError.message)}
      setError([e.message||'Could not save tenant.',...cleanupErrors.map(message=>`Cleanup issue: ${message}`)].join(' '))
    }finally{setBusy(false)}
  }
  async function archiveTenant(tenant){if(activeByTenant[tenant.id]){setError('End the active tenancy before archiving this tenant.');return}if(!window.confirm(`Archive ${tenant.full_name}? Their history will be retained.`))return;const {error:e}=await supabase.from('tenants').update({archived_at:new Date().toISOString()}).eq('id',tenant.id);if(e)setError(e.message);else{setNotice('Tenant archived. Historical records are retained.');setSelected(null);await load()}}
  async function restoreTenant(tenant){const {error:e}=await supabase.from('tenants').update({archived_at:null}).eq('id',tenant.id);if(e)setError(e.message);else{setNotice('Tenant restored.');setSelected(null);await load()}}
  async function deleteTenant(tenant){
    setError('');setNotice('');setBusy(true)
    try{
      const result=await deleteRecordAndRelated('tenant',tenant.id,tenant.full_name)
      if(!result.deleted)return
      setSelected(null);setNotice(result.cleanupError?'Tenant and related records deleted; some stored files could not be removed.':'Tenant and all listed related records deleted.');await load()
    }catch(e){setError(e.message||'Could not delete this tenant.')}
    finally{setBusy(false)}
  }
  async function moveOut(event){event.preventDefault();if(!selected)return;setBusy(true);setError('');const fd=new FormData(event.currentTarget),lease=activeByTenant[selected.id],date=String(fd.get('move_out_date')||today());if(!lease){setError('This tenant does not have an active tenancy.');setBusy(false);return}
    const {error:e}=await supabase.from('tenancies').update({status:'ended',move_out_date:date}).eq('id',lease.id)
    if(e){setError(e.message);setBusy(false);return}
    const {error:roomError}=await supabase.from('rooms').update({status:'vacant'}).eq('id',lease.room_id)
    setBusy(false);setMoveOutOpen(false);setSelected(null)
    if(roomError)setError(`Tenancy ended, but the room status could not be updated: ${roomError.message}`);else setNotice('Move-out recorded. The room is now marked vacant.')
    await load()
  }

  const activeLease=selected?activeByTenant[selected.id]:null
  return <div>
    <PageHeading eyebrow="People" title="Tenants" description="Manage tenant profiles, room assignments and tenancy history." action={<PrimaryButton disabled={!vacantRooms.length} onClick={()=>{setEditing(null);setFormOpen(true)}}><UserRoundPlus size={17}/>Register tenant</PrimaryButton>}/>
    {error&&<div className="mb-5"><Notice>{error}</Notice></div>}{notice&&<div className="mb-5"><Notice tone="success">{notice}</Notice></div>}
    {!loading&&!vacantRooms.length&&<div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">There are no vacant rooms available. Add a property and a vacant room before registering a tenant.</div>}
    <div className="mb-5 grid gap-3 sm:grid-cols-[minmax(220px,1fr)_220px]"><label className="relative"><Search size={17} className="absolute left-3 top-3.5 text-slate-400"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search name, phone or property" className="form-input pl-10"/></label><select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)} className="form-input"><option value="active">Active tenants</option><option value="moved_out">Moved out</option><option value="archived">Archived</option><option value="all">All tenants</option></select></div>
    {loading?<div className="py-16 text-center text-sm text-slate-500">Loading tenants…</div>:!tenants.length?<EmptyState title="No tenants registered" description="Register a tenant and assign them to an available room to begin managing their tenancy." action={vacantRooms.length>0&&<PrimaryButton onClick={()=>setFormOpen(true)}><UserRoundPlus size={16}/>Register tenant</PrimaryButton>}/>:!filtered.length?<EmptyState title="No matching tenants" description="Try changing the search or status filter." action={<SecondaryButton onClick={()=>{setQuery('');setStatusFilter('all')}}>Clear filters</SecondaryButton>}/>:<div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="overflow-x-auto"><table className="w-full min-w-[780px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400"><tr><th className="px-5 py-3.5 font-medium">Tenant</th><th className="px-4 py-3.5 font-medium">Contact</th><th className="px-4 py-3.5 font-medium">Property / room</th><th className="px-4 py-3.5 font-medium">Rent expiry</th><th className="px-4 py-3.5 font-medium">Status</th><th className="px-5 py-3.5 text-right font-medium">Actions</th></tr></thead><tbody>{filtered.map(t=>{const lease=activeByTenant[t.id],expired=lease&&lease.end_date<today();const status=t.archived_at?'Archived':lease?(expired?'Expiring / overdue':'Active'):'Moved out';return <tr key={t.id} className="border-t border-slate-100 dark:border-slate-800"><td className="px-5 py-4"><button onClick={()=>setSelected(t)} className="flex items-center gap-3 text-left"><span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800">{t.photo_path?<TenantAvatar path={t.photo_path} name={t.full_name}/>:<UserRound size={18}/>}</span><span><span className="block font-semibold text-slate-800 dark:text-slate-100">{t.full_name}</span><span className="block text-xs text-slate-400">{t.ghana_card_number||'Tenant profile'}</span></span></button></td><td className="px-4 py-4 text-slate-600 dark:text-slate-300"><p className="flex items-center gap-1.5"><Phone size={13} className="text-slate-400"/>{t.phone}</p>{t.email&&<p className="mt-1 flex items-center gap-1.5 text-xs text-slate-400"><Mail size={13}/>{t.email}</p>}</td><td className="px-4 py-4">{lease?<><p className="font-medium text-slate-700 dark:text-slate-200">{lease.rooms?.properties?.name||'Property'}</p><p className="text-xs text-slate-400">Room {lease.rooms?.room_number}</p></>:<span className="text-slate-400">—</span>}</td><td className="px-4 py-4 text-slate-600 dark:text-slate-300">{lease?format(parseISO(lease.end_date),'d MMM yyyy'):'—'}</td><td className="px-4 py-4"><Pill tone={status==='Active'?'green':status==='Archived'?'slate':status==='Moved out'?'amber':'red'}>{status}</Pill></td><td className="px-5 py-4"><div className="flex justify-end gap-1"><button onClick={()=>setSelected(t)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="View tenant"><Eye size={16}/></button><button onClick={()=>{setEditing(t);setFormOpen(true)}} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Edit tenant"><Pencil size={16}/></button>{t.archived_at?<button onClick={()=>restoreTenant(t)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Restore tenant"><Archive size={16}/></button>:<button onClick={()=>archiveTenant(t)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Archive tenant"><Archive size={16}/></button>}<button onClick={()=>deleteTenant(t)} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40" title="Delete tenant"><Trash2 size={16}/></button></div></td></tr>})}</tbody></table></div></div>}
    {formOpen&&<Modal title={editing?'Edit tenant profile':'Register a tenant'} description={editing?'Update personal and contact details.':'Add the tenant profile and record the initial yearly tenancy.'} onClose={closeForm} wide><form onSubmit={save} className="space-y-5"><div><h3 className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-100">Personal details</h3><div className="grid gap-4 sm:grid-cols-2"><Field label="Full name" required><Input name="full_name" required defaultValue={editing?.full_name||''} placeholder="Tenant full name"/></Field><Field label="Phone number" required><Input name="phone" required type="tel" defaultValue={editing?.phone||''} placeholder="e.g. 024 000 0000"/></Field><Field label="Email address"><Input name="email" type="email" defaultValue={editing?.email||''} placeholder="tenant@example.com"/></Field><Field label="Ghana Card number"><Input name="ghana_card_number" defaultValue={editing?.ghana_card_number||''} placeholder="Optional"/></Field><Field label="Profile photo"><Input name="photo" type="file" accept="image/*"/><span className="mt-1 block text-xs font-normal text-slate-400">Stored in private tenant files.</span></Field></div></div>
      <div><h3 className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-100">Emergency contact</h3><div className="grid gap-4 sm:grid-cols-2"><Field label="Contact name"><Input name="emergency_contact_name" defaultValue={editing?.emergency_contact_name||''}/></Field><Field label="Contact phone"><Input name="emergency_contact_phone" type="tel" defaultValue={editing?.emergency_contact_phone||''}/></Field><Field label="Residential address"><Input name="residential_address" defaultValue={editing?.residential_address||''}/></Field><Field label="Additional notes"><Input name="notes" defaultValue={editing?.notes||''}/></Field></div></div>
      {!editing&&<div><h3 className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-100">Initial yearly tenancy</h3><div className="grid gap-4 sm:grid-cols-2"><Field label="Vacant room" required><Select name="room_id" required defaultValue=""><option value="" disabled>Choose a vacant room</option>{vacantRooms.map(r=><option key={r.id} value={r.id}>{r.properties?.name} · Room {r.room_number} · {formatGhs(r.annual_rent)}/year</option>)}</Select></Field><Field label="Annual rent (GHS)" required><Input name="annual_rent" required type="number" min="0" step="0.01" defaultValue="" placeholder="6000.00"/></Field><Field label="Tenancy start date" required><Input name="start_date" required type="date" defaultValue={formDates().start}/></Field><Field label="Rent expiry date" required><Input name="end_date" required type="date" defaultValue={formDates().end}/></Field><Field label="Payment due date" required><Input name="payment_due_date" required type="date" defaultValue={formDates().start}/></Field><Field label="Security deposit (GHS)"><Input name="security_deposit" type="number" min="0" step="0.01" defaultValue="0"/></Field></div><p className="mt-2 text-xs text-slate-400">The start date is also used as the move-in date. A yearly rent period will be created when this tenancy is saved.</p></div>}
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800"><SecondaryButton type="button" onClick={closeForm}>Cancel</SecondaryButton><PrimaryButton type="submit" loading={busy}>{editing?'Save tenant details':'Register tenant'}</PrimaryButton></div></form></Modal>}
    {selected&&<Modal title={selected.full_name} description="Tenant profile and tenancy details" onClose={()=>setSelected(null)} wide><div className="space-y-5"><div className="grid gap-3 sm:grid-cols-2"><Detail label="Phone" value={selected.phone}/><Detail label="Email" value={selected.email||'Not provided'}/><Detail label="Ghana Card" value={selected.ghana_card_number||'Not provided'}/><Detail label="Address" value={selected.residential_address||'Not provided'}/><Detail label="Emergency contact" value={[selected.emergency_contact_name,selected.emergency_contact_phone].filter(Boolean).join(' · ')||'Not provided'}/></div><div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700"><h3 className="font-semibold text-slate-800 dark:text-slate-100">Current tenancy</h3>{activeLease?<div className="mt-3 flex flex-wrap items-end justify-between gap-3"><div className="space-y-1 text-sm text-slate-600 dark:text-slate-300"><p>{activeLease.rooms?.properties?.name} · Room {activeLease.rooms?.room_number}</p><p>{format(parseISO(activeLease.start_date),'d MMM yyyy')} – {format(parseISO(activeLease.end_date),'d MMM yyyy')}</p><p>{formatGhs(activeLease.annual_rent)} per year</p></div><PrimaryButton onClick={()=>setMoveOutOpen(true)}>Record move-out</PrimaryButton></div>:<p className="mt-2 text-sm text-slate-500">No active tenancy. Previous tenancy history remains stored.</p>}</div><div><h3 className="font-semibold text-slate-800 dark:text-slate-100">Tenancy history</h3>{tenancies.filter(t=>t.tenant_id===selected.id).length?<div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">{tenancies.filter(t=>t.tenant_id===selected.id).map(t=><div key={t.id} className="flex items-center justify-between gap-4 py-3 text-sm"><div><p className="font-medium text-slate-700 dark:text-slate-200">{t.rooms?.properties?.name} · Room {t.rooms?.room_number}</p><p className="mt-1 text-xs text-slate-400">{format(parseISO(t.start_date),'d MMM yyyy')} – {t.move_out_date?format(parseISO(t.move_out_date),'d MMM yyyy'):format(parseISO(t.end_date),'d MMM yyyy')}</p></div><Pill tone={t.status==='active'?'green':'slate'}>{t.status}</Pill></div>)}</div>:<p className="mt-2 text-sm text-slate-500">No tenancy records.</p>}</div><div className="flex justify-end"><SecondaryButton onClick={()=>{setEditing(selected);setSelected(null);setFormOpen(true)}}><Pencil size={15}/>Edit profile</SecondaryButton></div></div></Modal>}
    {moveOutOpen&&selected&&<Modal title="Record move-out" description={`End the active tenancy for ${selected.full_name}.`} onClose={()=>setMoveOutOpen(false)}><form onSubmit={moveOut} className="space-y-4"><Field label="Move-out date" required><Input name="move_out_date" type="date" required defaultValue={today()} max={today()}/></Field><Notice tone="success">The tenancy record will be retained. The room will be marked vacant.</Notice><div className="flex justify-end gap-2"><SecondaryButton type="button" onClick={()=>setMoveOutOpen(false)}>Cancel</SecondaryButton><PrimaryButton type="submit" loading={busy}>Record move-out</PrimaryButton></div></form></Modal>}
  </div>
}

function Detail({label,value}){return <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 break-words text-sm font-medium text-slate-800 dark:text-slate-100">{value}</p></div>}
function TenantAvatar({path,name}){const [url,setUrl]=useState('');useEffect(()=>{let alive=true;supabase?.storage.from('tenant-files').createSignedUrl(path,1800).then(({data})=>{if(alive)setUrl(data?.signedUrl||'')});return()=>{alive=false}},[path]);return url?<img src={url} alt={name} className="size-full object-cover"/>:<UserRound size={18}/>}
