import type { Assessment, Risk, Road } from '../supabase/functions/_shared/types.ts'
export type { Assessment, Risk, Road }
export type Stage = 'verified' | 'scheduled' | 'repairing' | 'repaired' | 'closed'
export type Review = 'received' | 'reviewing' | 'needs_info' | 'linked' | 'rejected'
export type Point = { lat: number; lng: number }

export type District = Point & { id: string; name: string }

export type Event = { status: string; note: string; occurred_at: string }

export type Case = Point & {
  id: string
  district_id: string
  title: string
  road: Road
  risk: Risk
  stage: Stage
  report_count: number
  crew_min: number | null
  crew_max: number | null
  updated_at: string
}

export type Report = Point & {
  id: string
  reference: string
  district_id: string
  description: string
  road: Road
  review: Review
  excavation_id: string | null
  photo_path: string | null
  created_at: string
  analysis: Assessment | null
}

export const riskLabels: Record<Risk, string> = {
  high: 'خطورة عالية', medium: 'خطورة متوسطة', low: 'خطورة منخفضة', unknown: 'الخطورة غير محددة',
}

export const roadLabels: Record<Road, string> = {
  main: 'شارع عام', local: 'داخل الحي', unknown: 'غير محدد',
}

export const stageLabels: Record<Stage, string> = {
  verified: 'تم التحقق', scheduled: 'مجدولة للإصلاح', repairing: 'قيد الإصلاح',
  repaired: 'تم الإصلاح', closed: 'مغلق',
}

export const reviewLabels: Record<Review, string> = {
  received: 'تم الاستلام', reviewing: 'قيد المراجعة', needs_info: 'بانتظار معلومات',
  linked: 'مرتبطة بحفرة', rejected: 'أُغلق البلاغ',
}

export const analysisLabels: Record<Assessment['status'], string> = {
  pending: 'بانتظار التحليل', working: 'جارٍ التحليل', complete: 'اكتمل التحليل',
  partial: 'اكتمل التحليل جزئيًا', failed: 'تحتاج مراجعة بشرية',
}

export const qualityLabels = { usable: 'واضحة وصالحة', limited: 'جودة محدودة', unusable: 'غير صالحة للتقييم' }
export const eventLabels: Record<string, string> = { ...stageLabels, ...reviewLabels }
export const isResolved = (stage: Stage) => stage === 'repaired' || stage === 'closed'
export const formatDate = (date: string) =>
  new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { day: 'numeric', month: 'long', timeZone: 'Asia/Riyadh' }).format(new Date(date))
export const countLabel = (count: number) => new Intl.NumberFormat('ar-SA').format(count)
export const rangeLabel = (min: number | null, max: number | null, fallback: string) =>
  min == null || max == null ? fallback : min === max ? countLabel(min) : `${countLabel(min)}–${countLabel(max)}`

export function distance(a: Point, b: Point) {
  const radians = Math.PI / 180
  const lat = (b.lat - a.lat) * radians
  const lng = (b.lng - a.lng) * radians
  const h = Math.sin(lat / 2) ** 2 + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(lng / 2) ** 2
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h)))
}
