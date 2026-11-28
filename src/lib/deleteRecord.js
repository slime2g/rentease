import { supabase } from './supabase.js'

const labels={
  rooms:'room(s)',tenants:'tenant profile(s)',tenancies:'tenancy record(s)',rent_periods:'rent-period record(s)',
  payments:'payment(s)',agreements:'agreement file(s)',maintenance:'maintenance record(s)',expenses:'expense record(s)',
  notification_logs:'notification log(s)',activity_logs:'activity log(s)',
}
const buckets={property_images:'property-images',tenant_files:'tenant-files',agreements:'agreements',expense_receipts:'expense-receipts'}

export async function deleteRecordAndRelated(entityType,id,name){
  const {data:preview,error:previewError}=await supabase.rpc('delete_rentease_record',{p_entity_type:entityType,p_entity_id:id,p_delete:false})
  if(previewError)throw previewError
  const counts=preview?.counts||{},files=preview?.files||{}
  const rootLabel=entityType==='property'?'property':entityType==='room'?'room':'tenant profile'
  const related=Object.entries(labels).filter(([key])=>Number(counts[key])>0).map(([key,label])=>`${counts[key]} ${label}`)
  const money=[['payment_total','received payments'],['rent_due_total','scheduled rent'],['expense_total','expenses'],['maintenance_cost_total','maintenance costs']]
    .filter(([key])=>Number(counts[key])>0)
    .map(([key,label])=>`${new Intl.NumberFormat('en-GH',{style:'currency',currency:'GHS'}).format(Number(counts[key]))} ${label}`)
  const storedFiles=Object.entries(buckets).reduce((sum,[key])=>sum+(files[key]||[]).length,0)
  const details=[`1 ${rootLabel}`,...related,...money,...(storedFiles?[`${storedFiles} stored file(s)`]:[])].join('\n• ')
  const warning=entityType==='tenant'?'\n\nAny rooms with no remaining active tenancy will be marked vacant.':''
  if(!window.confirm(`Permanently delete ${name} and all related records?\n\nThis will remove:\n• ${details}${warning}\n\nThis cannot be undone and deleted payment/expense history will no longer appear in accounting reports.`))return {deleted:false}

  const {data:result,error:deleteError}=await supabase.rpc('delete_rentease_record',{p_entity_type:entityType,p_entity_id:id,p_delete:true})
  if(deleteError)throw deleteError
  const paths=result?.files||files
  const cleanupResults=await Promise.all(Object.entries(buckets).map(async([key,bucket])=>{
    const items=paths[key]||[]
    if(!items.length)return null
    const {error}=await supabase.storage.from(bucket).remove(items)
    return error
  }))
  return {deleted:true,cleanupError:cleanupResults.find(Boolean)||null,counts:result?.counts||counts}
}
