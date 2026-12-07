import { useEffect, useState, type FormEvent } from 'react'
import { ClipboardCheck, Link2, MapPin, Wrench } from 'lucide-react'
import * as api from './api'
import { AssessmentPanel, Modal } from './Details'
import { countLabel, reviewLabels, riskLabels, roadLabels, stageLabels, type Case, type Report, type Risk, type Road, type Stage } from './types'

export function Staff({ reports, cases, refresh }: { reports: Report[]; cases: Case[]; refresh: () => void }) {
  const [reviewing, setReviewing] = useState<Report | null>(null)
  const [updating, setUpdating] = useState<Case | null>(null)
  return (
    <section>
      <div className="page-title"><h1>مراجعة البلدية</h1><p>راجع البلاغات، اربطها بالحفرية المناسبة، وسجّل تقدم العمل.</p></div>
      <div className="panel staff-panel">
        <div className="section-title"><span className="section-icon"><ClipboardCheck size={21} /></span><div><h2>البلاغات الواردة</h2><p>{countLabel(reports.length)} بلاغًا</p></div></div>
        {reports.length ? <div className="staff-list">{reports.map(report => (
          <button className="staff-row" key={report.id} onClick={() => setReviewing(report)}>
            <span><strong>{report.description}</strong><small dir="ltr">{report.reference}</small></span>
            {report.analysis?.risk === 'high' && <span className="badge risk-high">مراجعة عاجلة</span>}
            <span className="badge neutral">{reviewLabels[report.review]}</span>
          </button>
        ))}</div> : <p className="muted">لا توجد بلاغات واردة.</p>}
      </div>
      <div className="panel staff-panel">
        <div className="section-title"><span className="section-icon"><Wrench size={21} /></span><div><h2>تحديث الإصلاحات</h2><p>ستظهر التحديثات المنشورة في رحلة الحفرة.</p></div></div>
        {cases.length ? <div className="staff-list">{cases.map(item => (
          <button className="staff-row" key={item.id} onClick={() => setUpdating(item)}>
            <span><strong>{item.title}</strong><small>{roadLabels[item.road]}</small></span>
            <span className={`badge stage-${item.stage}`}>{stageLabels[item.stage]}</span>
          </button>
        ))}</div> : <p className="muted">لا توجد حفريات منشورة.</p>}
      </div>
      {reviewing && <ReviewDialog report={reviewing} close={() => setReviewing(null)} saved={() => { setReviewing(null); refresh() }} />}
      {updating && <StageDialog item={updating} close={() => setUpdating(null)} saved={() => { setUpdating(null); refresh() }} />}
    </section>
  )
}

function ReviewDialog({ report, close, saved }: { report: Report; close: () => void; saved: () => void }) {
  const [nearby, setNearby] = useState<api.Nearby[]>([])
  const [action, setAction] = useState<api.ReviewInput['action']>('reviewing')
  const [title, setTitle] = useState('')
  const [risk, setRisk] = useState<Risk>(report.analysis?.risk ?? 'unknown')
  const [road, setRoad] = useState<Road>(report.road)
  const [target, setTarget] = useState('')
  const [min, setMin] = useState(report.analysis?.crew_min?.toString() ?? '')
  const [max, setMax] = useState(report.analysis?.crew_max?.toString() ?? '')
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    let objectUrl: string | null = null
    api.nearby(report).then(items => { if (active) setNearby(items) }).catch(() => { if (active) setError('تعذر التحقق من البلاغات القريبة.') })
    if (report.photo_path) api.photoUrl(report.photo_path).then(result => {
      objectUrl = result
      if (active) setPhoto(result)
      else if (result?.startsWith('blob:')) URL.revokeObjectURL(result)
    }).catch(() => { if (active) setError('تعذر قراءة الصورة المرفقة.') })
    return () => { active = false; if (objectUrl?.startsWith('blob:')) URL.revokeObjectURL(objectUrl) }
  }, [report])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (action === 'link' && !target) { setError('حدد الحفرية المطابقة.'); return }
    if ((min || max) && (!min || !max || Number(min) > Number(max))) { setError('أدخل الحدين الأدنى والأقصى أو اتركهما فارغين.'); return }
    setBusy(true)
    setError('')
    try {
      await api.reviewReport({ report_id: report.id, action, title, risk, road, excavation_id: target || undefined, note,
        crew_min: min ? Number(min) : null, crew_max: max ? Number(max) : null })
      saved()
    } catch (err) { setError((err as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <Modal title="مراجعة البلاغ" close={close}>
      <p>{report.description}</p>
      <div className="inline-note"><MapPin size={16} /><span dir="ltr">{report.lat.toFixed(6)}, {report.lng.toFixed(6)}</span><span>{roadLabels[report.road]}</span></div>
      {photo && <img className="detail-photo" src={photo} alt="صورة البلاغ" />}
      <AssessmentPanel value={report.analysis} />
      <form className="staff-form" onSubmit={submit}>
        <label>إجراء المراجعة<select value={action} onChange={e => setAction(e.target.value as api.ReviewInput['action'])}>
          <option value="reviewing">قيد المراجعة</option><option value="needs_info">طلب معلومات من المبلّغ</option>
          {!report.excavation_id && <option value="create">إنشاء حفرية ونشرها</option>}
          <option value="link" disabled={!nearby.length}>ربط بحفرية قريبة</option><option value="rejected">إغلاق البلاغ</option>
        </select></label>
        {nearby.length > 0 && <div className="inline-note"><Link2 size={16} /> تم العثور على {countLabel(nearby.length)} حالة ضمن نطاق المطابقة.</div>}
        {action === 'link' && <label>الحفرية المطابقة<select required value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">اختر حالة</option>{nearby.map(item => <option key={item.id} value={item.id}>{item.title} · {countLabel(item.distance_m)} م</option>)}
        </select></label>}
        {action === 'create' && <>
          <label>عنوان الحفرية المنشور<input value={title} required minLength={5} maxLength={160} onChange={e => setTitle(e.target.value)} /></label>
          <div className="pair"><label>الخطورة المعتمدة<select value={risk} onChange={e => setRisk(e.target.value as Risk)}>{Object.entries(riskLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label>نوع الطريق المعتمد<select value={road} onChange={e => setRoad(e.target.value as Road)}>{Object.entries(roadLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></div>
          <div className="pair"><label>أقل عدد للطاقم<input type="number" min={1} max={99} value={min} onChange={e => setMin(e.target.value)} /></label>
            <label>أعلى عدد للطاقم<input type="number" min={1} max={99} value={max} onChange={e => setMax(e.target.value)} /></label></div>
        </>}
        <label>ملاحظة تظهر لصاحب البلاغ<textarea rows={3} maxLength={600} value={note} onChange={e => setNote(e.target.value)} /></label>
        {error && <p className="error-note" role="alert">{error}</p>}
        <button type="submit" className="button primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ المراجعة'}</button>
      </form>
    </Modal>
  )
}

function StageDialog({ item, close, saved }: { item: Case; close: () => void; saved: () => void }) {
  const next: Record<Stage, Stage[]> = {
    verified: ['scheduled'], scheduled: ['repairing'], repairing: ['repaired'], repaired: ['closed', 'verified'], closed: ['verified'],
  }
  const [stage, setStage] = useState<Stage>(next[item.stage][0])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try { await api.updateStage(item.id, stage, note.trim()); saved() }
    catch (err) { setError((err as Error).message) }
    finally { setBusy(false) }
  }
  return (
    <Modal title="تحديث رحلة الإصلاح" close={close}>
      <p>{item.title}</p>
      <form className="staff-form" onSubmit={submit}>
        <label>المرحلة التالية<select value={stage} onChange={e => setStage(e.target.value as Stage)}>{next[item.stage].map(key => <option key={key} value={key}>{key === 'verified' ? 'إعادة فتح الحالة' : stageLabels[key]}</option>)}</select></label>
        <label>وصف الإجراء للنشر<textarea rows={4} minLength={5} maxLength={600} required value={note} onChange={e => setNote(e.target.value)} /></label>
        {error && <p className="error-note" role="alert">{error}</p>}
        <button type="submit" className="button primary" disabled={busy}>{busy ? 'جارٍ التحديث…' : 'نشر التحديث'}</button>
      </form>
    </Modal>
  )
}
