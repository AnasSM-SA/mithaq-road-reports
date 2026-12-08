import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Camera, Check, ClipboardList, Clock3, MapPin, Sparkles, Users, X } from 'lucide-react'
import * as api from './api'
import { preparePhoto } from './photos'
import { analysisLabels, countLabel, eventLabels, formatDate, qualityLabels, rangeLabel, reviewLabels, riskLabels, roadLabels, stageLabels, type Assessment, type Case, type Event, type Report } from './types'

export function Modal({ children, title, close }: { children: ReactNode; title: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => { if (node?.open) node.close() }
  }, [])

  return (
    <dialog ref={dialog} className="dialog" aria-label={title} onCancel={event => { event.preventDefault(); close() }}
      onClick={event => { if (event.target === event.currentTarget) close() }}>
      <div className="dialog-inner">
        <header className="dialog-header"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="إغلاق"><X size={21} /></button></header>
        {children}
      </div>
    </dialog>
  )
}

export function Timeline({ items }: { items: Event[] }) {
  if (!items.length) return <p className="muted">لا توجد تحديثات بعد.</p>
  return <ol className="timeline">{[...items].reverse().map((item, index) => (
    <li key={`${item.occurred_at}-${index}`}><span className={`timeline-mark ${index === 0 ? 'latest' : ''}`}><Check size={13} /></span>
      <div><strong>{eventLabels[item.status] ?? item.status}</strong><p>{item.note}</p></div><time>{formatDate(item.occurred_at)}</time>
    </li>
  ))}</ol>
}

export function AssessmentPanel({ value }: { value: Assessment | null }) {
  if (!value?.status) return <p className="muted">لا تتوفر نتيجة تحليل لهذا البلاغ.</p>
  return (
    <div className="assessment">
      <div className="section-title"><span className="section-icon"><Sparkles size={19} /></span><div><h3>التقييم الأولي</h3><p>{analysisLabels[value.status]}</p></div></div>
      {value.summary && <p>{value.summary}</p>}
      <div className="detail-grid">
        <div><span>الخطورة المقدّرة</span><strong>{riskLabels[value.risk] ?? riskLabels.unknown}</strong></div>
        <div><span>نوع الطريق المقترح</span><strong>{roadLabels[value.suggested_road] ?? 'غير محدد'}</strong></div>
        <div><span>جودة الصورة</span><strong>{value.quality ? qualityLabels[value.quality] : 'بانتظار دليل بصري'}</strong></div>
        <div><span>العمال الظاهرون</span><strong>{rangeLabel(value.workers_min, value.workers_max, 'غير قابل للتقدير')}</strong></div>
        <div><span>طاقم الإصلاح المقترح</span><strong>{rangeLabel(value.crew_min, value.crew_max, 'يحدد بعد المعاينة')}</strong></div>
      </div>
      {value.quality_note && <p className="inline-note"><Camera size={17} />{value.quality_note}{value.image_model && <code dir="ltr">{value.image_model}</code>}</p>}
      {value.reasons?.length > 0 && <ul className="reasons">{value.reasons.map((reason, i) => <li key={i}>{reason}</li>)}</ul>}
    </div>
  )
}

export function CaseDetails({ item, close }: { item: Case; close: () => void }) {
  const [events, setEvents] = useState<Event[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api.events(item.id, 'excavation').then(result => { if (active) setEvents(result) })
      .catch(() => { if (active) setError('تعذر تحميل سجل التحديثات.') })
    return () => { active = false }
  }, [item.id, item.stage])

  return (
    <Modal title={item.title} close={close}>
      <div className="detail-top"><span className={`badge risk-${item.risk}`}>{riskLabels[item.risk]}</span><span className={`badge stage-${item.stage}`}>{stageLabels[item.stage]}</span></div>
      <div className="detail-grid prominent">
        <div><span><MapPin size={15} /> نوع الطريق</span><strong>{roadLabels[item.road]}</strong></div>
        <div><span><ClipboardList size={15} /> البلاغات المرتبطة</span><strong>{countLabel(item.report_count)}</strong></div>
        <div><span><Users size={15} /> طاقم الإصلاح المعتمد</span><strong>{rangeLabel(item.crew_min, item.crew_max, 'يحدد بعد المعاينة')}</strong></div>
      </div>
      <h3 className="minor-title"><Clock3 size={18} /> رحلة الإصلاح</h3>
      {error ? <p className="error-note">{error}</p> : <Timeline items={events} />}
    </Modal>
  )
}

export function ReportDetails({ report, close, onChange, canEdit }: { report: Report; close: () => void; onChange: () => void; canEdit: boolean }) {
  const [events, setEvents] = useState<Event[]>([])
  const [caseEvents, setCaseEvents] = useState<Event[]>([])
  const [photo, setPhoto] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    function update() {
      api.events(report.id, 'report').then(value => { if (active) setEvents(value) }).catch(() => { if (active) setError('تعذر تحميل رحلة البلاغ.') })
      if (report.excavation_id) api.events(report.excavation_id, 'excavation').then(value => { if (active) setCaseEvents(value) }).catch(() => { if (active) setError('تعذر تحميل رحلة الإصلاح.') })
    }
    update()
    const timer = api.isDemo ? undefined : window.setInterval(update, 7500)
    return () => { active = false; clearInterval(timer) }
  }, [report.id, report.excavation_id, report.review, report.photo_path])
  useEffect(() => {
    if (!report.photo_path) return
    let active = true
    let objectUrl: string | null = null
    api.photoUrl(report.photo_path).then(value => {
      objectUrl = value
      if (active) setPhoto(value)
      else if (value?.startsWith('blob:')) URL.revokeObjectURL(value)
    }).catch(() => { if (active) setError('تعذر عرض الصورة المرفقة.') })
    return () => { active = false; if (objectUrl?.startsWith('blob:')) URL.revokeObjectURL(objectUrl) }
  }, [report.photo_path])

  async function modify(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try { await action(); onChange() }
    catch (err) { setError((err as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <Modal title="تفاصيل البلاغ" close={close}>
      <div className="detail-top"><b className="reference" dir="ltr">{report.reference}</b><span className="badge neutral">{reviewLabels[report.review]}</span><span className="muted">{formatDate(report.created_at)}</span></div>
      <p className="report-description">{report.description}</p>
      <div className="detail-grid">
        <div><span>نوع الطريق</span><strong>{roadLabels[report.road]}</strong></div>
        <div><span>إحداثيات الموقع</span><strong dir="ltr">{report.lat.toFixed(5)}, {report.lng.toFixed(5)}</strong></div>
      </div>
      {photo && report.photo_path && <img className="detail-photo" src={photo} alt="صورة البلاغ" />}
      <AssessmentPanel value={report.analysis} />
      {canEdit && report.review !== 'rejected' && <div className="detail-actions">
        <label className={`button secondary small file-button ${busy ? 'disabled' : ''}`}><Camera size={17} /> {report.photo_path ? 'استبدال الصورة' : 'إرفاق صورة'}<input type="file" disabled={busy} aria-label="تحديث صورة البلاغ" accept="image/jpeg,image/png,image/webp" onChange={event => {
          const file = event.target.files?.[0]
          if (file) void modify(async () => api.replacePhoto(report.id, (await preparePhoto(file)).file))
        }} /></label>
        {!api.isDemo && report.analysis?.status !== 'complete' && <button className="button secondary small" type="button" disabled={busy} onClick={() => void modify(() => api.retryAnalysis(report.id))}>إعادة التحليل</button>}
      </div>}
      {error && <p className="error-note" role="alert">{error}</p>}
      <h3 className="minor-title"><Clock3 size={18} /> رحلة البلاغ</h3>
      <Timeline items={events} />
      {report.excavation_id && <><h3 className="minor-title"><Clock3 size={18} /> رحلة إصلاح الحفرة</h3><Timeline items={caseEvents} /></>}
    </Modal>
  )
}
