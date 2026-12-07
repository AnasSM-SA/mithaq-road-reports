import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Session } from '@supabase/supabase-js'
import {
  Activity, Building2, CheckCircle2, ChevronLeft, CircleAlert, ClipboardList, HardHat, LayoutDashboard,
  ListFilter, LogIn, LogOut, MapPin, Menu, Plus, Search, ShieldCheck, TriangleAlert, UserRound, Wrench,
} from 'lucide-react'
import '@fontsource/ibm-plex-sans-arabic/400.css'
import '@fontsource/ibm-plex-sans-arabic/500.css'
import '@fontsource/ibm-plex-sans-arabic/600.css'
import '@fontsource/ibm-plex-sans-arabic/700.css'
import * as api from './api'
import { demoDistrict } from './demo'
import { CaseDetails, Modal, ReportDetails } from './Details'
import { MapPanel } from './MapPanel'
import { ReportForm } from './ReportForm'
import { Staff } from './Staff'
import { countLabel, formatDate, isResolved, reviewLabels, riskLabels, roadLabels, stageLabels, type Case, type District, type Report, type Risk, type Road } from './types'
import './style.css'

type Page = 'overview' | 'new' | 'reports' | 'staff'
type Filter = 'all' | 'active' | 'closed' | 'high'
const pages: Record<Page, { name: string; icon: typeof MapPin }> = {
  overview: { name: 'نظرة عامة', icon: LayoutDashboard },
  new: { name: 'بلاغ جديد', icon: Plus },
  reports: { name: 'بلاغاتي', icon: ClipboardList },
  staff: { name: 'مراجعة البلدية', icon: ShieldCheck },
}
const readPage = (): Page => {
  const hash = window.location.hash.slice(1)
  return Object.hasOwn(pages, hash) ? hash as Page : 'overview'
}
const filters: { id: Filter; label: string }[] = [
  { id: 'all', label: 'جميع الحفريات' }, { id: 'active', label: 'نشطة' }, { id: 'high', label: 'خطورة عالية' }, { id: 'closed', label: 'معالجة' },
]

function Brand() {
  return <div className="brand"><span className="brand-icon"><HardHat size={26} strokeWidth={1.9} /></span><div><strong>ميثاق</strong><small>بلاغات الحفريات</small></div></div>
}

function App() {
  const [page, setPage] = useState(readPage)
  const [allDistricts, setDistricts] = useState<District[]>(api.isDemo ? [demoDistrict] : [])
  const [districtId, setDistrictId] = useState(api.isDemo ? demoDistrict.id : '')
  const [cases, setCases] = useState<Case[]>([])
  const [caseId, setCaseId] = useState<string | null>(null)
  const [reportId, setReportId] = useState<string | null>(null)
  const [myReports, setReports] = useState<Report[]>([])
  const [staffReports, setStaffReports] = useState<Report[]>([])
  const [session, setSession] = useState<Session | null>(null)
  const [staffDistricts, setStaffDistricts] = useState<string[]>([])
  const [login, setLogin] = useState(false)
  const [mobileNav, setMobileNav] = useState(false)
  const [notice, setNotice] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [formVersion, setFormVersion] = useState(0)
  const currentDistrict = allDistricts.find(item => item.id === districtId) ?? allDistricts[0]
  const staff = staffDistricts.includes(districtId)
  const currentCase = cases.find(item => item.id === caseId)
  const currentReport = myReports.find(item => item.id === reportId)

  useEffect(() => {
    const change = () => { setPage(readPage()); setMobileNav(false); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])

  useEffect(() => {
    if (!api.supabase) return
    const { data } = api.supabase.auth.onAuthStateChange((_event, updated) => setSession(updated))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    let live = true
    api.districts().then(items => {
      if (!live) return
      setDistricts(items)
      setDistrictId(previous => items.some(item => item.id === previous) ? previous : items[0]?.id ?? '')
      if (!items.length) setLoading(false)
    }).catch(() => { if (live) { setLoading(false); setLoadError('تعذر تحميل الأحياء. تحقق من الاتصال وأعد تحميل الصفحة.') } })
    return () => { live = false }
  }, [])

  useEffect(() => {
    let live = true
    api.staffDistricts(session).then(value => { if (live) setStaffDistricts(value) })
      .catch(() => { if (live) setStaffDistricts([]) })
    return () => { live = false }
  }, [session])

  const refresh = useCallback(async () => {
    if (!districtId) return
    try {
      const [nextCases, nextReports, nextStaff] = await Promise.all([
        api.cases(districtId), api.reports(session), staff ? api.reports(session, true) : Promise.resolve([]),
      ])
      setCases(nextCases)
      setReports(nextReports)
      setStaffReports(nextStaff.filter(item => item.district_id === districtId))
      setLoadError('')
    } catch {
      setLoadError('تعذر تحديث البيانات. أعد المحاولة بعد التحقق من الاتصال.')
    } finally {
      setLoading(false)
    }
  }, [districtId, session, staff])

  useEffect(() => {
    void refresh()
    if (api.isDemo) return
    const timer = window.setInterval(() => { if (!document.hidden) void refresh() }, 7500)
    const visible = () => { if (!document.hidden) void refresh() }
    document.addEventListener('visibilitychange', visible)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visible) }
  }, [refresh])

  function go(target: Page) {
    if (window.location.hash === `#${target}`) setMobileNav(false)
    else window.location.hash = target
  }
  function startReport() { setFormVersion(value => value + 1); go('new') }
  function finishReport(report: Report) {
    setReports(rows => [report, ...rows.filter(row => row.id !== report.id)])
    setNotice(`استُلم بلاغك بنجاح. الرقم المرجعي ${report.reference}`)
    setReportId(report.id)
    go('reports')
    void refresh()
  }

  return (
    <div className="app">
      {mobileNav && <button className="mobile-shade" aria-label="إغلاق التنقل" onClick={() => setMobileNav(false)} />}
      <aside className={`sidebar ${mobileNav ? 'visible' : ''}`}>
        <a href="#overview" className="brand-link" aria-label="ميثاق، الصفحة الرئيسية"><Brand /></a>
        <nav aria-label="أقسام المنصة">{(Object.keys(pages) as Page[]).filter(item => item !== 'staff' || staff).map(item => {
          const Icon = pages[item].icon
          return <a key={item} href={`#${item}`} aria-current={page === item ? 'page' : undefined} onClick={() => setMobileNav(false)}><Icon size={20} />{pages[item].name}</a>
        })}</nav>
        <div className="sidebar-footer"><div className="sidebar-location"><span><Building2 size={18} /></span><div><strong>الرياض</strong><small>{currentDistrict?.name ?? 'الأحياء المدعومة'}</small></div></div>
          <p>{api.isDemo ? 'وضع تجريبي · بيانات توضيحية' : 'منصة الحي للبلاغات'}</p></div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-title"><button className="icon-button mobile-toggle" aria-label="فتح التنقل" onClick={() => setMobileNav(value => !value)}><Menu size={22} /></button><strong>{pages[page].name}</strong></div>
          <div className="topbar-actions">
            <label className="district-switch"><MapPin size={17} /><span className="sr-only">اختيار الحي</span>
              <select value={districtId} onChange={event => { setDistrictId(event.target.value); setCaseId(null) }} disabled={allDistricts.length < 2}>
                {allDistricts.length ? allDistricts.map(item => <option key={item.id} value={item.id}>{item.name}</option>) : <option value="">الحي</option>}
              </select>
            </label>
            {api.isDemo ? <span className="profile-chip" title="وضع تجريبي"><UserRound size={19} /></span> : session ?
              <button className="profile-chip" aria-label="تسجيل الخروج" title="تسجيل الخروج" onClick={() => {
                setReports([]); setStaffDistricts([]); setReportId(null); void api.supabase?.auth.signOut()
              }}><LogOut size={18} /></button> :
              <button className="button secondary small" onClick={() => setLogin(true)}><LogIn size={17} /> <span>دخول</span></button>}
          </div>
        </header>
        <main className="content">
          {loadError && <div className="error-note top-error" role="alert">{loadError} <button onClick={() => districtId ? void refresh() : window.location.reload()}>إعادة المحاولة</button></div>}
          {notice && page === 'reports' && <div className="success-note" role="status"><CheckCircle2 size={20} />{notice}<button className="button quiet small" onClick={() => setNotice('')}>إخفاء</button></div>}
          {page === 'overview' && <Overview district={currentDistrict} items={cases} loading={loading} onStart={startReport} onCase={setCaseId} />}
          {page === 'new' && (currentDistrict ? <ReportForm key={`${districtId}-${formVersion}`} district={currentDistrict} session={session} openLogin={() => setLogin(true)} onSaved={finishReport} onCancel={() => go('overview')} /> :
            <div className="panel empty">بانتظار تحميل نطاق الخدمة.</div>)}
          {page === 'reports' && <MyReports reports={myReports} canRead={api.isDemo || Boolean(session)} openLogin={() => setLogin(true)} onStart={startReport} onOpen={setReportId} />}
          {page === 'staff' && (staff ? <Staff reports={staffReports} cases={cases} refresh={() => void refresh()} /> : <div className="panel empty">هذه الصفحة متاحة للموظفين المصرح لهم.</div>)}
          <footer className="footer"><span>ميثاق · بلاغات الحفريات</span>
            {api.hasLiveConfiguration && <a href={api.isDemo ? './' : '?mode=demo'}>{api.isDemo ? 'العودة إلى المنصة' : 'عرض ببيانات تجريبية'}</a>}
            <span>{api.isDemo ? 'عرض تجريبي' : 'الرياض، المملكة العربية السعودية'}</span></footer>
        </main>
      </div>
      {currentCase && <CaseDetails item={currentCase} close={() => setCaseId(null)} />}
      {currentReport && <ReportDetails key={currentReport.id} report={currentReport} close={() => setReportId(null)} onChange={() => void refresh()} canEdit />}
      {login && <Login close={() => setLogin(false)} />}
    </div>
  )
}

function Overview({ district, items, loading, onStart, onCase }: { district?: District; items: Case[]; loading: boolean; onStart: () => void; onCase: (id: string) => void }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [risk, setRisk] = useState<Risk | ''>('')
  const [road, setRoad] = useState<Road | ''>('')
  const [search, setSearch] = useState('')
  const active = items.filter(item => !isResolved(item.stage))
  const high = active.filter(item => item.risk === 'high')
  const resolved = items.length - active.length
  const visible = items.filter(item =>
    (filter === 'all' || (filter === 'active' && !isResolved(item.stage)) || (filter === 'high' && item.risk === 'high' && !isResolved(item.stage)) ||
      (filter === 'closed' && isResolved(item.stage))) &&
    (!road || item.road === road) && (!risk || item.risk === risk) && (!search || (item.title + ' ' + roadLabels[item.road]).includes(search.trim())),
  )
  return (
    <>
      <section className="hero">
        <div className="hero-photo" />
        <div className="hero-body">
          <div className="hero-eyebrow"><span /> {district?.name ?? 'الرياض'}</div>
          <h1>بلاغات الحفريات في حيّك</h1>
          <p>أبلغ عن الحفريات، استعرض مواقعها، وتابع أعمال الإصلاح من البلاغ حتى الإغلاق.</p>
          <button className="button primary hero-button" onClick={onStart}><Plus size={21} /> تقديم بلاغ جديد</button>
        </div>
      </section>
      <div className="metrics">
        <Metric label="الحفريات المنشورة" count={items.length} icon={<MapPin size={21} />} color="blue" select={() => setFilter('all')} />
        <Metric label="خطورة عالية" count={high.length} icon={<TriangleAlert size={21} />} color="red" select={() => setFilter('high')} />
        <Metric label="قيد الإصلاح" count={items.filter(item => item.stage === 'repairing').length} icon={<Wrench size={21} />} color="gold" select={() => setFilter('active')} />
        <Metric label="تم الإصلاح" count={resolved} icon={<CheckCircle2 size={21} />} color="green" select={() => setFilter('closed')} />
      </div>
      <section className="district-area" aria-label="حفريات الحي">
        <div className="area-title"><div><h2>حفريات الحي</h2><p>استكشف المواقع وحالة الإصلاح.</p></div><div className="data-status"><i />{api.isDemo ? 'بيانات توضيحية' : 'تحديث مباشر'}</div></div>
        <div className="filters">
          <div className="tabs" aria-label="حالة الحفريات">{filters.map(item => <button key={item.id} aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.label}</button>)}</div>
          <div className="filter-fields">
            <label className="filter-select"><ListFilter size={16} /><span className="sr-only">الخطورة</span><select aria-label="تصفية حسب الخطورة" value={risk} onChange={e => setRisk(e.target.value as Risk | '')}>
              <option value="">كل مستويات الخطورة</option>{Object.entries(riskLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
            </select></label>
            <label className="filter-select"><span className="sr-only">نوع الطريق</span><select aria-label="تصفية حسب نوع الطريق" value={road} onChange={e => setRoad(e.target.value as Road | '')}>
              <option value="">جميع الطرق</option>{Object.entries(roadLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
            </select></label>
          </div>
        </div>
        <div className="district-layout">
          <div className="panel map-card"><div className="panel-heading"><h3><MapPin size={20} /> خريطة الحي</h3><span>{district?.name ?? 'الرياض'}</span></div>
            {district ? <MapPanel center={district} items={visible} onSelect={item => onCase(item.id)} /> : <div className="empty">بانتظار الخريطة…</div>}
          </div>
          <div className="panel list-card"><div className="panel-heading"><h3><Activity size={20} /> قائمة الحفريات</h3><span className="result-count">{countLabel(visible.length)} حالات</span></div>
            <label className="search-box"><Search size={17} /><input type="search" aria-label="البحث عن حفرية" placeholder="ابحث عن موقع أو شارع" value={search} onChange={e => setSearch(e.target.value)} /></label>
            <div className="case-list">
              {visible.map(item => <button className="case-card" key={item.id} onClick={() => onCase(item.id)}>
                <span className={`case-icon risk-${item.risk}`}><MapPin size={19} /></span>
                <span className="case-body"><strong>{item.title}</strong><small>{roadLabels[item.road]} <i /> {countLabel(item.report_count)} بلاغات</small>
                  <span className={`badge stage-${item.stage}`}>{stageLabels[item.stage]}</span></span>
                <ChevronLeft className="case-chevron" size={18} />
              </button>)}
              {!visible.length && <div className="empty"><MapPin size={25} /><strong>{loading ? 'جارٍ تحميل الحفريات…' : 'لا توجد حفريات مطابقة'}</strong><span>{loading ? '' : 'جرّب تغيير عوامل التصفية، أو قدّم بلاغًا عن موقع جديد.'}</span></div>}
            </div>
          </div>
        </div>
      </section>
    </>
  )
}

function Metric({ label, count, icon, color, select }: { label: string; count: number; icon: ReactNode; color: string; select: () => void }) {
  return <button className="metric panel" onClick={select}><span className={`metric-icon ${color}`}>{icon}</span><div><small>{label}</small><strong>{countLabel(count)}</strong></div></button>
}

function MyReports({ reports, canRead, openLogin, onStart, onOpen }: { reports: Report[]; canRead: boolean; openLogin: () => void; onStart: () => void; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const filtered = reports.filter(report => `${report.reference} ${report.description}`.toLowerCase().includes(query.trim().toLowerCase()))
  return <section>
    <div className="page-title split"><div><h1>بلاغاتي</h1><p>راجع البلاغات السابقة وتابع آخر تحديث لكل حالة.</p></div><button className="button primary" onClick={onStart}><Plus size={20} /> بلاغ جديد</button></div>
    <div className="panel staff-panel">
      {!canRead ? <div className="empty"><ClipboardList size={30} /><h2>سجّل الدخول لعرض بلاغاتك</h2><button className="button secondary" onClick={openLogin}>تسجيل الدخول</button></div> : <>
        <label className="search-box report-search"><Search size={18} /><input type="search" placeholder="ابحث بالرقم المرجعي أو الوصف" aria-label="البحث في البلاغات" value={query} onChange={e => setQuery(e.target.value)} /></label>
        {filtered.length ? <div className="staff-list">{filtered.map(report => <button className="staff-row" key={report.id} onClick={() => onOpen(report.id)}>
          <span><strong>{report.description}</strong><small><b dir="ltr">{report.reference}</b> · {formatDate(report.created_at)}</small></span>
          <span className="badge neutral">{reviewLabels[report.review]}</span><ChevronLeft size={17} /></button>)}</div> :
          <div className="empty"><ClipboardList size={28} /><strong>{query ? 'لا توجد نتائج مطابقة' : 'لا توجد بلاغات بعد'}</strong></div>}
      </>}
    </div>
  </section>
}

function Login({ close }: { close: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'guest' | 'signin' | 'signup'>('guest')
  const [attempt, setAttempt] = useState(() => ({ id: crypto.randomUUID(), secret: crypto.randomUUID() }))
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const isGuest = mode === 'guest'
  const signup = mode === 'signup'
  async function run(action: () => Promise<{ data: { session: Session | null }; error: Error | null }>) {
    setBusy(true); setStatus('')
    try {
      const response = await action()
      if (response.error) {
        const code = (response.error as { code?: string }).code
        setStatus(code === 'email_not_confirmed' ? 'هذا الحساب بانتظار تأكيد البريد. يمكنك اختيار الدخول التجريبي.' :
          code === 'invalid_credentials' ? 'تأكد من البريد الإلكتروني وكلمة المرور.' : 'تعذر تسجيل الدخول. تحقق من البيانات أو أعد المحاولة.')
      } else if (response.data.session) close()
      else setStatus('تحقق من رابط تأكيد التسجيل في بريدك الإلكتروني.')
    } catch (error) {
      setStatus(isGuest && error instanceof Error ? error.message : 'تعذر الاتصال بخدمة تسجيل الدخول.')
    }
    finally { setBusy(false) }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const auth = api.supabase?.auth
    if (!auth || busy) return
    const address = email.trim()
    void run(() => {
      if (isGuest) return api.signInGuest(address, attempt)
      if (signup) return auth.signUp({ email: address, password, options: { emailRedirectTo: window.location.origin } })
      return auth.signInWithPassword({ email: address, password })
    })
  }
  function changeMode(nextMode: typeof mode) {
    setMode(nextMode)
    setStatus('')
    setPassword('')
  }
  return <Modal title={isGuest ? 'دخول تجريبي' : signup ? 'إنشاء حساب' : 'تسجيل الدخول'} close={close}>
    <form className="staff-form login-form" onSubmit={submit}>
      {isGuest && <p className="muted">أدخل بريدك للتواصل وابدأ مباشرة. تُحفظ جلسة التجربة في هذا المتصفح.</p>}
      <label>البريد الإلكتروني<input type="email" autoComplete="email" maxLength={254} disabled={busy} required dir="ltr" value={email} onChange={event => {
        setEmail(event.target.value)
        if (isGuest) setAttempt({ id: crypto.randomUUID(), secret: crypto.randomUUID() })
      }} /></label>
      {!isGuest && <label>كلمة المرور<input type="password" minLength={8} autoComplete={signup ? 'new-password' : 'current-password'} disabled={busy} required dir="ltr" value={password} onChange={e => setPassword(e.target.value)} /></label>}
      {status && <p className="inline-note" role="status"><CircleAlert size={17} />{status}</p>}
      <div className="form-actions">
        <button className="button primary" type="submit" disabled={busy}>{busy ? 'جارٍ الدخول…' : isGuest ? 'متابعة بالبريد' : signup ? 'إنشاء الحساب' : 'دخول'}</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => changeMode(mode === 'signin' ? 'signup' : 'signin')}>{mode === 'signin' ? 'حساب جديد' : 'لديّ حساب'}</button>
      </div>
      {!isGuest && <button type="button" className="button quiet" disabled={busy} onClick={() => changeMode('guest')}>العودة للدخول التجريبي</button>}
    </form>
  </Modal>
}

createRoot(document.getElementById('root')!).render(<App />)
