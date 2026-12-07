import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { Crosshair, Layers, Minus, Plus } from 'lucide-react'
import 'leaflet/dist/leaflet.css'
import { isResolved, riskLabels, type Case, type Point } from './types'

type MapProps = {
  center: Point
  items?: Case[]
  selected?: string
  onSelect?: (item: Case) => void
  pin?: Point | null
  onPick?: (point: Point) => void
  compact?: boolean
}
const position = (point: Point): L.LatLngTuple => [point.lat, point.lng]
const noItems: Case[] = []

function drawDistrict(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width, height } = canvas
  ctx.fillStyle = '#e6ebe5'
  ctx.fillRect(0, 0, width, height)
  ctx.save()
  ctx.translate(width / 2, height / 2)
  ctx.rotate(-0.17)
  ctx.translate(-width / 2, -height / 2)
  for (let x = 35; x < width + 110; x += 49) {
    for (let y = 13; y < height + 100; y += 32) {
      ctx.fillStyle = (x + y) % 7 === 0 ? '#cbdcc3' : (x + y) % 5 === 0 ? '#dce2db' : '#dde4df'
      ctx.fillRect(x - 45, y - 29, 41, 24)
      ctx.fillStyle = '#e7ece6'
      ctx.fillRect(x - 39, y - 23, 9, 12)
      ctx.fillRect(x - 24, y - 23, 14, 12)
    }
  }
  const line = (points: [number, number][], color: string, thickness: number) => {
    ctx.beginPath()
    points.forEach(([x, y], index) => index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y))
    ctx.strokeStyle = color
    ctx.lineWidth = thickness
    ctx.lineJoin = 'round'
    ctx.stroke()
  }
  for (let x = -14; x < width + 110; x += 49) line([[x, -80], [x, height + 100]], '#f6f7f0', 4)
  for (let y = -19; y < height + 80; y += 32) line([[-110, y], [width + 110, y]], '#f6f7f0', 4)
  line([[-80, 140], [330, 140], [550, 160], [width + 90, 160]], '#bac5bd', 16)
  line([[-80, 140], [330, 140], [550, 160], [width + 90, 160]], '#fbf7e8', 12)
  line([[230, -100], [230, 140], [260, height + 90]], '#fbf7e8', 10)
  line([[665, -100], [665, 210], [730, height + 90]], '#fbf7e8', 10)
  ctx.restore()
}

export function MapPanel({ center, items = noItems, selected, onSelect, pin, onPick, compact }: MapProps) {
  const root = useRef<HTMLDivElement>(null)
  const background = useRef<HTMLCanvasElement>(null)
  const map = useRef<L.Map | null>(null)
  const markers = useRef<L.LayerGroup | null>(null)
  const callbacks = useRef({ onSelect, onPick })
  const [tilesReady, setTilesReady] = useState(false)
  const [hasMap, setHasMap] = useState(true)
  callbacks.current = { onSelect, onPick }

  useEffect(() => {
    if (background.current) drawDistrict(background.current)
  }, [])

  useEffect(() => {
    if (!root.current) return
    const widget = L.map(root.current, { zoomControl: false, scrollWheelZoom: false, attributionControl: false })
      .setView(position(center), 14)
    map.current = widget
    setTilesReady(false)
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© OpenStreetMap contributors',
    }).addTo(widget)
    tiles.on('tileload', () => setTilesReady(true))
    markers.current = L.layerGroup().addTo(widget)
    widget.on('click', event => callbacks.current.onPick?.(event.latlng))
    const resize = new ResizeObserver(() => widget.invalidateSize())
    resize.observe(root.current)
    return () => {
      resize.disconnect()
      widget.remove()
      map.current = null
      markers.current = null
    }
  }, [center.lat, center.lng])

  useEffect(() => {
    const layer = markers.current
    if (!layer) return
    layer.clearLayers()
    for (const item of items) {
      const state = isResolved(item.stage) ? 'resolved' : item.risk
      const icon = L.divIcon({
        className: 'case-map-icon',
        iconSize: [34, 34], iconAnchor: [17, 32],
        html: `<span class="map-pin ${state} ${selected === item.id ? 'chosen' : ''}"><i></i></span>`,
      })
      L.marker(position(item), { icon, title: `${item.title} — ${riskLabels[item.risk]}` })
        .addTo(layer).on('click', () => callbacks.current.onSelect?.(item))
    }
    if (pin) {
      const icon = L.divIcon({
        className: 'case-map-icon', iconSize: [36, 36], iconAnchor: [18, 35],
        html: '<span class="map-pin location"><i></i></span>',
      })
      L.marker(position(pin), { icon, title: 'موقع البلاغ', draggable: Boolean(onPick) })
        .addTo(layer).on('dragend', event => callbacks.current.onPick?.(event.target.getLatLng()))
    }
  }, [center.lat, center.lng, items, selected, pin, onPick])

  return (
    <div className={`map-box ${compact ? 'compact' : ''} ${!hasMap ? 'base-hidden' : ''}`} aria-label={compact ? 'خريطة تحديد الموقع' : 'خريطة الحفريات'}>
      <canvas ref={background} width={1000} height={510} className="map-background" aria-hidden="true" />
      <div ref={root} className={`leaflet-map ${compact ? 'pickable' : ''}`} />
      <div className="map-controls">
        <button aria-label="تكبير الخريطة" type="button" onClick={() => map.current?.zoomIn()}><Plus size={18} /></button>
        <button aria-label="تصغير الخريطة" type="button" onClick={() => map.current?.zoomOut()}><Minus size={18} /></button>
        <button aria-label="العودة إلى مركز الحي" type="button" onClick={() => map.current?.setView(position(pin ?? center), 14)}><Crosshair size={17} /></button>
        <button aria-label="تبديل طبقة الخريطة" type="button" aria-pressed={!hasMap} onClick={() => setHasMap(value => !value)}><Layers size={17} /></button>
      </div>
      {!compact && <div className="map-legend"><span><i className="legend-dot high" />عالية</span><span><i className="legend-dot medium" />متوسطة</span><span><i className="legend-dot low" />منخفضة</span><span><i className="legend-dot resolved" />تم الإصلاح</span></div>}
      <div className="map-attribution">
        {tilesReady && hasMap ? <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> : 'خريطة خلفية توضيحية'}
      </div>
    </div>
  )
}
