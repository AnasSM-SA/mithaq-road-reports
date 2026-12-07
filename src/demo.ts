import type { Case, District, Event, Report, Stage } from './types'

export const demoDistrict: District = { id: 'al-malqa', name: 'حي الملقا', lat: 24.8019, lng: 46.6158 }

export const demoCases: Case[] = [
  { id: 'demo-104', district_id: demoDistrict.id, title: 'حفرية على طريق أنس بن مالك', lat: 24.7957, lng: 46.6171, road: 'main', risk: 'high', stage: 'repairing', report_count: 7, crew_min: 4, crew_max: 6, updated_at: '2026-12-07T06:30:00Z' },
  { id: 'demo-105', district_id: demoDistrict.id, title: 'حفرة بجوار ممشى الحي', lat: 24.8028, lng: 46.6096, road: 'local', risk: 'medium', stage: 'scheduled', report_count: 4, crew_min: 2, crew_max: 3, updated_at: '2026-12-06T08:00:00Z' },
  { id: 'demo-106', district_id: demoDistrict.id, title: 'حفرة في شارع المذنب', lat: 24.8064, lng: 46.6183, road: 'local', risk: 'low', stage: 'verified', report_count: 2, crew_min: null, crew_max: null, updated_at: '2026-12-05T09:00:00Z' },
  { id: 'demo-107', district_id: demoDistrict.id, title: 'حفرية قرب التقاطع', lat: 24.8082, lng: 46.6125, road: 'main', risk: 'high', stage: 'scheduled', report_count: 3, crew_min: 3, crew_max: 5, updated_at: '2026-12-04T09:00:00Z' },
  { id: 'demo-108', district_id: demoDistrict.id, title: 'حفرة عند مدخل مواقف الحي', lat: 24.7987, lng: 46.6117, road: 'local', risk: 'low', stage: 'repaired', report_count: 2, crew_min: 2, crew_max: 2, updated_at: '2026-12-03T12:00:00Z' },
  { id: 'demo-109', district_id: demoDistrict.id, title: 'معالجة حفرة قرب الرصيف', lat: 24.8038, lng: 46.6221, road: 'local', risk: 'medium', stage: 'closed', report_count: 2, crew_min: 2, crew_max: 3, updated_at: '2026-12-02T11:00:00Z' },
]

export const demoReports: Report[] = [
  {
    id: 'demo-report-104', reference: 'MTH-0104', district_id: demoDistrict.id,
    description: 'حفرية مكشوفة على طرف المسار العام قرب التقاطع. السيارات تضطر إلى الانحراف عند المرور.',
    lat: 24.7957, lng: 46.6171, road: 'main', review: 'linked', excavation_id: 'demo-104',
    photo_path: null, created_at: '2026-12-05T06:00:00Z',
    analysis: {
      status: 'complete', quality: 'usable', quality_note: 'الحفرية والمسار المحيط يظهران بوضوح.',
      summary: 'حفرية مكشوفة تؤثر على مرور المركبات.', reasons: ['تأثر مسار حركة المركبات'],
      risk: 'high', suggested_road: 'main', workers_min: null, workers_max: null, crew_min: 4, crew_max: 6,
    },
  },
]

const demoTimeline: [Stage, string][] = [
  ['verified', 'أكد فريق المراجعة موقع الحفرة وربط البلاغات الواردة.'],
  ['scheduled', 'أدرج الموقع ضمن جدول أعمال فريق الصيانة.'],
  ['repairing', 'بدأت أعمال تأمين الموقع ومعالجة الحفرة.'],
  ['repaired', 'أُنجز الإصلاح وتحقّق الفريق ميدانيًا من حالة الطريق.'],
  ['closed', 'أُغلقت الحالة بعد التحقق الميداني.'],
]

export function demoEvents(item: Case): Event[] {
  const end = demoTimeline.findIndex(([status]) => status === item.stage)
  return demoTimeline.slice(0, end + 1).map(([status, note], index) => ({
    status, note,
    occurred_at: new Date(Date.parse(item.updated_at) - (end - index) * 86_400_000).toISOString(),
  }))
}
