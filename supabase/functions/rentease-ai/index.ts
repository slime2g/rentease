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

function validateMetrics(value: unknown) {
  const allowed = [
    'properties', 'rooms', 'occupiedRooms', 'vacantRooms', 'activeTenants', 'occupancyPercent',
    'outstandingRentGhs', 'overduePeriods', 'overdueRentGhs', 'rentDueNext30Days',
    'rentDueNext30DaysGhs', 'rentCollectedThisMonthGhs', 'rentCollectedThisYearGhs',
  ] as const
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const input = value as Record<string, unknown>
  const metrics: Record<string, number> = {}
  for (const key of allowed) {
    const amount = input[key]
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000_000) return null
    metrics[key] = amount
  }
  return metrics
}

async function generateText(prompt: string) {
  const apiKey = Deno.env.get('GEMINI_API_KEY')
  if (!apiKey) throw new Error('Add GEMINI_API_KEY to Supabase Edge Function secrets before using the AI assistant.')
  const model = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite'
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 25_000)
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.35, maxOutputTokens: 500 },
      }),
      signal: controller.signal,
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) {
      if (response.status === 429) throw new Error('The AI provider has reached its current usage limit. Try again later.')
      throw new Error(`The AI provider returned an error (HTTP ${response.status}). Check the API key and model configuration.`)
    }
    const text = payload?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || '').join('').trim()
    if (!text) throw new Error('The AI provider did not return a text response. Try again.')
    return text.slice(0, 6000)
  } finally {
    clearTimeout(timeout)
  }
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  const accessToken = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  if (!accessToken) return json({ error: 'Administrator sign-in is required.' }, 401)
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return json({ error: 'Invalid JSON request.' }, 400) }
  const mode = body.mode
  if (mode !== 'insights' && mode !== 'message' && mode !== 'send_message') return json({ error: 'Choose an available AI action.' }, 400)

  let admin: ReturnType<typeof supabaseAdmin>
  try { admin = supabaseAdmin() } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Function configuration error.' }, 500)
  }
  const { data: authData, error: authError } = await admin.auth.getUser(accessToken)
  if (authError || !authData.user) return json({ error: 'Your sign-in session is invalid or expired.' }, 401)
  const { data: profile, error: profileError } = await admin.from('profiles').select('role').eq('id', authData.user.id).maybeSingle()
  if (profileError || profile?.role !== 'admin') return json({ error: 'Administrator access is required.' }, 403)

  const { data: limit, error: limitError } = await admin.rpc('consume_rate_limit', {
    p_key: `ai:${authData.user.id}`,
    p_limit: 10,
    p_window_seconds: 3600,
  }).maybeSingle()
  if (limitError) return json({ error: 'Could not verify AI usage limits. Try again later.' }, 500)
  const limitInfo = limit as { allowed?: boolean; retry_after_seconds?: number } | null
  if (!limitInfo?.allowed) return json({ error: `AI limit reached. Try again in about ${limitInfo?.retry_after_seconds ?? 0} seconds.` }, 429)

  if (mode === 'send_message') {
    const tenantId = typeof body.tenant_id === 'string' ? body.tenant_id : ''
    const subject = typeof body.subject === 'string' ? body.subject.trim() : ''
    const message = typeof body.message === 'string' ? body.message.trim() : ''
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId)) return json({ error: 'Choose a valid tenant.' }, 400)
    if (subject.length < 3 || subject.length > 120) return json({ error: 'The email subject must be 3 to 120 characters.' }, 400)
    if (message.length < 2 || message.length > 5000) return json({ error: 'The email message must be 2 to 5000 characters.' }, 400)

    const { data: tenant, error: tenantError } = await admin.from('tenants')
      .select('id,full_name,email,archived_at').eq('id', tenantId).maybeSingle()
    if (tenantError || !tenant || tenant.archived_at) return json({ error: 'The selected tenant is unavailable.' }, 404)
    const { data: tenancy, error: tenancyError } = await admin.from('tenancies')
      .select('id').eq('tenant_id', tenantId).eq('status', 'active').limit(1).maybeSingle()
    if (tenancyError || !tenancy) return json({ error: 'Only tenants with an active tenancy can receive a portal message.' }, 400)
    const recipient = String(tenant.email || '').trim().toLowerCase()
    if (!recipient) return json({ error: 'This tenant does not have an email address on their profile.' }, 400)

    const { data: historyRow, error: historyError } = await admin.from('notification_logs').insert({
      notification_id: null,
      rent_period_id: null,
      tenancy_id: tenancy.id,
      channel: 'email',
      recipient,
      source: 'manual_message',
      subject,
      message,
      status: 'queued',
      attempt_count: 1,
      next_attempt_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    }).select('id').single()
    if (historyError || !historyRow) return json({ error: 'Could not record this message in history, so it was not sent.' }, 500)

    try {
      const provider = (Deno.env.get('EMAIL_PROVIDER') || 'resend').toLowerCase()
      let providerReference = ''
      if (provider === 'google_apps_script') {
        const url = Deno.env.get('GOOGLE_APPS_SCRIPT_URL')
        const token = Deno.env.get('GOOGLE_APPS_SCRIPT_TOKEN')
        if (!url || !token) throw new Error('Gmail sending is not configured in Supabase Edge Function secrets.')
        const response = await fetch(url, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, to: recipient, subject, text: message }),
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok || result.success !== true) throw new Error(result.error || `Google Apps Script returned HTTP ${response.status}.`)
        providerReference = String(result.reference || '')
      } else if (provider === 'resend') {
        const apiKey = Deno.env.get('RESEND_API_KEY')
        const from = Deno.env.get('RESEND_FROM_EMAIL')
        if (!apiKey || !from) throw new Error('Resend sending is not configured in Supabase Edge Function secrets.')
        const html = message.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!).replace(/\n/g, '<br>')
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to: [recipient], subject, text: message, html: `<p>${html}</p>` }),
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(result.message || `Resend returned HTTP ${response.status}.`)
        providerReference = String(result.id || '')
      } else {
        throw new Error('EMAIL_PROVIDER must be google_apps_script or resend.')
      }
      const { error: historyUpdateError } = await admin.from('notification_logs').update({
        status: 'sent', provider_reference: providerReference || null, error_message: null, sent_at: new Date().toISOString(),
      }).eq('id', historyRow.id)
      if (historyUpdateError) console.error('Email was accepted, but message history could not be updated:', historyUpdateError.message)
      return json({ sent: true, recipient, tenant_name: tenant.full_name })
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message.slice(0, 500) : 'The email could not be sent.'
      const { error: historyUpdateError } = await admin.from('notification_logs').update({ status: 'failed', error_message: errorMessage }).eq('id', historyRow.id)
      if (historyUpdateError) console.error('Email send failed and its message history could not be updated:', historyUpdateError.message)
      return json({ error: errorMessage }, 502)
    }
  }

  let prompt: string
  if (mode === 'insights') {
    const metrics = validateMetrics(body.metrics)
    if (!metrics) return json({ error: 'Dashboard metrics were invalid. Refresh the dashboard and try again.' }, 400)
    prompt = [
      'You are the RentEase assistant for a small residential landlord in Ghana. Give practical, cautious portfolio-management suggestions, not legal or financial advice.',
      'Use only the numeric aggregate metrics below. Do not invent causes, tenant identities, or facts. If an amount is zero, say so plainly. Keep the response concise: a one-sentence overview followed by up to three numbered next steps. Use GHS for money.',
      `Aggregate dashboard metrics: ${JSON.stringify(metrics)}`,
    ].join('\n\n')
  } else {
    const text = typeof body.prompt === 'string' ? body.prompt.trim() : ''
    if (text.length < 8 || text.length > 1000) return json({ error: 'Describe the message in 8 to 1000 characters.' }, 400)
    if (/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?:\+?\d[\d\s().-]{7,}\d)/.test(text)) {
      return json({ error: 'Remove email addresses and phone numbers from the prompt, then try again.' }, 400)
    }
    prompt = [
      'You draft clear, courteous, concise messages for a residential landlord in Ghana to send to a tenant.',
      'Write only the message draft. Do not include a tenant name, contact details, legal threats, claims of legal advice, or facts not provided. Keep a respectful tone and leave any unknown amount or date unspecified.',
      `Landlord's generic situation (do not assume additional facts): ${text}`,
    ].join('\n\n')
  }

  try { return json({ text: await generateText(prompt) }) }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'AI generation failed. Try again later.' }, 502) }
})
