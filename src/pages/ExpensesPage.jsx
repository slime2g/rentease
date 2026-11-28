import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, FileText, Pencil, Plus, Receipt, Search, UploadCloud } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { supabase } from '../lib/supabase.js'
import { EmptyState, Field, formatGhs, Input, Modal, Notice, PageHeading, PrimaryButton, SecondaryButton, Select, Textarea } from '../components/CrudUI.jsx'

const categories={electricity:'Electricity',water:'Water',plumbing:'Plumbing',painting:'Painting',security:'Security',repairs:'Repairs',other:'Other'}
const today=()=>new Date().toISOString().slice(0,10)
const dateLabel=value=>value?format(parseISO(value),'d MMM yyyy'):'—'
const MAX_FILE_SIZE=15*1024*1024

export default function ExpensesPage(){
  const [items,setItems]=useState([]),[properties,setProperties]=useState([])
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const [search,setSearch]=useState(''),[propertyFilter,setPropertyFilter]=useState(''),[categoryFilter,setCategoryFilter]=useState(''),[dateFrom,setDateFrom]=useState(''),[dateTo,setDateTo]=useState('')
  const [formOpen,setFormOpen]=useState(false),[editing,setEditing]=useState(null)
  const load=useCallback(async()=>{
    if(!supabase){setLoading(false);setError('Supabase is not configured.');return}
    setLoading(true);setError('')
    const [expenseRows,propertyRows]=await Promise.all([
      supabase.from('expenses').select('id,property_id,category,amount,expense_date,description,receipt_path,created_at,properties(name,location)').order('expense_date',{ascending:false}),
      supabase.from('properties').select('id,name,location').order('name'),
    ])
    if(expenseRows.error||propertyRows.error){setError((expenseRows.error||propertyRows.error).message);setLoading(false);return}
    setItems(expenseRows.data||[]);setProperties(propertyRows.data||[]);setLoading(false)
  },[])
  useEffect(()=>{load()},[load])
  const filtered=useMemo(()=>items.filter(item=>{
    if(propertyFilter&&item.property_id!==propertyFilter)return false
    if(categoryFilter&&item.category!==categoryFilter)return false
    if(dateFrom&&item.expense_date<dateFrom)return false
    if(dateTo&&item.expense_date>dateTo)return false
    const q=search.trim().toLowerCase()
    return !q||[item.description,item.properties?.name,item.properties?.location,categories[item.category]].some(x=>x?.toLowerCase().includes(q))
  }),[items,propertyFilter,categoryFilter,dateFrom,dateTo,search])
  const total=items.reduce((sum,x)=>sum+Number(x.amount||0),0)
  const thisYear=items.filter(x=>x.expense_date?.startsWith(String(new Date().getFullYear()))).reduce((sum,x)=>sum+Number(x.amount||0),0)
  const receipts=items.filter(x=>x.receipt_path).length

  async function save(event){event.preventDefault();setError('');setNotice('');setBusy(true);let uploadedPath=''
    try{
      const form=new FormData(event.currentTarget),file=form.get('receipt')
      const payload={property_id:String(form.get('property_id')),category:String(form.get('category')),amount:Number(form.get('amount')),expense_date:String(form.get('expense_date')||today()),description:String(form.get('description')||'').trim()||null}
      if(!payload.property_id)throw new Error('Choose a property for this expense.')
      if(!Number.isFinite(payload.amount)||payload.amount<=0)throw new Error('Enter an expense amount greater than zero.')
      if(file instanceof File&&file.size>0){
        if(file.size>MAX_FILE_SIZE)throw new Error('Receipt files must be smaller than 15 MB.')
        if(!/^application\/pdf$|^image\/(jpeg|png|webp)$/.test(file.type))throw new Error('Upload a PDF, JPG, PNG or WebP receipt.')
        const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,'_')
        uploadedPath=`${payload.property_id}/${crypto.randomUUID()}-${safeName}`
        const {error:uploadError}=await supabase.storage.from('expense-receipts').upload(uploadedPath,file,{upsert:false,contentType:file.type})
        if(uploadError)throw uploadError
        payload.receipt_path=uploadedPath
      }
      const result=editing?await supabase.from('expenses').update(payload).eq('id',editing.id):await supabase.from('expenses').insert(payload)
      if(result.error)throw result.error
      if(editing&&uploadedPath&&editing.receipt_path)await supabase.storage.from('expense-receipts').remove([editing.receipt_path])
      setFormOpen(false);setEditing(null);setNotice(editing?'Expense updated.':'Expense recorded.');await load()
    }catch(e){if(uploadedPath)await supabase.storage.from('expense-receipts').remove([uploadedPath]);setError(e.message||'Could not save the expense.')}
    finally{setBusy(false)}
  }
  async function openReceipt(item){if(!item.receipt_path)return;const {data,error:e}=await supabase.storage.from('expense-receipts').createSignedUrl(item.receipt_path,60);if(e)setError(e.message);else window.open(data.signedUrl,'_blank','noopener,noreferrer')}

  return <div>
    <PageHeading eyebrow="Property finances" title="Expenses" description="Record property costs and keep receipts in private storage." action={<PrimaryButton onClick={()=>{setEditing(null);setFormOpen(true)}}><Plus size={17}/>Add expense</PrimaryButton>}/>
    {error&&<div className="mb-5"><Notice>{error}</Notice></div>}{notice&&<div className="mb-5"><Notice tone="success">{notice}</Notice></div>}
    <div className="mb-5 grid gap-4 sm:grid-cols-3"><Summary label="Total recorded expenses" value={formatGhs(total)} icon={Receipt}/><Summary label={`${new Date().getFullYear()} expenses`} value={formatGhs(thisYear)} icon={Receipt}/><Summary label="Receipts attached" value={receipts} icon={FileText}/></div>
    <div className="mb-4 grid gap-3 xl:grid-cols-[minmax(220px,1fr)_190px_190px_170px_170px]"><label className="relative"><Search size={17} className="absolute left-3 top-3.5 text-slate-400"/><input className="form-input pl-10" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search description or property"/></label><select className="form-input" value={propertyFilter} onChange={e=>setPropertyFilter(e.target.value)}><option value="">All properties</option>{properties.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><select className="form-input" value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="">All categories</option>{Object.entries(categories).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select><input aria-label="From date" title="From date" type="date" className="form-input" value={dateFrom} onChange={e=>setDateFrom(e.target.value)}/><input aria-label="To date" title="To date" type="date" className="form-input" value={dateTo} onChange={e=>setDateTo(e.target.value)}/></div>
    {loading?<div className="py-16 text-center text-sm text-slate-500">Loading expenses…</div>:filtered.length===0?<EmptyState title={items.length?'No matching expenses':'No expenses recorded'} description={items.length?'Adjust your filters and try again.':'Record utility bills, repairs and other property costs here.'} action={!items.length&&<PrimaryButton onClick={()=>setFormOpen(true)}><Plus size={16}/>Add expense</PrimaryButton>}/>:<div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="overflow-x-auto"><table className="w-full min-w-[820px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400"><tr><th className="px-5 py-3.5 font-medium">Expense</th><th className="px-4 py-3.5 font-medium">Property</th><th className="px-4 py-3.5 font-medium">Category</th><th className="px-4 py-3.5 font-medium">Date</th><th className="px-4 py-3.5 font-medium">Amount</th><th className="px-4 py-3.5 font-medium">Receipt</th><th className="px-5 py-3.5 text-right font-medium">Action</th></tr></thead><tbody>{filtered.map(item=><tr key={item.id} className="border-t border-slate-100 dark:border-slate-800"><td className="max-w-64 px-5 py-4"><p className="truncate font-semibold text-slate-800 dark:text-slate-100">{item.description||categories[item.category]}</p></td><td className="px-4 py-4"><p className="font-medium text-slate-700 dark:text-slate-200">{item.properties?.name||'Property'}</p><p className="text-xs text-slate-400">{item.properties?.location}</p></td><td className="px-4 py-4 text-slate-600 dark:text-slate-300">{categories[item.category]||item.category}</td><td className="px-4 py-4 text-slate-600 dark:text-slate-300">{dateLabel(item.expense_date)}</td><td className="px-4 py-4 font-semibold text-slate-800 dark:text-slate-100">{formatGhs(item.amount)}</td><td className="px-4 py-4">{item.receipt_path?<button onClick={()=>openReceipt(item)} className="inline-flex items-center gap-1.5 text-blue-800 hover:underline dark:text-blue-300"><Download size={15}/>View</button>:<span className="text-xs text-slate-400">None</span>}</td><td className="px-5 py-4 text-right"><button title="Edit expense" onClick={()=>{setEditing(item);setFormOpen(true)}} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><Pencil size={16}/></button></td></tr>)}</tbody></table></div><div className="border-t border-slate-100 px-5 py-3 text-right text-xs text-slate-500 dark:border-slate-800">Filtered total: <strong className="text-slate-800 dark:text-slate-200">{formatGhs(filtered.reduce((sum,x)=>sum+Number(x.amount||0),0))}</strong></div></div>}
    {formOpen&&<Modal title={editing?'Edit expense':'Record an expense'} description="Choose the property and category, then attach a receipt if you have one." onClose={()=>{setFormOpen(false);setEditing(null)}}><form onSubmit={save} className="space-y-4"><Field label="Property" required><Select name="property_id" required defaultValue={editing?.property_id||''}><option value="" disabled>Choose a property</option>{properties.map(p=><option key={p.id} value={p.id}>{p.name} · {p.location}</option>)}</Select></Field><div className="grid gap-4 sm:grid-cols-2"><Field label="Category" required><Select name="category" required defaultValue={editing?.category||'repairs'}>{Object.entries(categories).map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select></Field><Field label="Amount (GHS)" required><Input name="amount" type="number" min="0.01" step="0.01" required defaultValue={editing?.amount||''}/></Field><Field label="Expense date" required><Input name="expense_date" type="date" required defaultValue={editing?.expense_date||today()}/></Field><Field label="Receipt (PDF, JPG, PNG or WebP)"><Input name="receipt" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"/><span className="mt-1 block text-xs font-normal text-slate-400">Private storage; maximum 15 MB.{editing?.receipt_path?' Existing receipt is retained unless a replacement is uploaded.':''}</span></Field></div><Field label="Description"><Textarea name="description" defaultValue={editing?.description||''} placeholder="Add a note about this cost"/></Field><div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800"><SecondaryButton type="button" onClick={()=>{setFormOpen(false);setEditing(null)}}>Cancel</SecondaryButton><PrimaryButton type="submit" loading={busy}><UploadCloud size={16}/>{editing?'Save changes':'Save expense'}</PrimaryButton></div></form></Modal>}
  </div>
}
function Summary({label,value,icon:Icon}){return <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"><span className="grid size-10 place-items-center rounded-xl bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-300"><Icon size={19}/></span><div><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{value}</p></div></div>}
