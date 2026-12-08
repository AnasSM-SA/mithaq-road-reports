import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { analyze, assessPhotoWithGemini, emptyAssessment } from '../_shared/gemini.ts'
import type { DraftReview, Road } from '../_shared/types.ts'
import { assessPhoto, imageModel, VisionError, visionCacheVersion, type VisionAssessment } from '../_shared/vision.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const photos = db.storage.from('report-photos')
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'access-control-allow-methods': 'POST, OPTIONS',
}
const publicReport = 'id,reference,district_id,description,lat,lng,road,review,excavation_id,photo_path,created_at,analysis'
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const stages = ['verified', 'scheduled', 'repairing', 'repaired', 'closed']
const roads: Road[] = ['main', 'local', 'unknown']
const risks = ['high', 'medium', 'low', 'unknown']

class InputError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

function send(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { ...cors, 'cache-control': 'no-store' } })
}

const identifier = (value: unknown) => {
  if (typeof value !== 'string' || !uuid.test(value)) throw new InputError('المعرّف غير صالح.')
  return value
}
const field = (value: unknown, max: number, min = 0) => {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  if (trimmed.length < min || trimmed.length > max) throw new InputError('طول أحد الحقول خارج النطاق المسموح.')
  return trimmed
}
const coordinate = (value: unknown, limit: number) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > limit) throw new InputError('الإحداثيات غير صالحة.')
  return value
}

function checked<T>(result: { data: T; error: { message: string } | null }) {
  const code = result.error?.message
  if (!code) return result.data
  const errors: Record<string, [string, number]> = {
    OUTSIDE_DISTRICT: ['موقع البلاغ خارج نطاق الحي المدعوم حاليًا.', 422],
    REPORT_LIMIT: ['وصلت إلى حد البلاغات المسموح بها لهذا اليوم.', 429],
    FORBIDDEN: ['لا تملك صلاحية الوصول لهذا البلاغ أو الحفرة.', 403],
    NOT_NEARBY: ['لا تقع الحالة ضمن نطاق المطابقة.', 422],
    INVALID_EXCAVATION: ['الحفرة غير متاحة للربط.', 422],
    ALREADY_LINKED: ['هذا البلاغ مرتبط بحفرة بالفعل.', 409],
    REPORT_REJECTED: ['أُغلق هذا البلاغ.', 409],
    INVALID_TRANSITION: ['اختر المرحلة التالية من رحلة الإصلاح.', 422],
    NOTE_REQUIRED: ['أضف وصفًا للإجراء قبل تحديث الحالة.', 422],
  }
  const known = errors[code]
  if (known) throw new InputError(...known)
  throw new Error('Database operation failed')
}

async function geminiKey() {
  const secret = Deno.env.get('GEMINI_API_KEY') ?? checked(await db.rpc('read_mithaq_gemini_secret'))
  if (typeof secret !== 'string' || !secret.trim()) throw new InputError('خدمة التحليل غير متاحة حاليًا.', 503)
  return secret
}

async function jpeg(file: FormDataEntryValue | null) {
  if (!(file instanceof File)) return null
  if (file.type !== 'image/jpeg' || file.size > 10 * 1024 * 1024 || file.size < 16) throw new InputError('ملف الصورة غير صالح.')
  const data = new Uint8Array(await file.arrayBuffer())
  if (data[0] !== 255 || data[1] !== 216 || data.at(-2) !== 255 || data.at(-1) !== 217) throw new InputError('لم تنجح قراءة الصورة.')
  const chunks = [data.subarray(0, 2)]
  let offset = 2
  let dimensions = false
  while (offset + 3 < data.length && data[offset] === 255) {
    const marker = data[offset + 1]
    const length = data[offset + 2] * 256 + data[offset + 3]
    const end = offset + 2 + length
    if (length < 2 || end > data.length) throw new InputError('لم تنجح قراءة الصورة.')
    if (marker === 218) {
      if (!dimensions) break
      chunks.push(data.subarray(offset))
      return new Uint8Array(await new Blob(chunks).arrayBuffer())
    }
    if ([192, 193, 194].includes(marker) && length >= 8) {
      const height = data[offset + 5] * 256 + data[offset + 6]
      const width = data[offset + 7] * 256 + data[offset + 8]
      if (!width || !height || width * height > 20_000_000) throw new InputError('أبعاد الصورة غير مدعومة.')
      dimensions = true
    }
    if (marker < 224 || marker > 239) {
      if (marker !== 254) chunks.push(data.subarray(offset, end))
    }
    offset = end
  }
  throw new InputError('لم تنجح قراءة الصورة.')
}

async function upload(owner: string, data: Uint8Array) {
  const path = `${owner}/${crypto.randomUUID()}.jpg`
  checked(await photos.upload(path, data, { contentType: 'image/jpeg' }))
  return path
}
async function digest(data: Uint8Array) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(byte => byte.toString(16).padStart(2, '0')).join('')
}
async function inspectImage(owner: string, data: Uint8Array, preview: boolean): Promise<VisionAssessment> {
  const cacheKey = `${visionCacheVersion}:${await digest(data)}`
  const cached = checked(await db.from('photo_inspections').select('result').eq('user_id', owner).eq('digest', cacheKey).maybeSingle())
  if (cached) return { image_model: imageModel, ...cached.result } as VisionAssessment
  if (preview && !checked(await db.rpc('reserve_quality_scan', { p_owner: owner }))) {
    throw new InputError('وصلت إلى حد فحوص الصور لهذا اليوم.', 429)
  }
  let result: VisionAssessment
  try {
    const key = Deno.env.get('OPENAI_API_KEY')?.trim() || checked(await db.rpc('read_mithaq_openai_secret'))
    if (typeof key !== 'string' || !key.trim()) throw new VisionError(401, 'KEY_MISSING')
    result = { ...await assessPhoto(key, data), image_model: imageModel }
  } catch {
    return assessPhotoWithGemini(await geminiKey(), data)
  }
  const save = await db.from('photo_inspections').upsert({ user_id: owner, digest: cacheKey, result })
  if (save.error) console.warn('Photo assessment could not be cached.')
  return result
}

function draftFields(form: FormData) {
  const value = form.get('fields')
  if (typeof value !== 'string' || value.length > 6000) throw new InputError('حقول البلاغ غير صالحة.')
  const fields = JSON.parse(value)
  if (!fields || !roads.includes(fields.road) || fields.consent !== true) {
    throw new InputError('أكّد نوع الطريق والموافقة على معالجة البلاغ.')
  }
  return {
    requestId: identifier(fields.request_id), description: field(fields.description, 1000, 10),
    lat: coordinate(fields.lat, 90), lng: coordinate(fields.lng, 180), road: fields.road as Road,
  }
}

async function draftFingerprint(draft: ReturnType<typeof draftFields>, image: Uint8Array | null) {
  return digest(new TextEncoder().encode(JSON.stringify([draft, image ? await digest(image) : null])))
}

async function reviewDraft(owner: string, draft: ReturnType<typeof draftFields>, image: Uint8Array | null) {
  if (!checked(await db.rpc('reserve_quality_scan', { p_owner: owner }))) {
    throw new InputError('وصلت إلى حد مراجعات البلاغات لهذا اليوم.', 429)
  }
  const assessment = await analyze(geminiKey, draft.description, draft.road,
    image ? () => inspectImage(owner, image, false) : undefined)
  const review: DraftReview = {
    id: crypto.randomUUID(),
    description_fit: assessment.description_fit ?? 'unavailable',
    description_note: assessment.description_note ?? null,
    photo_fit: !image ? 'omitted' : assessment.quality === 'unusable' ? 'needs_changes' : assessment.quality ? 'suitable' : 'unavailable',
    assessment,
  }
  checked(await db.from('photo_inspections').upsert({
    user_id: owner, digest: `draft:v1:${draft.requestId}`,
    result: { review, fingerprint: await draftFingerprint(draft, image) }, created_at: new Date().toISOString(),
  }))
  return review
}

async function reviewedDraft(owner: string, draft: ReturnType<typeof draftFields>, image: Uint8Array | null, reviewId: string) {
  const saved = checked(await db.from('photo_inspections').select('result')
    .eq('user_id', owner).eq('digest', `draft:v1:${draft.requestId}`)
    .gt('created_at', new Date(Date.now() - 15 * 60_000).toISOString()).maybeSingle())
  const review = saved?.result?.review as DraftReview | undefined
  if (!review || review.id !== reviewId || saved?.result?.fingerprint !== await draftFingerprint(draft, image)) {
    throw new InputError('تغيّر البلاغ أو انتهت مدة المراجعة. أعد الفحص قبل الإرسال.', 409)
  }
  if (review.description_fit === 'needs_changes' || review.photo_fit === 'needs_changes') {
    throw new InputError('عدّل الحقول المشار إليها ثم أعد الفحص.', 422)
  }
  if (review.description_fit !== 'suitable' || (image ? review.photo_fit !== 'suitable' : review.photo_fit !== 'omitted')) {
    throw new InputError('تعذّر إكمال الفحص. أعد المحاولة قبل الإرسال.', 503)
  }
  return review.assessment
}

async function processReport(id: string, version: string) {
  const cutoff = new Date(Date.now() - 120000).toISOString()
  const claimed = checked(await db.from('reports').update({
    analysis: { ...emptyAssessment, status: 'working' }, analysis_started: new Date().toISOString(),
  }).eq('id', id).eq('analysis_version', version)
    .or(`analysis_started.is.null,analysis_started.lt.${cutoff}`)
    .in('analysis->>status', ['pending', 'working', 'partial', 'failed'])
    .select('description,road,photo_path,user_id').maybeSingle())
  if (!claimed) return
  try {
    const path = claimed.photo_path
    const inspection = path ? async () => {
      const file = checked(await photos.download(path))
      return inspectImage(claimed.user_id, new Uint8Array(await file.arrayBuffer()), false)
    } : undefined
    const assessment = await analyze(geminiKey, claimed.description, claimed.road, inspection)
    checked(await db.from('reports').update({ analysis: assessment }).eq('id', id).eq('analysis_version', version))
    return
  } catch {
    // Saving an analysis failure keeps the underlying report available for staff.
    await db.from('reports').update({ analysis: { ...emptyAssessment, status: 'failed' } })
      .eq('id', id).eq('analysis_version', version)
  }
}

function queue(id: string, version: string) {
  EdgeRuntime.waitUntil(processReport(id, version).catch(() => console.error('Report analysis could not be finalized.')))
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (request.method !== 'POST') return send({ message: 'الطريقة غير مدعومة.' }, 405)
  try {
    if (Number(request.headers.get('content-length')) > 11 * 1024 * 1024) throw new InputError('حجم الطلب أكبر من المسموح.', 413)
    const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    if (!token) throw new InputError('سجّل الدخول لتقديم البلاغ أو مراجعته.', 401)
    const auth = await db.auth.getUser(token)
    if (auth.error || !auth.data.user) throw new InputError('انتهت الجلسة. سجّل الدخول من جديد.', 401)
    const owner = auth.data.user.id

    if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
      const form = await request.formData()
      const action = form.get('action')
      const image = await jpeg(form.get('photo'))
      if (action === 'quality') {
        if (!image) throw new InputError('اختر صورة للفحص.')
        const inspection = await inspectImage(owner, image, true)
        return send({ quality: inspection.quality, quality_note: inspection.quality_note })
      }
      if (action === 'review_draft') return send(await reviewDraft(owner, draftFields(form), image))
      if (action === 'submit' || action === 'confirm_report') {
        const draft = draftFields(form)
        const { requestId, description, lat, lng, road } = draft
        const existing = checked(await db.from('reports').select(`${publicReport},analysis_version`)
          .eq('user_id', owner).eq('request_id', requestId).maybeSingle())
        if (existing) {
          if (existing.analysis?.status === 'pending') queue(existing.id, existing.analysis_version)
          return send(existing)
        }
        const assessment = action === 'confirm_report'
          ? await reviewedDraft(owner, draft, image, identifier(form.get('review_id'))) : null
        const path = image ? await upload(owner, image) : null
        let row
        try {
          row = checked(await db.rpc('create_excavation_report', {
            p_owner: owner, p_request: requestId, p_description: description, p_lat: lat,
            p_lng: lng, p_road: road, p_photo: path, p_consent: true,
          }))
        } catch (error) {
          if (path) await photos.remove([path])
          throw error
        }
        if (path && row.photo_path !== path) await photos.remove([path])
        if (assessment) {
          const updated = await db.from('reports').update({ analysis: assessment })
            .eq('id', row.id).eq('analysis_version', row.analysis_version).eq('analysis->>status', 'pending')
            .select('analysis').maybeSingle()
          if (!updated.error && updated.data) row.analysis = updated.data.analysis
          else queue(row.id, row.analysis_version)
        } else queue(row.id, row.analysis_version)
        const { user_id: _owner, request_id: _request, analysis_version: _version, ...visible } = row
        return send(visible, 201)
      }
      if (action === 'replace_photo') {
        if (!image) throw new InputError('اختر صورة لإرفاقها.')
        const id = identifier(form.get('report_id'))
        const row = checked(await db.from('reports').select('photo_path,analysis_version,analysis_started,review')
          .eq('id', id).eq('user_id', owner).maybeSingle())
        if (!row || row.review === 'rejected') throw new InputError('البلاغ غير متاح لإضافة صورة.', 403)
        if (row.analysis_started && Date.now() - Date.parse(row.analysis_started) < 120000)
          throw new InputError('انتظر دقيقتين قبل تحديث الصورة أو إعادة التحليل.', 429)
        const path = await upload(owner, image)
        const version = crypto.randomUUID()
        const review = row.review === 'needs_info' ? 'reviewing' : row.review
        const update = await db.from('reports').update({
          photo_path: path, analysis_version: version, analysis: emptyAssessment, analysis_started: null, review,
        }).eq('id', id).eq('user_id', owner).eq('analysis_version', row.analysis_version).eq('review', row.review).select('id').maybeSingle()
        if (update.error || !update.data) {
          await photos.remove([path])
          throw new InputError('تغير البلاغ أثناء الحفظ. أعد المحاولة.', 409)
        }
        if (row.photo_path) await photos.remove([row.photo_path])
        await db.from('status_events').insert({ report_id: id, status: review, note: 'أضاف المبلّغ صورة محدثة.' })
        queue(id, version)
        return send({ ok: true })
      }
      throw new InputError('العملية غير معروفة.')
    }

    const body = await request.json()
    if (body.action === 'retry') {
      const id = identifier(body.report_id)
      const row = checked(await db.from('reports').select('analysis,analysis_version,analysis_started,review')
        .eq('id', id).eq('user_id', owner).maybeSingle())
      if (!row || row.review === 'rejected') throw new InputError('البلاغ غير متاح لإعادة التحليل.', 403)
      if (row.analysis.status === 'complete') return send({ ok: true })
      if (row.analysis_started && Date.now() - Date.parse(row.analysis_started) < 120000)
        throw new InputError('انتظر دقيقتين قبل إعادة المحاولة.', 429)
      queue(id, row.analysis_version)
      return send({ ok: true }, 202)
    }
    if (body.action === 'review') {
      const action = body.review_action
      if (!['create', 'link', 'reviewing', 'needs_info', 'rejected'].includes(action))
        throw new InputError('إجراء المراجعة غير صالح.')
      const min = body.crew_min ?? null
      const max = body.crew_max ?? null
      if ((min !== null || max !== null) && (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min || max > 99))
        throw new InputError('أدخل نطاقًا صحيحًا لعدد العمال من ١ إلى ٩٩.')
      if (action === 'create' && (!roads.includes(body.road) || !risks.includes(body.risk)))
        throw new InputError('تأكد من مستوى الخطورة ونوع الطريق.')
      const linked = checked(await db.rpc('review_excavation_report', {
        p_actor: owner, p_report: identifier(body.report_id), p_action: action,
        p_excavation: action === 'link' ? identifier(body.excavation_id) : null,
        p_title: field(body.title, 160, action === 'create' ? 5 : 0), p_risk: body.risk ?? 'unknown',
        p_road: body.road ?? 'unknown', p_crew_min: min, p_crew_max: max, p_note: field(body.note, 600),
      }))
      return send({ excavation_id: linked })
    }
    if (body.action === 'stage') {
      if (!stages.includes(body.stage)) throw new InputError('المرحلة غير صالحة.')
      checked(await db.rpc('update_excavation_stage', {
        p_actor: owner, p_excavation: identifier(body.excavation_id), p_stage: body.stage, p_note: field(body.note, 600, 5),
      }))
      return send({ ok: true })
    }
    throw new InputError('العملية غير معروفة.')
  } catch (error) {
    if (error instanceof InputError) return send({ message: error.message }, error.status)
    if (error instanceof SyntaxError) return send({ message: 'محتوى الطلب غير صالح.' }, 400)
    if (error instanceof VisionError) return send({ message: 'تعذر فحص الصورة الآن. يمكنك إرسال البلاغ للمراجعة.' }, 503)
    console.error('An excavation request could not be processed.')
    return send({ message: 'تعذر إكمال الطلب. أعد المحاولة.' }, 500)
  }
})
