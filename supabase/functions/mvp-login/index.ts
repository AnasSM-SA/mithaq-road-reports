import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const projectUrl = Deno.env.get('SUPABASE_URL')!
const admin = createClient(projectUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const browserKey = Deno.env.get('SUPABASE_ANON_KEY')!
const allowedOrigins = new Set([
  'https://mithaq-road-reports.mithaq-app.workers.dev',
  'https://mithaq-road-reports.ggg555666ooo.chatgpt.site',
  'http://127.0.0.1:5173',
  'http://localhost:5173',
])
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const emailFormat = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u
const accountType = 'mithaq_mvp_guest'
const duplicateUser = new Set(['email_exists', 'user_already_exists'])
const maxBodyBytes = 2048

async function smallJson(request: Request): Promise<Record<string, unknown> | null> {
  const reader = request.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder()
  let text = ''
  let bytes = 0
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      bytes += part.value.length
      if (bytes > maxBodyBytes) {
        await reader.cancel()
        return null
      }
      text += decoder.decode(part.value, { stream: true })
    }
    const parsed = JSON.parse(text + decoder.decode())
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

Deno.serve(async request => {
  const origin = request.headers.get('origin') ?? ''
  const allowedOrigin = allowedOrigins.has(origin)
  const headers = {
    'cache-control': 'no-store',
    vary: 'Origin',
    ...(allowedOrigin && { 'access-control-allow-origin': origin }),
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
  }
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers })
  if (!allowedOrigin) return reply({ message: 'هذا النطاق غير معتمد للدخول التجريبي.' }, 403)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply({ message: 'طريقة الطلب غير مدعومة.' }, 405)

  const body = await smallJson(request)
  const contactEmail = typeof body?.contact_email === 'string' ? body.contact_email.trim() : ''
  const requestId = body?.request_id
  const requestSecret = body?.request_secret
  if (contactEmail.length > 254 || !emailFormat.test(contactEmail)) {
    return reply({ message: 'أدخل بريدًا إلكترونيًا بصيغة صحيحة.' }, 400)
  }
  if (typeof requestId !== 'string' || !uuid.test(requestId) || typeof requestSecret !== 'string' || !uuid.test(requestSecret)) {
    return reply({ message: 'تعذر التحقق من طلب الجلسة. أعد فتح نافذة الدخول.' }, 400)
  }

  try {
    const quota = await admin.rpc('reserve_mithaq_guest_login')
    if (quota.error) throw new Error('Guest quota unavailable')
    if (!quota.data) return reply({ message: 'طلبات الدخول كثيرة الآن. حاول مرة أخرى لاحقًا.' }, 429)

    // The contact email is profile data. Auth uses an internal, non-routable address.
    const email = `mvp-${requestId}@mithaq.invalid`
    const password = `Mithaq!7${requestSecret}`
    const created = await admin.auth.admin.createUser({
      email, password, email_confirm: true, app_metadata: { mithaq_account_type: accountType },
    })
    if (created.error && !duplicateUser.has(created.error.code ?? '')) throw new Error('Guest creation failed')

    const auth = createClient(projectUrl, browserKey, { auth: { persistSession: false, autoRefreshToken: false } }).auth
    const { data, error } = await auth.signInWithPassword({ email, password })
    if (error?.status === 429) return reply({ message: 'طلبات الدخول كثيرة الآن. حاول مرة أخرى لاحقًا.' }, 429)
    if (error || !data.session || data.user.app_metadata.mithaq_account_type !== accountType) {
      return reply({ message: 'تعذر فتح الجلسة التجريبية. أعد المحاولة.' }, 401)
    }
    const saved = await admin.from('mvp_guest_profiles').upsert({
      user_id: data.user.id, contact_email: contactEmail,
    }, { onConflict: 'user_id', ignoreDuplicates: true })
    if (saved.error) throw new Error('Guest profile could not be saved')
    return reply({ access_token: data.session.access_token, refresh_token: data.session.refresh_token })
  } catch {
    console.error('Mithaq guest login could not complete.')
    return reply({ message: 'تعذر بدء الجلسة التجريبية. أعد المحاولة.' }, 503)
  }
})
