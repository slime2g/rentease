import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
})

function supabaseAdmin() {
  const url = Deno.env.get('SUPABASE_URL')
  const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}')
  const key = secretKeys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) throw new Error('Supabase function credentials are not configured.')
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
}

async function sendInviteEmail(to: string, landlordEmail: string, tenantName: string, inviteUrl: string) {
  const provider = (Deno.env.get('EMAIL_PROVIDER') || 'resend').toLowerCase()
  const subject = 'Your RentEase tenant portal invitation'
  const text = `Hello ${tenantName},\n\nYour landlord invited you to RentEase. Open this secure link to confirm your email and choose your portal password:\n\n${inviteUrl}\n\nAfter setting your password, sign in to view your rent balance, due dates, payment history, and submit maintenance requests.\n\nIf you were not expecting this invitation, you can ignore this email.`
  const bcc = landlordEmail && landlordEmail.toLowerCase() !== to.toLowerCase() ? landlordEmail : ''

  if (provider === 'google_apps_script') {
    const url = Deno.env.get('GOOGLE_APPS_SCRIPT_URL')
    const token = Deno.env.get('GOOGLE_APPS_SCRIPT_TOKEN')
    if (!url || !token) throw new Error('Google Apps Script email is not configured in Supabase Edge Function Secrets.')
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, to, bcc, subject, text }),
    })
    const result = await response.json().catch(() => ({}))
    if (!response.ok || result.success !== true) throw new Error(result.error || `Google Apps Script returned HTTP ${response.status}.`)
    return
  }

  const apiKey = Deno.env.get('RESEND_API_KEY')
  const from = Deno.env.get('RESEND_FROM_EMAIL')
  if (!apiKey || !from) throw new Error('Resend email is not configured in Supabase Edge Function Secrets.')
  const html = text.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!).replace(/\n/g, '<br>')
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], bcc: bcc ? [bcc] : undefined, subject, text, html: `<p>${html}</p>` }),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || `Resend returned HTTP ${response.status}.`)
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  const authorization = request.headers.get('Authorization') || ''
  const accessToken = authorization.replace(/^Bearer\s+/i, '')
  if (!accessToken) return json({ error: 'Administrator sign-in is required.' }, 401)

  let body: Record<string, unknown>
  try { body = await request.json() } catch { return json({ error: 'Invalid JSON request.' }, 400) }
  const tenantId = typeof body.tenant_id === 'string' ? body.tenant_id : ''
  const siteUrl = typeof body.site_url === 'string' ? body.site_url : ''
  if (!tenantId || !siteUrl) return json({ error: 'Tenant and website details are required.' }, 400)

  let siteOrigin: string
  try {
    const parsed = new URL(siteUrl)
    if (!['https:', 'http:'].includes(parsed.protocol) || (parsed.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(parsed.hostname))) throw new Error()
    siteOrigin = parsed.origin
  } catch { return json({ error: 'The website address is invalid.' }, 400) }

  let admin: ReturnType<typeof supabaseAdmin>
  try { admin = supabaseAdmin() } catch (error) { return json({ error: error instanceof Error ? error.message : 'Function configuration error.' }, 500) }
  const { data: authData, error: authError } = await admin.auth.getUser(accessToken)
  if (authError || !authData.user) return json({ error: 'Your sign-in session is invalid or expired.' }, 401)

  const { data: profile, error: profileError } = await admin.from('profiles')
    .select('id,full_name,email,role')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (profileError || profile?.role !== 'admin') return json({ error: profileError?.message || 'Administrator access is required.' }, 403)

  const { data: tenant, error: tenantError } = await admin.from('tenants')
    .select('id,full_name,email,archived_at')
    .eq('id', tenantId)
    .maybeSingle()
  if (tenantError || !tenant) return json({ error: tenantError?.message || 'Tenant was not found.' }, 404)
  if (tenant.archived_at) return json({ error: 'Restore this tenant before inviting them to the portal.' }, 400)
  const email = String(tenant.email || '').trim().toLowerCase()
  if (!email) return json({ error: 'Add an email address to this tenant profile before inviting them.' }, 400)

  const { data: linkedProfile, error: linkedError } = await admin.from('profiles')
    .select('id,email')
    .eq('tenant_id', tenant.id)
    .eq('role', 'tenant')
    .maybeSingle()
  if (linkedError) return json({ error: linkedError.message }, 500)
  if (linkedProfile && String(linkedProfile.email || '').toLowerCase() !== email) {
    return json({ error: 'This tenant already has portal access with a different email. Contact support before changing the linked login email.' }, 409)
  }

  const { data: adminLimitRows, error: adminLimitError } = await admin.rpc('consume_rate_limit', {
    p_key: `tenant-portal-invite-admin:${authData.user.id}`,
    p_limit: 15,
    p_window_seconds: 3600,
  })
  if (adminLimitError) return json({ error: `Could not check invitation rate limit: ${adminLimitError.message}` }, 500)
  const adminLimit = Array.isArray(adminLimitRows) ? adminLimitRows[0] : adminLimitRows
  if (!adminLimit?.allowed) return json({ error: 'Invitation limit reached. You can send up to 15 tenant portal invitations per hour.' }, 429)

  const { data: tenantLimitRows, error: tenantLimitError } = await admin.rpc('consume_rate_limit', {
    p_key: `tenant-portal-invite-tenant:${tenant.id}`,
    p_limit: 3,
    p_window_seconds: 86400,
  })
  if (tenantLimitError) return json({ error: `Could not check tenant invitation rate limit: ${tenantLimitError.message}` }, 500)
  const tenantLimit = Array.isArray(tenantLimitRows) ? tenantLimitRows[0] : tenantLimitRows
  if (!tenantLimit?.allowed) {
    const waitHours = Math.max(1, Math.ceil(Number(tenantLimit?.retry_after_seconds || 3600) / 3600))
    return json({ error: `This tenant has reached the invitation limit of 3 emails per day. Try again in about ${waitHours} hour(s).` }, 429)
  }

  const redirectTo = `${siteOrigin}/reset-password`
  const { data: invite, error: inviteError } = await admin.auth.admin.generateLink({
    type: linkedProfile ? 'recovery' : 'invite',
    email,
    options: { redirectTo },
  })
  if (inviteError) return json({ error: inviteError.message }, 400)
  const user = invite.user
  const inviteUrl = invite.properties?.action_link
  if (!user?.id || !inviteUrl) return json({ error: 'Supabase did not create a tenant invitation link.' }, 500)

  if (!linkedProfile) {
    const { error: insertError } = await admin.from('profiles').insert({
      id: user.id,
      full_name: tenant.full_name,
      email,
      role: 'tenant',
      tenant_id: tenant.id,
    })
    if (insertError) return json({ error: insertError.message }, 409)
  }

  try {
    await sendInviteEmail(email, profile.email || '', tenant.full_name, inviteUrl)
    return json({ success: true, recipient: email, resent: Boolean(linkedProfile) })
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The invitation email could not be sent.' }, 502)
  }
})
