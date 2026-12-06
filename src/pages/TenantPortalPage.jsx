import { useCallback, useEffect, useMemo, useState } from 'react'
import { Building2, CalendarDays, CircleDollarSign, Download, FileCheck2, FileText, LogOut, Send } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.jsx'
import { supabase } from '../lib/supabase.js'
import { EmptyState, Field, formatGhs, Notice, Textarea } from '../components/CrudUI.jsx'

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Accra', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const dateLabel = value => value ? format(parseISO(value), 'd MMM yyyy') : '—'

function remaining(period) {
  const paid = (period.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
  return period.status === 'waived' ? 0 : Math.max(0, Number(period.amount_due || 0) - paid)
}

export default function TenantPortalPage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [tenancy, setTenancy] = useState(null)
  const [periods, setPeriods] = useState([])
  const [requests, setRequests] = useState([])
  const [agreements, setAgreements] = useState([])
  const [description, setDescription] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    if (!supabase || !profile?.tenant_id) { setLoading(false); setError('Your tenant portal is not linked to a tenant profile. Contact your landlord.'); return }
    setLoading(true)
    setError('')
    const [tenancyResult, periodResult, requestResult, agreementResult] = await Promise.all([
      supabase.from('tenancies').select('id,status,start_date,end_date,annual_rent,rooms(id,room_number,properties(id,name,location))').eq('tenant_id', profile.tenant_id).eq('status', 'active').maybeSingle(),
      supabase.from('rent_periods').select('id,tenancy_id,period_start,period_end,due_date,amount_due,status,payments(id,amount,payment_date,method,receipt_number)').order('due_date', { ascending: false }),
      supabase.from('maintenance').select('id,issue_description,date_reported,status,completion_date,rooms(room_number,properties(name))').not('tenant_id', 'is', null).order('date_reported', { ascending: false }),
      supabase.from('agreements').select('id,title,file_path,starts_on,expires_on,created_at,tenancies(rooms(room_number,properties(name)))').order('starts_on', { ascending: false, nullsFirst: false }),
    ])
    const failed = tenancyResult.error || periodResult.error || requestResult.error || agreementResult.error
    if (failed) { setError(failed.message); setLoading(false); return }
    setTenancy(tenancyResult.data || null)
    setPeriods(periodResult.data || [])
    setRequests(requestResult.data || [])
    setAgreements(agreementResult.data || [])
    setLoading(false)
  }, [profile?.tenant_id])

  useEffect(() => { load() }, [load])

  const balances = useMemo(() => periods.map(period => ({ ...period, balance: remaining(period) })).filter(period => period.balance > 0), [periods])
  const payments = useMemo(() => periods.flatMap(period => (period.payments || []).map(payment => ({ ...payment, due_date: period.due_date }))).sort((a, b) => (b.payment_date || '').localeCompare(a.payment_date || '')).slice(0, 10), [periods])
  const outstanding = balances.reduce((sum, period) => sum + period.balance, 0)
  const nextDue = [...balances].sort((a, b) => a.due_date.localeCompare(b.due_date))[0]

  async function signOut() {
    await supabase?.auth.signOut()
    navigate('/login', { replace: true })
  }

  async function submitRequest(event) {
    event.preventDefault()
    if (!tenancy) { setError('A current tenancy is required to submit a maintenance request.'); return }
    const issue = description.trim()
    if (issue.length < 8) { setError('Please describe the maintenance issue in at least 8 characters.'); return }
    setBusy(true); setError(''); setNotice('')
    const { error: insertError } = await supabase.rpc('submit_tenant_maintenance_request', {
      p_tenancy_id: tenancy.id,
      p_issue_description: issue,
    })
    setBusy(false)
    if (insertError) { setError(insertError.message); return }
    setDescription('')
    setNotice('Your maintenance request was sent to the landlord.')
    await load()
  }

  async function openAgreement(agreement, download = false) {
    setError('')
    const { data, error: fileError } = await supabase.storage.from('agreements').createSignedUrl(
      agreement.file_path,
      60,
      download ? { download: true } : undefined,
    )
    if (fileError) { setError(fileError.message); return }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  const property = tenancy?.rooms?.properties

  return <main className="min-h-screen bg-slate-50 dark:bg-slate-950">
    <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-8">
        <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-blue-900 text-white"><Building2 size={20}/></span><div><p className="font-semibold text-slate-900 dark:text-white">RentEase</p><p className="text-xs text-slate-500">Tenant portal</p></div></div>
        <button onClick={signOut} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"><LogOut size={16}/>Sign out</button>
      </div>
    </header>
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8">
      <div><p className="text-sm font-medium text-blue-800 dark:text-blue-300">Your rental account</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-white">Welcome, {profile?.full_name || 'Tenant'}</h1><p className="mt-2 text-sm text-slate-500 dark:text-slate-400">View your rent information, payment history, and maintenance requests.</p></div>
      {error&&<Notice>{error}</Notice>}{notice&&<Notice tone="success">{notice}</Notice>}
      {loading?<div className="py-16 text-center text-sm text-slate-500">Loading your account…</div>:<>
        <div className="grid gap-4 sm:grid-cols-3">
          <Summary icon={CircleDollarSign} label="Outstanding rent" value={formatGhs(outstanding)} detail={`${balances.length} unpaid rent period${balances.length===1?'':'s'}`}/>
          <Summary icon={CalendarDays} label={nextDue&&nextDue.due_date<today()?'Oldest overdue':'Next due date'} value={nextDue?dateLabel(nextDue.due_date):'None due'} detail={nextDue?`${formatGhs(nextDue.balance)} outstanding`:'No unpaid period is currently due'}/>
          <Summary icon={Building2} label="Current room" value={tenancy?`${property?.name||'Property'} · ${tenancy.rooms?.room_number||'Room'}`:'No active tenancy'} detail={tenancy?property?.location||'Current tenancy':'Contact your landlord for assistance'}/>
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="My tenancy agreements" subtitle="Privately view or download agreement documents shared for your tenancy">
            {agreements.length ? <div className="space-y-3">{agreements.map(agreement => {
              const room = agreement.tenancies?.rooms
              const propertyName = room?.properties?.name
              return <article key={agreement.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-4 dark:border-slate-800">
                <div className="flex min-w-0 items-start gap-3"><span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-300"><FileCheck2 size={17}/></span><div className="min-w-0"><p className="truncate font-medium text-slate-800 dark:text-slate-100">{agreement.title}</p><p className="mt-1 text-xs text-slate-500">{propertyName ? `${propertyName} · ` : ''}Room {room?.room_number || '—'}</p><p className="mt-1 text-xs text-slate-500">{dateLabel(agreement.starts_on)}{agreement.expires_on ? ` – ${dateLabel(agreement.expires_on)}` : ''}</p></div></div>
                <div className="flex shrink-0 gap-1"><button type="button" onClick={() => openAgreement(agreement)} aria-label={`View ${agreement.title}`} title="View agreement" className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"><FileText size={15}/>View</button><button type="button" onClick={() => openAgreement(agreement, true)} aria-label={`Download ${agreement.title}`} title="Download agreement" className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"><Download size={15}/></button></div>
              </article>
            })}</div> : <EmptyState title="No agreements available" description="Your landlord has not shared an agreement for your tenancy yet."/>}
          </Panel>
          <Panel title="Rent and payment history" subtitle="Your rent periods and recorded payments">
            {periods.length?<div className="space-y-3">{periods.slice(0,8).map(period=><div key={period.id} className="rounded-xl border border-slate-100 p-4 dark:border-slate-800"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-medium text-slate-800 dark:text-slate-100">Due {dateLabel(period.due_date)}</p><p className="mt-1 text-xs text-slate-500">Period {dateLabel(period.period_start)} – {dateLabel(period.period_end)}</p></div><div className="text-right"><p className="font-semibold text-slate-800 dark:text-slate-100">{formatGhs(period.balance)}</p><p className="text-xs text-slate-500">remaining of {formatGhs(period.amount_due)}</p></div></div>{period.payments?.length>0&&<div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">{period.payments.map(payment=><div key={payment.id} className="flex flex-wrap justify-between gap-2 py-1 text-xs text-slate-500"><span>Payment {payment.receipt_number?`· ${payment.receipt_number}`:''}</span><span>{formatGhs(payment.amount)} · {dateLabel(payment.payment_date)}</span></div>)}</div>}</div>)}</div>:<EmptyState title="No rent periods yet" description="Your landlord has not added a rent period to your account."/>}
          </Panel>
          <Panel title="Maintenance requests" subtitle="Report a repair issue to your landlord">
            {tenancy?<form onSubmit={submitRequest} className="mb-5 space-y-3"><Field label="Describe the issue"><Textarea required minLength={8} maxLength={2000} value={description} onChange={event=>setDescription(event.target.value)} placeholder="For example: the kitchen tap is leaking."/></Field><div className="flex justify-end"><button disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-blue-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60"><Send size={15}/>{busy?'Sending…':'Submit request'}</button></div></form>:<p className="mb-5 rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">You need an active tenancy to submit a request.</p>}
            {requests.length?<div className="space-y-2">{requests.map(request=><div key={request.id} className="rounded-xl border border-slate-100 p-3 dark:border-slate-800"><div className="flex items-start justify-between gap-3"><p className="text-sm font-medium text-slate-800 dark:text-slate-100">{request.issue_description}</p><span className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${request.status==='completed'?'bg-emerald-50 text-emerald-700':request.status==='in_progress'?'bg-blue-50 text-blue-700':'bg-amber-50 text-amber-700'}`}>{request.status.replace('_',' ')}</span></div><p className="mt-1 text-xs text-slate-500">{request.rooms?.properties?.name} · Room {request.rooms?.room_number} · Reported {dateLabel(request.date_reported)}</p></div>)}</div>:<EmptyState title="No maintenance requests" description="Requests you submit will appear here."/>}
          </Panel>
        </div>
        {payments.length>0&&<Panel title="Recent payments" subtitle="Latest payments recorded by your landlord"><div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm"><thead><tr className="border-b border-slate-100 text-xs text-slate-400 dark:border-slate-800"><th className="pb-3 font-medium">Date</th><th className="pb-3 font-medium">Receipt</th><th className="pb-3 font-medium">Method</th><th className="pb-3 text-right font-medium">Amount</th></tr></thead><tbody>{payments.map((payment,index)=><tr key={payment.id||index} className="border-b border-slate-50 last:border-0 dark:border-slate-800"><td className="py-3 text-slate-600 dark:text-slate-300">{dateLabel(payment.payment_date)}</td><td className="py-3 text-slate-600 dark:text-slate-300">{payment.receipt_number||'—'}</td><td className="py-3 capitalize text-slate-500">{String(payment.method||'').replaceAll('_',' ')}</td><td className="py-3 text-right font-semibold text-slate-800 dark:text-slate-100">{formatGhs(payment.amount)}</td></tr>)}</tbody></table></div></Panel>}
      </>}
      <p className="text-center text-xs text-slate-400">Need help? Contact your landlord directly.</p>
    </div>
  </main>
}

function Summary({icon:Icon,label,value,detail}){return <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="flex items-start justify-between gap-3"><div><p className="text-sm text-slate-500 dark:text-slate-400">{label}</p><p className="mt-2 break-words text-xl font-semibold text-slate-900 dark:text-white">{value}</p></div><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-300"><Icon size={19}/></span></div><p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{detail}</p></article>}
function Panel({title,subtitle,children}){return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"><div className="mb-5"><h2 className="font-semibold text-slate-900 dark:text-white">{title}</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p></div>{children}</section>}
