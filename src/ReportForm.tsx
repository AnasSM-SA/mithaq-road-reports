import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Camera, Check, FileText, ImagePlus, LocateFixed, MapPin, ShieldCheck, X } from 'lucide-react'
import * as api from './api'
import { MapPanel } from './MapPanel'
import { preparePhoto } from './photos'
import { countLabel, qualityLabels, roadLabels, type District, type Point, type Report, type Road } from './types'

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
  const [checkingImage, setCheckingImage] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const [consent, setConsent] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const operation = useRef(0)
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

  useEffect(() => {
    if (!photo || !session || !consent) {
      setCheckingImage(false)
      return
    }
    let active = true
    setCheckingImage(true)
    api.inspectPhoto(photo).then(scan => {
      if (active && scan.quality) setQuality(`${qualityLabels[scan.quality]} · ${scan.quality_note ?? ''}`)
    }).catch(() => {
      if (active) setQuality(previous => `${previous} فحص الصورة بالذكاء الاصطناعي غير متاح حاليًا، ويمكن إرسال البلاغ للمراجعة.`.trim())
    }).finally(() => {
      if (active) setCheckingImage(false)
    })
    return () => { active = false }
  }, [photo, session?.user.id, consent])

  function setPosition(value: Point) {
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
      setPhoto(prepared.file)
      setPhotoOmitted(false)
      setQuality(prepared.qualityHint)
    } catch (err) {
      if (version === operation.current) setPhotoError((err as Error).message)
    } finally {
      if (version === operation.current) setPhotoBusy(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (description.trim().length < 10) { setError('أضف وصفًا من ١٠ أحرف على الأقل.'); return }
    if (!point) { setError('حدّد موقع الحفرة على الخريطة.'); return }
    if (!photo && !photoOmitted) { setError('أضف صورة أو اختر تعذر التصوير بأمان.'); return }
    if (!consent) { setError('أكّد الموافقة على معالجة بيانات البلاغ.'); return }
    if (!api.isDemo && !session) { openLogin(); return }
    setBusy(true)
    setError('')
    try {
      onSaved(await api.submit({ ...point, request_id: requestId, description: description.trim(), road, consent, photo }))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <div className="page-title"><h1>بلاغ جديد</h1><p>صِف الحفرية وحدّد موقعها ليتمكن فريق الصيانة من مراجعتها.</p></div>
      <form className="report-form" onSubmit={submit}>
        <div className="form-column">
          <section className="panel form-card">
            <div className="section-title"><span className="section-icon"><FileText size={21} /></span><div><h2>تفاصيل البلاغ</h2><p>ما الذي لاحظته في الموقع؟</p></div></div>
            <label className="field-label" htmlFor="description">وصف الحفرية</label>
            <textarea id="description" required minLength={10} maxLength={1000} rows={5} value={description}
              onChange={event => setDescription(event.target.value)} placeholder="مثال: حفرة مكشوفة قرب التقاطع تعيق حركة السيارات…" />
            <div className="field-hint">{countLabel(description.length)} / ١٬٠٠٠</div>
            <label className="field-label" htmlFor="report-road">نوع الطريق</label>
            <select id="report-road" value={road} onChange={event => setRoad(event.target.value as Road)}>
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
            {(photoBusy || checkingImage) && <p className="inline-note" role="status">جارٍ تجهيز الصورة وفحصها… يمكنك متابعة تعبئة البلاغ.</p>}
            {quality && <p className="inline-note" role="status">{quality}</p>}
            {photoError && <p className="error-note" role="alert">{photoError}</p>}
            {!photo && <label className="checkbox-line"><input type="checkbox" checked={photoOmitted} onChange={e => setPhotoOmitted(e.target.checked)} />يتعذر عليّ إرفاق صورة بأمان</label>}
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
            <label className="checkbox-line"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /><span><ShieldCheck size={18} /> أوافق على تحليل الصورة عبر OpenAI وتحليل الوصف عبر Google Gemini لأغراض التقييم.</span></label>
            {error && <p className="error-note" role="alert">{error}</p>}
            <div className="form-actions"><button className="button primary" type="submit" disabled={busy || photoBusy}>
              {busy ? 'جارٍ إرسال البلاغ…' : 'إرسال البلاغ'}
            </button><button className="button secondary" type="button" onClick={onCancel}>إلغاء</button></div>
          </section>
        </div>
      </form>
    </section>
  )
}
