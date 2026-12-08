import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Camera, Check, FileText, ImagePlus, LocateFixed, MapPin, ShieldCheck, X } from 'lucide-react'
import * as api from './api'
import { Modal } from './Details'
import { MapPanel } from './MapPanel'
import { preparePhoto } from './photos'
import { countLabel, qualityLabels, riskLabels, roadLabels, type District, type Point, type Report, type Road } from './types'
import type { DraftReview } from '../supabase/functions/_shared/types'

type Props = {
  district: District
  session: Session | null
  openLogin: () => void
  onSaved: (report: Report) => void
  onCancel: () => void
}

export function ReportForm({ district, session, openLogin, onSaved, onCancel }: Props) {
  const [description, setDescription] = useState('')
  const [road, setRoad] = useState<Road>('unknown')
  const [point, setPoint] = useState<Point | null>(null)
  const [lat, setLat] = useState('')
  const [lng, setLng] = useState('')
  const [matched, setMatched] = useState<api.Nearby[]>([])
  const [photo, setPhoto] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [photoOmitted, setPhotoOmitted] = useState(false)
  const [quality, setQuality] = useState('')
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const [consent, setConsent] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState<{ draft: api.Draft; result: DraftReview; version: number } | null>(null)
  const [confirmError, setConfirmError] = useState('')
  const operation = useRef(0)
  const draftVersion = useRef(0)
  const [requestId] = useState(() => crypto.randomUUID())

  useEffect(() => {
    if (!point) return
    let active = true
    const timer = window.setTimeout(() => {
      api.nearby(point).then(results => { if (active) setMatched(results) }).catch(() => { if (active) setMatched([]) })
    }, 350)
    return () => { active = false; clearTimeout(timer) }
  }, [point])

  useEffect(() => {
    if (!photo) return
    const src = URL.createObjectURL(photo)
    setPreviewUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [photo])

  function setPosition(value: Point) {
    draftVersion.current += 1
    setPoint({ lat: value.lat, lng: value.lng })
    setLat(value.lat.toFixed(6))
    setLng(value.lng.toFixed(6))
    setLocationError('')
  }

  function manualPosition() {
    const latitude = Number(lat)
    const longitude = Number(lng)
    if (!lat.trim() || !lng.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      setLocationError('أدخل إحداثيات صحيحة أو اختر الموقع من الخريطة.')
      return
    }
    setPosition({ lat: latitude, lng: longitude })
  }

  function geolocate() {
    if (!navigator.geolocation) { setLocationError('الموقع الحالي غير متاح في هذا المتصفح. استخدم الخريطة.'); return }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setPosition({ lat: coords.latitude, lng: coords.longitude }),
      () => setLocationError('تعذر تحديد موقعك. يمكنك تثبيت دبوس على الخريطة.'),
      { enableHighAccuracy: true, timeout: 9000 },
    )
  }

  function removePhoto() {
    draftVersion.current += 1
    operation.current += 1
    setPhoto(null)
    setPreviewUrl('')
    setQuality('')
    setPhotoBusy(false)
  }

  async function choosePhoto(raw: File | undefined) {
    if (!raw) return
    const version = ++operation.current
    setPhotoError('')
    setQuality('')
    setPhotoBusy(true)
    try {
      const prepared = await preparePhoto(raw)
      if (version !== operation.current) return
      draftVersion.current += 1
      setPhoto(prepared.file)
      setPhotoOmitted(false)
      setQuality(prepared.qualityHint)
    } catch (err) {
      if (version === operation.current) setPhotoError((err as Error).message)
    } finally {
      if (version === operation.current) setPhotoBusy(false)
    }
  }

  async function checkDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (description.trim().length < 10) { setError('أضف وصفًا من ١٠ أحرف على الأقل.'); return }
    if (!point) { setError('حدّد موقع الحفرة على الخريطة.'); return }
    if (!photo && !photoOmitted) { setError('أضف صورة أو اختر تعذر التصوير بأمان.'); return }
    if (!consent) { setError('أكّد الموافقة على معالجة بيانات البلاغ.'); return }
    if (!api.isDemo && !session) { openLogin(); return }
    setBusy(true)
    setError('')
    setConfirmError('')
    const draft = { ...point, request_id: requestId, description: description.trim(), road, consent, photo }
    const checkedVersion = draftVersion.current
    try {
      const result = await api.reviewDraft(draft)
      if (checkedVersion === draftVersion.current) setReview({ draft, result, version: checkedVersion })
      else setError('تغيّر البلاغ أثناء الفحص. أعد الفحص بالبيانات الأخيرة.')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function confirmDraft() {
    if (!review || busy || review.result.description_fit === 'needs_changes' || review.result.photo_fit === 'needs_changes') return
    if (!api.isDemo && (review.result.description_fit === 'unavailable' || review.result.photo_fit === 'unavailable')) return
    if (review.version !== draftVersion.current) {
      setConfirmError('تغيّرت بيانات البلاغ. ارجع وأعد الفحص قبل الإرسال.')
      return
    }
    setBusy(true)
    setConfirmError('')
    try {
      onSaved(await api.submit(review.draft, review.result.id))
    } catch (err) {
      setConfirmError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const needsChanges = review?.result.description_fit === 'needs_changes' || review?.result.photo_fit === 'needs_changes'
  const incomplete = review?.result.description_fit === 'unavailable' || review?.result.photo_fit === 'unavailable'
  const assessment = review?.result.assessment

  return (
    <section>
      <div className="page-title"><h1>بلاغ جديد</h1><p>صِف الحفرية وحدّد موقعها ليتمكن فريق الصيانة من مراجعتها.</p></div>
      <form className="report-form" onSubmit={checkDraft}>
        <div className="form-column">
          <section className="panel form-card">
            <div className="section-title"><span className="section-icon"><FileText size={21} /></span><div><h2>تفاصيل البلاغ</h2><p>ما الذي لاحظته في الموقع؟</p></div></div>
            <label className="field-label" htmlFor="description">وصف الحفرية</label>
            <textarea id="description" required minLength={10} maxLength={1000} rows={5} value={description}
              onChange={event => { draftVersion.current += 1; setDescription(event.target.value) }} placeholder="مثال: حفرة مكشوفة قرب التقاطع تعيق حركة السيارات…" />
            <div className="field-hint">{countLabel(description.length)} / ١٬٠٠٠</div>
            <label className="field-label" htmlFor="report-road">نوع الطريق</label>
            <select id="report-road" value={road} onChange={event => { draftVersion.current += 1; setRoad(event.target.value as Road) }}>
              <option value="unknown">غير متأكد</option>
              <option value="main">{roadLabels.main}</option>
              <option value="local">{roadLabels.local}</option>
            </select>
          </section>
          <section className="panel form-card">
            <div className="section-title"><span className="section-icon"><Camera size={21} /></span><div><h2>صورة الموقع</h2><p>أظهر الحفرة ومحيطها في إضاءة جيدة ومن مكان آمن.</p></div></div>
            {photo && previewUrl ? (
              <div className="photo-preview"><img src={previewUrl} alt="معاينة الصورة المرفقة" /><button type="button" className="icon-button" aria-label="إزالة الصورة" onClick={removePhoto}><X size={18} /></button></div>
            ) : (
              <label className="upload-box">
                <ImagePlus size={28} /><strong>اختر صورة للبلاغ</strong><span>JPEG أو PNG أو WebP · حتى ١٠ ميغابايت</span>
                <input type="file" aria-label="رفع صورة الحفرية" accept="image/jpeg,image/png,image/webp" onChange={event => void choosePhoto(event.target.files?.[0])} />
              </label>
            )}
            {photoBusy && <p className="inline-note" role="status">جارٍ تجهيز الصورة…</p>}
            {quality && <p className="inline-note" role="status">{quality}</p>}
            {photoError && <p className="error-note" role="alert">{photoError}</p>}
            {!photo && <label className="checkbox-line"><input type="checkbox" checked={photoOmitted} onChange={event => { draftVersion.current += 1; setPhotoOmitted(event.target.checked) }} />يتعذر عليّ إرفاق صورة بأمان</label>}
          </section>
        </div>
        <div className="form-column">
          <section className="panel form-card">
            <div className="section-title"><span className="section-icon"><MapPin size={21} /></span><div><h2>موقع الحفرية</h2><p>اضغط على الخريطة لإسقاط دبوس عند الحفرة.</p></div></div>
            <MapPanel center={district} pin={point} onPick={setPosition} compact />
            <div className="location-actions"><button className="button secondary small" type="button" onClick={geolocate}><LocateFixed size={17} /> موقعي الحالي</button>{point && <span className="location-confirm"><Check size={15} /> تم تحديد الموقع</span>}</div>
            <details className="manual-location"><summary>إدخال الإحداثيات يدويًا</summary>
              <div className="pair"><label>خط العرض<input aria-label="خط العرض" dir="ltr" inputMode="decimal" value={lat} onChange={e => setLat(e.target.value)} /></label>
                <label>خط الطول<input aria-label="خط الطول" dir="ltr" inputMode="decimal" value={lng} onChange={e => setLng(e.target.value)} /></label></div>
              <button type="button" className="button secondary small" onClick={manualPosition}>تثبيت الموقع</button>
            </details>
            {locationError && <p className="error-note" role="alert">{locationError}</p>}
            {point && matched.length > 0 && <div className="nearby-list"><strong>بلاغات قريبة من الدبوس</strong>{matched.map(item => <p key={item.id}>{item.title} · {countLabel(item.report_count)} بلاغات مرتبطة</p>)}</div>}
          </section>
          <section className="panel form-card submit-card">
            <label className="checkbox-line"><input type="checkbox" checked={consent} onChange={event => { draftVersion.current += 1; setConsent(event.target.checked) }} /><span><ShieldCheck size={18} /> أوافق على تحليل وصف البلاغ وصورته عبر OpenAI أو Google Gemini لأغراض التقييم.</span></label>
            {busy && !review && <p className="inline-note" role="status">جارٍ فحص مسودة البلاغ. يمكنك التأكيد بعد ظهور النتيجة.</p>}
            {error && <p className="error-note" role="alert">{error}</p>}
            <div className="form-actions"><button className="button primary" type="submit" disabled={busy || photoBusy}>
              {busy ? 'جارٍ الفحص…' : 'فحص البلاغ قبل الإرسال'}
            </button><button className="button secondary" type="button" onClick={onCancel}>إلغاء</button></div>
          </section>
        </div>
      </form>
      {review && <Modal title="مراجعة البلاغ قبل الإرسال" close={() => { if (!busy) setReview(null) }}>
        <div className="detail-grid">
          <div><span>ملاءمة الوصف</span><strong>{fitLabel(review.result.description_fit)}</strong><p>{review.result.description_note || 'يمكنك الرجوع إلى الوصف وتعديله.'}</p></div>
          <div><span>ملاءمة الصورة</span><strong>{assessment?.quality ? qualityLabels[assessment.quality] : fitLabel(review.result.photo_fit)}</strong>
            {assessment?.quality_note && <p>{assessment.quality_note}</p>}</div>
        </div>
        {assessment?.summary && <p className="report-description">{assessment.summary}</p>}
        <div className="detail-grid">
          <div><span>نوع الطريق</span><strong>{roadLabels[review.draft.road]}</strong></div>
          <div><span>الخطورة الأولية</span><strong>{riskLabels[assessment?.risk ?? 'unknown']}</strong></div>
        </div>
        {needsChanges && <p className="error-note">عدّل الحقول المشار إليها، ثم أعد الفحص.</p>}
        {incomplete && !needsChanges && <p className="inline-note">{api.isDemo ? 'الفحص التلقائي يتطلب الوضع المتصل.' : 'تعذّر إكمال الفحص التلقائي. ارجع إلى البلاغ وأعد الفحص.'}</p>}
        {confirmError && <p className="error-note" role="alert">{confirmError}</p>}
        <div className="form-actions">
          {!needsChanges && (!incomplete || api.isDemo) && <button className="button primary" type="button" disabled={busy} onClick={() => void confirmDraft()}>{busy ? 'جارٍ حفظ البلاغ…' : 'تأكيد وإرسال البلاغ'}</button>}
          <button className="button secondary" type="button" disabled={busy} onClick={() => setReview(null)}>العودة للتعديل</button>
        </div>
      </Modal>}
    </section>
  )
}

function fitLabel(fit: DraftReview['photo_fit']) {
  switch (fit) {
    case 'suitable': return 'ملائم'
    case 'needs_changes': return 'يحتاج تعديلًا'
    case 'omitted': return 'تعذّر إرفاق صورة'
    case 'unavailable': return 'تعذّر الفحص'
  }
}
