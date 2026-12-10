import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const MAX_ATTEMPTS = 5
const DAY_MS = 24 * 60 * 60 * 1000

type AnyRow = Record<string, any>
type Target = { date: string; kind: 'rent' | 'agreement'; record: AnyRow; tenancy: AnyRow; tenantName: string; room: string; property: string; annualRent: number; balance: number; dueDate?: string; periodEnd?: string; periodId?: string; agreementId?: string; title?: string }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
const todayAccra = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Accra', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const dateOffset = (date: string, days: number) => {
  const [year, month, day] = date.split('-').map(Number)
  const value = new Date(Date.UTC(year, month - 1, day + days))
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`
}
const money = (amount: number) => new Intl.NumberFormat('en-GH', { style: 'currency', currency: 'GHS', maximumFractionDigits: 2 }).format(amount)
const prettyDate = (date: string) => new Intl.DateTimeFormat('en-GH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Accra' }).format(new Date(`${date}T12:00:00Z`))
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)

function supabaseAdmin() {
  const url = Deno.env.get('SUPABASE_URL')
  const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}')
  const key = secretKeys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) throw new Error('Supabase function credentials are not configured.')
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
}

async function fetchAll(build: (from: number, to: number) => PromiseLike<{ data: AnyRow[] | null; error: { message: string } | null }>) {
  const rows: AnyRow[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999)
    if (error) throw new Error(error.message)
    rows.push(...(data || []))
    if (!data || data.length < 1000) return rows
  }
}

function targetForRentPeriod(period: AnyRow): Target {
  const tenancy = period.tenancies || {}
  const room = tenancy.rooms || {}
  const property = room.properties || {}
  const payments = period.payments || []
  const paid = payments.reduce((sum: number, payment: AnyRow) => sum + Number(payment.amount || 0), 0)
  return {
    date: '', kind: 'rent', record: period, tenancy, tenantName: tenancy.tenants?.full_name || 'Tenant',
    room: room.room_number || '—', property: property.name || 'Property', annualRent: Number(tenancy.annual_rent || period.amount_due || 0), balance: Math.max(0, Number(period.amount_due || 0) - paid),
    dueDate: period.due_date, periodEnd: period.period_end, periodId: period.id,
  }
}

function targetForAgreement(agreement: AnyRow): Target {
  const tenancy = agreement.tenancies || {}
  const room = tenancy.rooms || {}
  return {
    date: '', kind: 'agreement', record: agreement, tenancy, tenantName: tenancy.tenants?.full_name || 'Tenant',
    room: room.room_number || '—', property: room.properties?.name || 'Property', annualRent: Number(tenancy.annual_rent || 0), balance: 0,
    periodEnd: agreement.expires_on, agreementId: agreement.id, title: agreement.title,
  }
}

function eventDate(target: Target, config: AnyRow) {
  const offset = Number(config.days_offset || 0)
  if (config.event === 'rent_expiry') return dateOffset(target.periodEnd!, -offset)
  if (config.event === 'rent_due') return dateOffset(target.dueDate!, offset)
  if (config.event === 'overdue') return dateOffset(target.dueDate!, offset)
  if (config.event === 'agreement_expiry') return dateOffset(target.periodEnd!, -offset)
  return ''
}

function messageFor(target: Target, config: AnyRow | null, manual = false) {
  if (manual) return `RentEase reminder: ${target.tenantName} · Room ${target.room} at ${target.property}. Outstanding rent balance: ${money(target.balance)}. Rent due date: ${prettyDate(target.dueDate || target.periodEnd!)}. Please follow up.`
  const days = Number(config?.days_offset || 0)
  if (config?.event === 'rent_expiry') return `RentEase Alert: ${target.tenantName}'s rent for Room ${target.room} at ${target.property} expires ${days ? `in ${days} day${days === 1 ? '' : 's'}` : 'today'}. Annual rent: ${money(target.annualRent)}. Expiry date: ${prettyDate(target.periodEnd!)}. Please follow up.`
  if (config?.event === 'rent_due') return `RentEase Alert: ${target.tenantName}'s rent for Room ${target.room} at ${target.property} is due today. Amount outstanding: ${money(target.balance)}. Due date: ${prettyDate(target.dueDate!)}. Please follow up.`
  if (config?.event === 'overdue') return `RentEase Alert: ${target.tenantName}'s rent for Room ${target.room} at ${target.property} is ${days} days overdue. Outstanding: ${money(target.balance)}. Due date: ${prettyDate(target.dueDate!)}. Please follow up.`
  return `RentEase Alert: The tenancy agreement${target.title ? ` “${target.title}”` : ''} for ${target.tenantName}, Room ${target.room} at ${target.property}, expires ${days ? `in ${days} day${days === 1 ? '' : 's'}` : 'today'}. Expiry date: ${prettyDate(target.periodEnd!)}. Please follow up.`
}

function tenantEmailMessage(target: Target, config: AnyRow | null, manual = false) {
  const greeting = `Hello ${target.tenantName},`
  if (manual) return `${greeting}\n\nThis is a reminder that your rent for Room ${target.room} at ${target.property} has an outstanding balance of ${money(target.balance)}. The due date is ${prettyDate(target.dueDate || target.periodEnd!)}. Please contact your landlord if you have already paid or have questions.`
  const days = Number(config?.days_offset || 0)
  if (config?.event === 'rent_expiry') return `${greeting}\n\nYour rent for Room ${target.room} at ${target.property} expires ${days ? `in ${days} day${days === 1 ? '' : 's'}` : 'today'} (${prettyDate(target.periodEnd!)}). The annual rent is ${money(target.annualRent)}. Please contact your landlord to discuss renewal.`
  if (config?.event === 'rent_due') return `${greeting}\n\nYour rent for Room ${target.room} at ${target.property} is due today. The outstanding balance is ${money(target.balance)}. Please contact your landlord if you have already paid or need assistance.`
  if (config?.event === 'overdue') return `${greeting}\n\nYour rent for Room ${target.room} at ${target.property} is ${days} days overdue. The outstanding balance is ${money(target.balance)}. Please contact your landlord if you have already paid or need to discuss this.`
  return `${greeting}\n\nYour tenancy agreement${target.title ? ` “${target.title}”` : ''} for Room ${target.room} at ${target.property} expires ${days ? `in ${days} day${days === 1 ? '' : 's'}` : 'today'} (${prettyDate(target.periodEnd!)}). Please contact your landlord to discuss renewal.`
}

function emailSubject(target: Target, config: AnyRow | null, manual = false) {
  if (manual) return 'Rent payment reminder'
  if (config?.event === 'rent_expiry') return 'Rent expiry reminder'
  if (config?.event === 'rent_due') return 'Rent payment due today'
  if (config?.event === 'overdue') return 'Rent payment overdue'
  if (config?.event === 'agreement_expiry') return `Tenancy agreement expiry reminder${target.title ? `: ${target.title}` : ''}`
  return 'RentEase reminder'
}

function normalizeGhanaPhone(phone: string) {
  let value = phone.replace(/[\s()-]/g, '')
  if (value.startsWith('+')) value = value.slice(1)
  if (value.startsWith('0')) value = `233${value.slice(1)}`
  if (!/^233\d{9}$/.test(value)) throw new Error('Administrator phone must be a Ghana number, such as 0241234567 or +233241234567.')
  return value
}

async function sendViaProvider(channel: string, recipient: string, text: string, subject = 'RentEase rent reminder', bcc = '') {
  if (channel === 'email') {
    const provider = (Deno.env.get('EMAIL_PROVIDER') || 'resend').toLowerCase()
    if (provider === 'google_apps_script') {
      const url = Deno.env.get('GOOGLE_APPS_SCRIPT_URL')
      const token = Deno.env.get('GOOGLE_APPS_SCRIPT_TOKEN')
      if (!url || !token) throw new Error('Gmail sending is not configured. Add GOOGLE_APPS_SCRIPT_URL and GOOGLE_APPS_SCRIPT_TOKEN to Supabase Edge Function secrets.')
      const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, to: recipient, bcc, subject, text }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || body.success !== true) throw new Error(body.error || `Google Apps Script returned HTTP ${response.status}. Check that the web app is deployed for anonymous access.`)
      return String(body.reference || 'google-apps-script')
    }
    if (provider !== 'resend') throw new Error('EMAIL_PROVIDER must be resend or google_apps_script.')
    const apiKey = Deno.env.get('RESEND_API_KEY')
    const from = Deno.env.get('RESEND_FROM_EMAIL')
    if (!apiKey || !from) throw new Error('Email is not configured. Add RESEND_API_KEY and RESEND_FROM_EMAIL to Supabase Edge Function secrets.')
    const safeText = escapeHtml(text)
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [recipient], bcc: bcc && bcc.toLowerCase() !== recipient.toLowerCase() ? [bcc] : undefined, subject, text, html: `<p>${safeText.replace(/\n/g, '<br>')}</p>` }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.message || `Resend returned HTTP ${response.status}.`)
    return String(body.id || '')
  }
  const clientId = Deno.env.get('HUBTEL_CLIENT_ID')
  const clientSecret = Deno.env.get('HUBTEL_CLIENT_SECRET')
  const senderId = Deno.env.get('HUBTEL_SENDER_ID')
  if (!clientId || !clientSecret || !senderId) throw new Error('SMS is not configured. Add HUBTEL_CLIENT_ID, HUBTEL_CLIENT_SECRET and HUBTEL_SENDER_ID to Supabase Edge Function secrets.')
  const phone = normalizeGhanaPhone(recipient)
  const response = await fetch('https://sms.hubtel.com/v1/messages/send', {
    method: 'POST', headers: { Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ From: senderId, To: phone, Content: text }),
  })
  const body = await response.json().catch(() => ({}))
  // Hubtel's current SMS API returns `status` / `statusDescription`; older
  // responses use `ResponseCode` / `Message`. Treat every non-zero code as a
  // rejected send so the delivery log cannot claim it was sent successfully.
  const responseCode = body.status ?? body.ResponseCode ?? body.responseCode
  if (!response.ok || (responseCode !== undefined && String(responseCode) !== '0')) {
    throw new Error(body.statusDescription || body.Message || body.message || `Hubtel returned HTTP ${response.status}.`)
  }
  return String(body.messageId || body.MessageId || body.Data?.MessageId || '')
}

async function createOrReuseLog(admin: ReturnType<typeof supabaseAdmin>, args: { notificationId: string | null; periodId: string | null; dedupeKey: string | null; tenancyId: string | null; channel: string; recipient: string; source: string; subject: string; message: string }) {
  let existing: AnyRow | null = null
  if (args.notificationId) {
    let query = admin.from('notification_logs').select('id,status,attempt_count,next_attempt_at').eq('notification_id', args.notificationId).eq('channel', args.channel)
    query = args.periodId ? query.eq('rent_period_id', args.periodId) : query.eq('dedupe_key', args.dedupeKey)
    const { data } = await query.maybeSingle()
    existing = data
  }
  if (existing?.status === 'sent') return { id: existing.id, skip: true, attempt: existing.attempt_count || 0 }
  if (existing && existing.next_attempt_at && new Date(existing.next_attempt_at).getTime() > Date.now()) return { id: existing.id, skip: true, attempt: existing.attempt_count || 0 }
  const attempt = Number(existing?.attempt_count || 0) + 1
  const values = { notification_id: args.notificationId, rent_period_id: args.periodId, dedupe_key: args.dedupeKey, tenancy_id: args.tenancyId, channel: args.channel, recipient: args.recipient, source: args.source, subject: args.subject, message: args.message, status: 'queued', error_message: null, next_attempt_at: new Date(Date.now() + DAY_MS).toISOString(), attempt_count: attempt }
  if (existing) {
    const { error } = await admin.from('notification_logs').update(values).eq('id', existing.id)
    if (error) throw new Error(error.message)
    return { id: existing.id, skip: false, attempt }
  }
  const { data, error } = await admin.from('notification_logs').insert(values).select('id').single()
  if (!error) return { id: data.id, skip: false, attempt }
  if (error.code === '23505' && args.notificationId) return createOrReuseLog(admin, args)
  throw new Error(error.message)
}

async function deliver(admin: ReturnType<typeof supabaseAdmin>, target: Target, profile: AnyRow, channel: string, config: AnyRow | null, manual = false) {
  const recipient = channel === 'email' ? String(target.tenancy.tenants?.email || '') : String(profile.phone || '')
  const text = channel === 'email' ? tenantEmailMessage(target, config, manual) : messageFor(target, config, manual)
  const subject = channel === 'email' ? emailSubject(target, config, manual) : ''
  const log = await createOrReuseLog(admin, { notificationId: manual ? null : config?.id, periodId: target.periodId || null, dedupeKey: manual ? null : target.agreementId || target.periodId || null, tenancyId: target.tenancy?.id || null, channel, recipient, source: manual ? 'manual_reminder' : 'automatic', subject, message: text })
  if (log.skip) return { channel, status: 'already_sent' }
  try {
    if (!recipient) throw new Error(channel === 'email' ? 'This tenant has no email address saved in their profile.' : 'Administrator phone is not set in the RentEase profile.')
    const adminCopy = channel === 'email' && String(profile.email || '').toLowerCase() !== recipient.toLowerCase() ? String(profile.email || '') : ''
    const providerReference = await sendViaProvider(channel, recipient, text, subject, adminCopy)
    const { error } = await admin.from('notification_logs').update({ status: 'sent', provider_reference: providerReference || null, error_message: null, sent_at: new Date().toISOString() }).eq('id', log.id)
    if (error) throw new Error(error.message)
    return { channel, status: 'sent' }
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : 'Notification delivery failed.'
    await admin.from('notification_logs').update({ status: 'failed', error_message: message, next_attempt_at: new Date(Date.now() + DAY_MS).toISOString() }).eq('id', log.id)
    return { channel, status: 'failed', error: message }
  }
}

async function retryFailed(admin: ReturnType<typeof supabaseAdmin>, profile: AnyRow) {
  const now = new Date().toISOString()
  const { data: logs, error } = await admin.from('notification_logs')
    .select('id,notification_id,rent_period_id,dedupe_key,tenancy_id,channel,recipient,status,attempt_count,next_attempt_at,notifications(id,name,event,days_offset,enabled),tenancies(id,annual_rent,tenants(full_name,email),rooms(room_number,properties(name))),rent_periods(id,tenancy_id,due_date,period_end,amount_due,payments(amount),tenancies(id,annual_rent,tenants(full_name,email),rooms(room_number,properties(name))))')
    .in('status', ['queued', 'failed']).in('source', ['automatic', 'manual_reminder']).lte('next_attempt_at', now).lt('attempt_count', MAX_ATTEMPTS).order('created_at').limit(100)
  if (error) throw new Error(error.message)
  const results = []
  for (const log of logs || []) {
    const config = Array.isArray(log.notifications) ? log.notifications[0] : log.notifications
    if (config && !config.enabled) continue
    const period = log.rent_periods
    let target: Target
    if (period) target = targetForRentPeriod(period)
    else if (config?.event === 'agreement_expiry' && log.dedupe_key) {
      const { data: agreement } = await admin.from('agreements').select('id,title,expires_on,tenancies(id,annual_rent,tenants(full_name,email),rooms(room_number,properties(name)))').eq('id', log.dedupe_key).maybeSingle()
      if (!agreement) continue
      target = targetForAgreement(agreement)
    } else continue
    const recipient = log.channel === 'email' ? String(target.tenancy.tenants?.email || '') : String(profile.phone || '')
    if (log.channel === 'email' && String(log.recipient || '').toLowerCase() !== recipient.toLowerCase()) {
      const note = recipient
        ? 'Not automatically retried because this older email was addressed to a different recipient. Send a new reminder to email the tenant.'
        : 'Tenant email is missing from their profile; this older reminder was not automatically retried.'
      await admin.from('notification_logs').update({ status: 'failed', recipient, error_message: note, next_attempt_at: null }).eq('id', log.id)
      results.push({ id: log.id, status: 'failed', error: note })
      continue
    }
    const attempt = Number(log.attempt_count || 0) + 1
    await admin.from('notification_logs').update({ status: 'queued', attempt_count: attempt, next_attempt_at: new Date(Date.now() + DAY_MS).toISOString() }).eq('id', log.id)
    try {
      if (!recipient) throw new Error(log.channel === 'email' ? 'This tenant has no email address saved in their profile.' : 'Administrator phone is not set in the RentEase profile.')
      const text = log.channel === 'email' ? tenantEmailMessage(target, config, !config) : config ? messageFor(target, config) : messageFor(target, null, true)
      const subject = log.channel === 'email' ? emailSubject(target, config, !config) : ''
      const adminCopy = log.channel === 'email' && String(profile.email || '').toLowerCase() !== recipient.toLowerCase() ? String(profile.email || '') : ''
      const reference = await sendViaProvider(log.channel, recipient, text, subject, adminCopy)
      await admin.from('notification_logs').update({ status: 'sent', recipient, subject, message: text, provider_reference: reference || null, error_message: null, sent_at: new Date().toISOString() }).eq('id', log.id)
      results.push({ id: log.id, status: 'sent' })
    } catch (err) {
      const message = err instanceof Error ? err.message.slice(0, 500) : 'Notification delivery failed.'
      await admin.from('notification_logs').update({ status: 'failed', recipient, error_message: message }).eq('id', log.id)
      results.push({ id: log.id, status: 'failed', error: message })
    }
  }
  return results
}

async function manualSend(admin: ReturnType<typeof supabaseAdmin>, profile: AnyRow, periodId: string, channels: string[]) {
  const { data: period, error } = await admin.from('rent_periods')
    .select('id,due_date,period_end,amount_due,status,payments(amount),tenancies(id,tenant_id,room_id,annual_rent,tenants(full_name,email,phone),rooms(room_number,properties(name,location)))')
    .eq('id', periodId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!period) throw new Error('Rent period not found.')
  const target = targetForRentPeriod(period)
  if (period.status === 'waived' || target.balance <= 0) throw new Error('This rent period has no outstanding balance.')
  const selected = [...new Set(channels)].filter(channel => channel === 'email' || channel === 'sms')
  if (!selected.length) throw new Error('Select at least one notification channel.')
  return await Promise.all(selected.map(channel => deliver(admin, target, profile, channel, null, true)))
}

async function scheduledRun(admin: ReturnType<typeof supabaseAdmin>) {
  const today = todayAccra()
  const [{ data: profile, error: profileError }, { data: schedules, error: scheduleError }] = await Promise.all([
    admin.from('profiles').select('id,full_name,email,phone').eq('role', 'admin').limit(1).maybeSingle(),
    admin.from('notifications').select('*').eq('enabled', true),
  ])
  if (profileError || scheduleError) throw new Error((profileError || scheduleError)!.message)
  if (!profile) throw new Error('No RentEase administrator profile exists.')
  const retryResults = await retryFailed(admin, profile)
  const rentNeeded = (schedules || []).some(config => ['rent_expiry', 'rent_due', 'overdue'].includes(config.event))
  const agreementNeeded = (schedules || []).some(config => config.event === 'agreement_expiry')
  const periodPromise = rentNeeded ? fetchAll((from, to) => admin.from('rent_periods').select('id,tenancy_id,due_date,period_end,amount_due,status,payments(amount),tenancies!inner(id,status,annual_rent,tenants(full_name,email),rooms(room_number,properties(name)))').eq('tenancies.status', 'active').range(from, to)) : Promise.resolve([])
  const agreementPromise = agreementNeeded ? fetchAll((from, to) => admin.from('agreements').select('id,title,expires_on,tenancy_id,tenancies!inner(id,status,annual_rent,tenants(full_name,email),rooms(room_number,properties(name)))').not('expires_on', 'is', null).eq('tenancies.status', 'active').range(from, to)) : Promise.resolve([])
  const [periods, agreements] = await Promise.all([periodPromise, agreementPromise])
  const targets: Array<{ target: Target; config: AnyRow }> = []
  for (const period of periods) {
    const target = targetForRentPeriod(period)
    if (period.status === 'waived' || target.balance <= 0) continue
    for (const config of schedules || []) {
      if (config.event === 'agreement_expiry') continue
      if (eventDate(target, config) === today) targets.push({ target, config })
    }
  }
  for (const agreement of agreements) {
    const target = targetForAgreement(agreement)
    for (const config of schedules || []) {
      if (config.event === 'agreement_expiry' && eventDate(target, config) === today) targets.push({ target, config })
    }
  }
  const deliveryResults = []
  for (const { target, config } of targets) {
    const channels = Array.isArray(config.channels) ? config.channels : []
    for (const channel of channels) deliveryResults.push(await deliver(admin, target, profile, channel, config))
  }
  return { date: today, dueEvents: targets.length, retries: retryResults, deliveries: deliveryResults }
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
  let body: AnyRow = {}
  try { body = await request.json() } catch { return json({ error: 'Invalid JSON request.' }, 400) }
  const expectedCronSecret = Deno.env.get('CRON_SECRET')
  const cronAuth = expectedCronSecret && request.headers.get('x-cron-secret') === expectedCronSecret
  let admin: ReturnType<typeof supabaseAdmin>
  try { admin = supabaseAdmin() } catch (error) { return json({ error: error instanceof Error ? error.message : 'Function configuration error.' }, 500) }

  if (cronAuth && body.mode === 'scheduled') {
    try { return json(await scheduledRun(admin)) }
    catch (error) { return json({ error: error instanceof Error ? error.message : 'Scheduled reminder run failed.' }, 500) }
  }

  const authHeader = request.headers.get('Authorization') || ''
  const accessToken = authHeader.replace(/^Bearer\s+/i, '')
  if (!accessToken) return json({ error: 'Administrator sign-in is required.' }, 401)
  const { data: authData, error: authError } = await admin.auth.getUser(accessToken)
  if (authError || !authData.user) return json({ error: 'Your sign-in session is invalid or expired.' }, 401)
  const { data: profile, error: profileError } = await admin.from('profiles').select('id,full_name,email,phone,role').eq('id', authData.user.id).maybeSingle()
  if (profileError || profile?.role !== 'admin') return json({ error: profileError?.message || 'Administrator access is required.' }, 403)
  if (body.mode !== 'manual' || typeof body.rent_period_id !== 'string') return json({ error: 'A rent period must be selected for a manual reminder.' }, 400)
  try { return json({ results: await manualSend(admin, profile, body.rent_period_id, Array.isArray(body.channels) ? body.channels : ['email', 'sms']) }) }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Manual reminder failed.' }, 400) }
})
