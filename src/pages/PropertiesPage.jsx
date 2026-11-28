import { useCallback, useEffect, useMemo, useState } from 'react'
import { Archive, Building2, Eye, MapPin, Pencil, Plus, Search, Trash2, UploadCloud } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase.js'
import { deleteRecordAndRelated } from '../lib/deleteRecord.js'
import { EmptyState, Field, Input, Modal, Notice, PageHeading, Pill, PrimaryButton, SecondaryButton, Select, Textarea } from '../components/CrudUI.jsx'

const blank={name:'',location:'',region:'',description:'',property_type:'residential',floors:''}
const typeLabel={residential:'Residential',commercial:'Commercial',mixed_use:'Mixed use',other:'Other'}

export default function PropertiesPage(){
  const [searchParams,setSearchParams]=useSearchParams()
  const [items,setItems]=useState([]),[roomCounts,setRoomCounts]=useState({}),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const [search,setSearch]=useState(''),[location,setLocation]=useState(''),[showArchived,setShowArchived]=useState(false)
  const [formOpen,setFormOpen]=useState(searchParams.get('new')==='1'),[selected,setSelected]=useState(null),[editing,setEditing]=useState(null),[busy,setBusy]=useState(false)
  const [imageUrls,setImageUrls]=useState({})

  const load=useCallback(async()=>{
    if(!supabase){setError('Supabase is not configured. Add the project URL and publishable key to .env.local.');setLoading(false);return}
    setLoading(true);setError('')
    const [{data:properties,error:pError},{data:rooms,error:rError}]=await Promise.all([
      supabase.from('properties').select('*').order('created_at',{ascending:false}),
      supabase.from('rooms').select('property_id'),
    ])
    if(pError||rError){setError((pError||rError).message);setLoading(false);return}
    const counts=(rooms||[]).reduce((acc,r)=>({...acc,[r.property_id]:(acc[r.property_id]||0)+1}),{})
    setItems(properties||[]);setRoomCounts(counts);setLoading(false)
    const firstImages=(properties||[]).filter(p=>p.image_paths?.[0])
    const entries=await Promise.all(firstImages.map(async p=>{const {data}=await supabase.storage.from('property-images').createSignedUrl(p.image_paths[0],3600);return [p.id,data?.signedUrl]}))
    setImageUrls(Object.fromEntries(entries.filter(([,url])=>url)))
  },[])
  useEffect(()=>{load()},[load])
  const locations=useMemo(()=>[...new Set(items.filter(p=>!p.archived_at).map(p=>p.location).filter(Boolean))].sort(),[items])
  const filtered=useMemo(()=>items.filter(p=>{
    if(Boolean(p.archived_at)!==showArchived)return false
    if(location&&p.location!==location)return false
    const q=search.trim().toLowerCase()
    return !q||[p.name,p.location,p.region,p.description].some(v=>v?.toLowerCase().includes(q))
  }),[items,location,search,showArchived])

  async function save(event){event.preventDefault();setError('');setNotice('');setBusy(true)
    const uploadedPaths=[]
    try{
      const form=new FormData(event.currentTarget),payload={name:String(form.get('name')).trim(),location:String(form.get('location')).trim(),region:String(form.get('region')||'').trim()||null,description:String(form.get('description')||'').trim()||null,property_type:form.get('property_type'),floors:form.get('floors')?Number(form.get('floors')):null}
      if(!payload.name||!payload.location)throw new Error('Property name and location are required.')
      const files=[...form.getAll('images')].filter(f=>f instanceof File&&f.size>0)
      const paths=[...(editing?.image_paths||[])]
      for(const file of files){const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,'_');const path=`${crypto.randomUUID()}-${safeName}`;const {error:uploadError}=await supabase.storage.from('property-images').upload(path,file,{upsert:false,contentType:file.type||undefined});if(uploadError)throw uploadError;paths.push(path);uploadedPaths.push(path)}
      payload.image_paths=paths
      const result=editing
        ? await supabase.from('properties').update(payload).eq('id',editing.id)
        : await supabase.from('properties').insert(payload)
      if(result.error)throw result.error
      setFormOpen(false);setEditing(null);if(searchParams.has('new'))setSearchParams({});setNotice(editing?'Property updated.':'Property added.');await load()
    }catch(e){if(uploadedPaths.length){const {error:cleanupError}=await supabase.storage.from('property-images').remove(uploadedPaths);setError([e.message||'Could not save property.',cleanupError?`Some uploaded photos could not be cleaned up: ${cleanupError.message}`:''].filter(Boolean).join(' '))}else setError(e.message||'Could not save property.')}finally{setBusy(false)}
  }
  async function archive(property){const action=property.archived_at?null:new Date().toISOString();if(!window.confirm(`${action?'Archive':'Restore'} ${property.name}?`))return;setError('');const {error:e}=await supabase.from('properties').update({archived_at:action}).eq('id',property.id);if(e)setError(e.message);else{setNotice(action?'Property archived.':'Property restored.');await load()}}
  async function deleteProperty(property){
    setError('');setNotice('');setBusy(true)
    try{
      const result=await deleteRecordAndRelated('property',property.id,property.name)
      if(!result.deleted)return
      setNotice(result.cleanupError?'Property and related records deleted; some stored files could not be removed.':'Property and all listed related records deleted.')
      if(selected?.id===property.id)setSelected(null)
      await load()
    }catch(e){setError(e.message||'Could not delete this property.')}
    finally{setBusy(false)}
  }
  async function view(property){setSelected({...property,rooms:null});const {data,error:e}=await supabase.from('rooms').select('id,room_number,room_type,status,annual_rent').eq('property_id',property.id).order('room_number');if(e)setError(e.message);else setSelected({...property,rooms:data||[]})}

  return <div>
    <PageHeading eyebrow="Portfolio" title="Properties" description="Manage your rental properties and keep their details in one place." action={<PrimaryButton onClick={()=>{setEditing(null);setFormOpen(true)}}><Plus size={17}/>Add property</PrimaryButton>}/>
    {error&&<div className="mb-5"><Notice>{error}</Notice></div>}{notice&&<div className="mb-5"><Notice tone="success">{notice}</Notice></div>}
    <div className="mb-5 grid gap-3 sm:grid-cols-[minmax(220px,1fr)_220px_auto]">
      <label className="relative"><Search size={17} className="absolute left-3 top-3.5 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search name, area or region" className="form-input pl-10"/></label>
      <select value={location} onChange={e=>setLocation(e.target.value)} className="form-input"><option value="">All locations</option>{locations.map(l=><option key={l}>{l}</option>)}</select>
      <SecondaryButton onClick={()=>setShowArchived(!showArchived)}>{showArchived?'View active':'View archived'}</SecondaryButton>
    </div>
    {loading?<div className="py-16 text-center text-sm text-slate-500">Loading properties…</div>:filtered.length===0?<EmptyState title={showArchived?'No archived properties':'No properties yet'} description={showArchived?'Archived properties will appear here.':'Add the first property to start tracking its rooms and tenants.'} action={!showArchived&&<PrimaryButton onClick={()=>setFormOpen(true)}><Plus size={16}/>Add property</PrimaryButton>}/>:<div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400"><tr><th className="px-5 py-3.5 font-medium">Property</th><th className="px-4 py-3.5 font-medium">Location</th><th className="px-4 py-3.5 font-medium">Type</th><th className="px-4 py-3.5 font-medium">Rooms</th><th className="px-4 py-3.5 font-medium">Status</th><th className="px-5 py-3.5 text-right font-medium">Actions</th></tr></thead><tbody>{filtered.map(p=><tr key={p.id} className="border-t border-slate-100 dark:border-slate-800"><td className="px-5 py-4"><div className="flex items-center gap-3"><div className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-blue-50 text-blue-900 dark:bg-blue-950 dark:text-blue-200">{imageUrls[p.id]?<img src={imageUrls[p.id]} alt="" className="size-full object-cover"/>:<Building2 size={19}/>}</div><div><button onClick={()=>view(p)} className="font-semibold text-slate-800 hover:text-blue-800 dark:text-slate-100 dark:hover:text-blue-300">{p.name}</button><p className="max-w-56 truncate text-xs text-slate-400">{p.region||'Ghana'}{p.floors?` · ${p.floors} floors`:''}</p></div></div></td><td className="px-4 py-4 text-slate-600 dark:text-slate-300"><span className="inline-flex items-center gap-1.5"><MapPin size={14} className="text-slate-400"/>{p.location}</span></td><td className="px-4 py-4 text-slate-600 dark:text-slate-300">{typeLabel[p.property_type]||p.property_type}</td><td className="px-4 py-4 text-slate-600 dark:text-slate-300">{roomCounts[p.id]||0}</td><td className="px-4 py-4"><Pill tone={p.archived_at?'slate':'green'}>{p.archived_at?'Archived':'Active'}</Pill></td><td className="px-5 py-4"><div className="flex justify-end gap-1"><button onClick={()=>view(p)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="View details"><Eye size={16}/></button><button onClick={()=>{setEditing(p);setFormOpen(true)}} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Edit property"><Pencil size={16}/></button><button onClick={()=>archive(p)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title={p.archived_at?'Restore property':'Archive property'}><Archive size={16}/></button><button onClick={()=>deleteProperty(p)} disabled={busy} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:hover:bg-rose-950/40" title="Delete property and its photos"><Trash2 size={16}/></button></div></td></tr>)}</tbody></table></div></div>}
    {formOpen&&<Modal title={editing?'Edit property':'Add a property'} description="Enter the property details. All amounts for rooms are managed separately." onClose={()=>{setFormOpen(false);setEditing(null);if(searchParams.has('new'))setSearchParams({})}} wide><form onSubmit={save} className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><Field label="Property name" required><Input name="name" required defaultValue={editing?.name||''} placeholder="e.g. East Legon Apartments"/></Field><Field label="Location / town" required><Input name="location" required defaultValue={editing?.location||''} placeholder="e.g. East Legon, Accra"/></Field><Field label="Region"><Input name="region" defaultValue={editing?.region||''} placeholder="e.g. Greater Accra"/></Field><Field label="Property type"><Select name="property_type" defaultValue={editing?.property_type||'residential'}><option value="residential">Residential</option><option value="commercial">Commercial</option><option value="mixed_use">Mixed use</option><option value="other">Other</option></Select></Field><Field label="Number of floors"><Input name="floors" type="number" min="1" step="1" defaultValue={editing?.floors||''} placeholder="Optional"/></Field><Field label="Property photos"><Input name="images" type="file" accept="image/*" multiple/><span className="mt-1 block text-xs font-normal text-slate-400">Stored privately in your RentEase Supabase storage.</span></Field></div><Field label="Description"><Textarea name="description" defaultValue={editing?.description||''} placeholder="Add helpful details about the property"/></Field>{editing?.image_paths?.length>0&&<p className="text-xs text-slate-500">{editing.image_paths.length} saved photo(s); newly selected images will be added.</p>}<div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800"><SecondaryButton type="button" onClick={()=>{setFormOpen(false);setEditing(null);if(searchParams.has('new'))setSearchParams({})}}>Cancel</SecondaryButton><PrimaryButton type="submit" loading={busy}><UploadCloud size={16}/>{editing?'Save changes':'Save property'}</PrimaryButton></div></form></Modal>}
    {selected&&<Modal title={selected.name} description={`${selected.location}${selected.region?`, ${selected.region}`:''}`} onClose={()=>setSelected(null)} wide><div className="space-y-5">{selected.description&&<p className="text-sm leading-6 text-slate-600 dark:text-slate-300">{selected.description}</p>}<div className="flex gap-3 text-sm text-slate-500"><Pill>{typeLabel[selected.property_type]||selected.property_type}</Pill><span>{selected.floors||'—'} floors</span><span>{(selected.rooms||[]).length} rooms</span></div><div><h3 className="mb-3 font-semibold text-slate-800 dark:text-slate-100">Rooms in this property</h3>{selected.rooms===null?<p className="text-sm text-slate-400">Loading rooms…</p>:selected.rooms.length?<div className="divide-y divide-slate-100 dark:divide-slate-800">{selected.rooms.map(r=><div key={r.id} className="flex items-center justify-between py-3 text-sm"><span className="font-medium text-slate-700 dark:text-slate-200">Room {r.room_number}</span><span className="flex items-center gap-3 text-slate-500"><span>{Number(r.annual_rent).toLocaleString('en-GH',{style:'currency',currency:'GHS'})}/year</span><Pill tone={r.status==='occupied'?'blue':r.status==='vacant'?'green':'amber'}>{r.status.replace('_',' ')}</Pill></span></div>)}</div>:<p className="text-sm text-slate-500">No rooms have been added to this property yet.</p>}</div></div></Modal>}
  </div>
}
