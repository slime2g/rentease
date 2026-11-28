import { supabase } from './supabase.js'

const labels={
  rooms:'room(s)',tenants:'tenant profile(s)',tenancies:'tenancy record(s)',rent_periods:'rent-period record(s)',
  payments:'payment(s)',agreements:'agreement file(s)',maintenance:'maintenance record(s)',expenses:'expense record(s)',
  notification_logs:'notification log(s)',activity_logs:'activity log(s)',
}
const buckets={property_images:'property-images',tenant_files:'tenant-files',agreements:'agreements',expense_receipts:'expense-receipts'}

export async function deleteRecordAndRelated(entityType,id,name){
  const {data:preview,error:previewError}=await supabase.rpc('archive_rentease_record',{p_entity_type:entityType,p_entity_id:id,p_archive:false})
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
  if(!window.confirm(`Move ${name} and its related records to Trash?\n\nThis will remove from active records:\n• ${details}${warning}\n\nYou can restore this record and its history from Trash. Stored files are kept until you permanently delete the trash item.`))return {deleted:false}

  const {data:result,error:deleteError}=await supabase.rpc('archive_rentease_record',{p_entity_type:entityType,p_entity_id:id,p_archive:true})
  if(deleteError)throw deleteError
  return {deleted:true,counts:result?.counts||counts,trashId:result?.id}
}

export async function removeTrashedFiles(files={}){
  const results=await Promise.all(Object.entries(buckets).map(async([key,bucket])=>{
    const paths=files[key]||[]
    if(!paths.length)return null
    const {error}=await supabase.storage.from(bucket).remove(paths)
    return error
  }))
  return results.find(Boolean)||null
}
