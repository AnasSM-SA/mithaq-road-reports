import { createClient, type Session } from '@supabase/supabase-js'
import { demoCases, demoDistrict, demoEvents, demoReports } from './demo'
import { distance, isResolved, type Case, type District, type Event, type Point, type Report, type Risk, type Road, type Stage } from './types'
import type { DraftReview } from '../supabase/functions/_shared/types'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
const requestedDemo = new URLSearchParams(window.location.search).get('mode') === 'demo'
export const hasLiveConfiguration = Boolean(url && key)
export const supabase = url && key && !requestedDemo ? createClient(url, key) : null
export const isDemo = !supabase

export type Nearby = { id: string; title: string; report_count: number; distance_m: number }
export type Draft = Point & { request_id: string; description: string; road: Road; consent: boolean; photo: File | null }
export type ReviewInput = {
  report_id: string; action: 'create' | 'link' | 'reviewing' | 'needs_info' | 'rejected'
  excavation_id?: string; title?: string; road?: Road; risk?: Risk
  crew_min?: number | null; crew_max?: number | null; note?: string
}
const demoKey = 'mithaq-demo-reports-v1'
const casesKey = 'mithaq-demo-cases-v1'
const timelineKey = 'mithaq-demo-events-v1'
const photoDb = 'mithaq-demo-photos'
const caseFields = 'id,district_id,title,lat,lng,road,risk,stage,report_count,crew_min,crew_max,updated_at'
const reportFields = 'id,reference,district_id,description,lat,lng,road,review,excavation_id,photo_path,created_at,analysis'

function readDemo<T>(storageKey: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(storageKey)
    return raw ? JSON.parse(raw) as T : fallback
  } catch {
    return fallback
  }
}
function writeDemo<T>(storageKey: string, value: T) {
  localStorage.setItem(storageKey, JSON.stringify(value))
}
async function demoPhoto(path: string, value?: File) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(photoDb, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('images')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction('images', value ? 'readwrite' : 'readonly')
      const images = tx.objectStore('images')
      const request = value ? images.put(value, path) : images.get(path)
      tx.oncomplete = () => resolve(value ? null : request.result ?? null)
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

function getData<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  if (result.data == null) throw new Error('تعذر قراءة البيانات.')
  return result.data
}

async function invoke<T>(body: FormData | Record<string, unknown>, functionName = 'excavation-reports'): Promise<T> {
  if (!supabase) throw new Error('يحتاج هذا الإجراء إلى اتصال بالخادم.')
  const result = await supabase.functions.invoke<T>(functionName, { body })
  if (result.error) {
    const context = (result.error as { context?: unknown }).context
    const payload = context instanceof Response ? await context.json().catch(() => null) : null
    throw new Error(payload?.message ?? 'تعذر إكمال العملية. أعد المحاولة.')
  }
  if (!result.data) throw new Error('لم يستجب الخادم.')
  return result.data
}

export async function signInGuest(contactEmail: string, attempt: { id: string; secret: string }) {
  if (!supabase) throw new Error('يحتاج الدخول التجريبي إلى اتصال بالخادم.')
  const session = await invoke<{ access_token: string; refresh_token: string }>({
    contact_email: contactEmail,
    request_id: attempt.id,
    request_secret: attempt.secret,
  }, 'mvp-login')
  return supabase.auth.setSession(session)
}

export async function districts(): Promise<District[]> {
  if (!supabase) return [demoDistrict]
  return getData(await supabase.from('districts').select('id,name,lat,lng').order('name'))
}

export async function cases(district: string): Promise<Case[]> {
  if (!supabase) return readDemo(casesKey, demoCases).filter(item => item.district_id === district)
  return getData(await supabase.from('excavations').select(caseFields).eq('district_id', district).eq('published', true).order('updated_at', { ascending: false }))
}

export async function nearby(point: Point): Promise<Nearby[]> {
  if (!supabase) return readDemo(casesKey, demoCases).filter(item => !isResolved(item.stage))
    .map(item => ({ id: item.id, title: item.title, report_count: item.report_count, distance_m: Math.round(distance(point, item)) }))
    .filter(item => item.distance_m <= 25).sort((a, b) => a.distance_m - b.distance_m)
  return getData(await supabase.rpc('nearby_excavations', { p_lat: point.lat, p_lng: point.lng }))
}

export async function reports(session: Session | null, staff = false): Promise<Report[]> {
  if (!supabase) return readDemo(demoKey, demoReports)
  if (!session) return []
  let query = supabase.from('reports').select(reportFields)
  if (!staff) query = query.eq('user_id', session.user.id)
  const rows = getData(await query.order('created_at', { ascending: false }))
  return staff ? rows.sort((a, b) => Number(b.analysis?.risk === 'high') - Number(a.analysis?.risk === 'high')) : rows
}

export async function staffDistricts(session: Session | null): Promise<string[]> {
  if (!supabase) return [demoDistrict.id]
  if (!session) return []
  const rows = getData(await supabase.from('staff_districts').select('district_id'))
  return rows.map(row => row.district_id)
}

export async function getReport(id: string): Promise<Report> {
  if (!supabase) {
    const result = readDemo(demoKey, demoReports).find(row => row.id === id)
    if (!result) throw new Error('البلاغ غير متاح.')
    return result
  }
  return getData(await supabase.from('reports').select(reportFields).eq('id', id).single())
}

export async function events(id: string, type: 'report' | 'excavation'): Promise<Event[]> {
  if (!supabase) {
    const stored = readDemo<Record<string, Event[]>>(timelineKey, {})
    if (type === 'report') {
      const row = await getReport(id)
      return [{ status: 'received', note: 'سُجّل البلاغ وأصبح متاحًا للمتابعة.', occurred_at: row.created_at }, ...(stored[id] ?? [])]
    }
    const item = readDemo(casesKey, demoCases).find(row => row.id === id)
    return stored[id] ?? (item ? demoEvents(item) : [])
  }
  return getData(await supabase.from('status_events').select('status,note,occurred_at')
    .eq(type === 'report' ? 'report_id' : 'excavation_id', id).order('occurred_at').order('id'))
}

export async function photoUrl(path: string) {
  if (!supabase) {
    const blob = await demoPhoto(path)
    return blob ? URL.createObjectURL(blob) : null
  }
  return getData(await supabase.storage.from('report-photos').createSignedUrl(path, 300)).signedUrl
}

function draftForm(action: string, draft: Draft) {
  const form = new FormData()
  const { photo, ...fields } = draft
  form.set('action', action)
  form.set('fields', JSON.stringify(fields))
  if (photo) form.set('photo', photo)
  return form
}

export async function reviewDraft(draft: Draft): Promise<DraftReview> {
  if (supabase) return invoke<DraftReview>(draftForm('review_draft', draft))
  return { id: null, description_fit: 'unavailable', description_note: null, photo_fit: draft.photo ? 'unavailable' : 'omitted', assessment: null }
}

export async function submit(draft: Draft, reviewId: string | null): Promise<Report> {
  if (!supabase) {
    const existing = readDemo(demoKey, demoReports)
    const match = existing.find(row => row.id === draft.request_id)
    if (match) return match
    const row: Report = {
      id: draft.request_id, reference: 'MTH-' + draft.request_id.slice(0, 8).toUpperCase(),
      district_id: demoDistrict.id, description: draft.description, lat: draft.lat, lng: draft.lng, road: draft.road,
      review: 'received', excavation_id: null, photo_path: draft.photo ? draft.request_id : null,
      created_at: new Date().toISOString(), analysis: null,
    }
    if (draft.photo) await demoPhoto(row.id, draft.photo)
    writeDemo(demoKey, [row, ...readDemo(demoKey, demoReports).filter(item => item.id !== row.id)])
    return row
  }
  if (!reviewId) throw new Error('أعد فحص البلاغ قبل الإرسال.')
  const form = draftForm('confirm_report', draft)
  form.set('review_id', reviewId)
  return invoke<Report>(form)
}

export async function replacePhoto(id: string, file: File) {
  if (!supabase) {
    await demoPhoto(id, file)
    writeDemo(demoKey, readDemo(demoKey, demoReports).map(row => row.id === id ? { ...row, photo_path: id, analysis: null } : row))
    return
  }
  const form = new FormData()
  form.set('action', 'replace_photo')
  form.set('report_id', id)
  form.set('photo', file)
  await invoke(form)
}

export async function retryAnalysis(id: string) {
  await invoke({ action: 'retry', report_id: id })
}

function logDemo(id: string, status: string, note: string, previous: Event[] = []) {
  const stored = readDemo<Record<string, Event[]>>(timelineKey, {})
  writeDemo(timelineKey, { ...stored, [id]: [...(stored[id] ?? previous), { status, note, occurred_at: new Date().toISOString() }] })
}

export async function reviewReport(input: ReviewInput) {
  if (supabase) {
    await invoke({ ...input, review_action: input.action, action: 'review' })
    return
  }
  const row = await getReport(input.report_id)
  const items = readDemo(casesKey, demoCases)
  let linked = input.excavation_id ?? null
  let review: Report['review']
  if (input.action === 'create') {
    if (row.excavation_id) throw new Error('البلاغ مرتبط بالفعل.')
    const newCase: Case = {
      id: crypto.randomUUID(), district_id: row.district_id, lat: row.lat, lng: row.lng,
      title: input.title ?? '', road: input.road ?? row.road, risk: input.risk ?? 'unknown',
      stage: 'verified', report_count: 0, crew_min: input.crew_min ?? null, crew_max: input.crew_max ?? null,
      updated_at: new Date().toISOString(),
    }
    items.unshift(newCase)
    linked = newCase.id
    review = 'linked'
    logDemo(newCase.id, 'verified', 'تم التحقق من الحفرية ونشر الحالة.')
  } else if (input.action === 'link') {
    if (!items.some(item => item.id === linked && distance(row, item) <= 25 && !isResolved(item.stage))) throw new Error('تعذر اعتماد المطابقة.')
    review = 'linked'
  } else {
    linked = null
    review = input.action
  }
  if (linked !== row.excavation_id) {
    writeDemo(casesKey, items.map(item => ({
      ...item, report_count: item.report_count + Number(item.id === linked) - Number(item.id === row.excavation_id),
    })))
  }
  writeDemo(demoKey, readDemo(demoKey, demoReports).map(item => item.id === row.id ? { ...item, excavation_id: linked, review } : item))
  logDemo(row.id, review, input.note?.trim() || 'حدّث فريق البلدية حالة البلاغ.')
}

export async function updateStage(id: string, stage: Stage, note: string) {
  if (supabase) {
    await invoke({ action: 'stage', excavation_id: id, stage, note })
    return
  }
  const items = readDemo(casesKey, demoCases)
  const item = items.find(row => row.id === id)
  if (!item) throw new Error('الحالة غير موجودة.')
  logDemo(id, stage, note, demoEvents(item))
  writeDemo(casesKey, items.map(row => row.id === id ? { ...row, stage, updated_at: new Date().toISOString() } : row))
}
