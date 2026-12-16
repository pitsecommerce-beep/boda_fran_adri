import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AdminLayout from '@/components/admin/AdminLayout'
import type { Guest, GuestGroup, SeatingTable, SeatAssignment, LayoutElement, LayoutElementKind, RSVP } from '@/types'
import {
  listGuests,
  listGuestGroups,
  createGuestGroup,
  updateGuestGroup,
  deleteGuestGroup,
  listSeatingTables,
  createSeatingTable,
  updateSeatingTable,
  deleteSeatingTable,
  listSeatAssignments,
  assignGuestToTable,
  removeGuestFromTable,
  updateSeatNumbers,
  isSeatNumberSupported,
  updateGuest,
  listRSVPs,
  listLayoutElements,
  createLayoutElement,
  updateLayoutElement,
  deleteLayoutElement,
} from '@/lib/supabase'
import {
  SEAT_R, seatPositions, resolveSeats, tableRadius, occupantKey, occupantHost,
  type Occupant, type ResolvedTable, type HostEntry,
} from '@/components/seating/geometry'
import RunnerFigure, { type Runner } from '@/components/seating/RunnerFigure'
import TableDetailModal, { type PersonInfo, type Candidate } from '@/components/seating/TableDetailModal'
import GuestPanel from '@/components/seating/GuestPanel'
import { EMPTY_FILTERS, activeFilterCount, type Filters, type GuestRow, type RsvpStatus } from '@/components/seating/filters'
import { downloadSeatingExcel, printSeatingPlan, type SeatingReport, type ReportPerson } from '@/components/seating/exportSeating'

const GROUP_COLORS = [
  '#B8966E', '#7A9E82', '#6B2437', '#4A90D9', '#D4A96A',
  '#9B59B6', '#E67E22', '#1ABC9C', '#E74C3C', '#3498DB',
  '#2ECC71', '#F39C12', '#8E44AD', '#16A085', '#C0392B',
]

const TABLE_DEFAULTS: Record<SeatingTable['shape'], { width: number; height: number; capacity: number }> = {
  circle: { width: 120, height: 120, capacity: 10 },
  square: { width: 120, height: 120, capacity: 8 },
  rectangle: { width: 240, height: 90, capacity: 12 },
}

const ELEMENT_KINDS: Record<LayoutElementKind, { label: string; icon: string; width: number; height: number; bg: string; border: string }> = {
  dance_floor: { label: 'Pista de baile', icon: '💃', width: 320, height: 240, bg: 'repeating-conic-gradient(#e9dfcf 0% 25%, #f7f2ea 0% 50%) 0 0 / 40px 40px', border: '#B8966E' },
  dj: { label: 'DJ', icon: '🎧', width: 160, height: 90, bg: '#2C2012', border: '#2C2012' },
  bar: { label: 'Barra', icon: '🍸', width: 220, height: 70, bg: '#E8DCC8', border: '#B8966E' },
  stage: { label: 'Escenario', icon: '🎤', width: 280, height: 120, bg: '#D9CBB4', border: '#8C6F4E' },
  entrance: { label: 'Entrada', icon: '🚪', width: 120, height: 60, bg: '#DCE8DE', border: '#7A9E82' },
  cake: { label: 'Pastel', icon: '🎂', width: 100, height: 100, bg: '#F6E3E8', border: '#C9879A' },
  photo: { label: 'Fotos', icon: '📸', width: 140, height: 100, bg: '#E3ECF6', border: '#4A90D9' },
  other: { label: 'Otro', icon: '📍', width: 160, height: 120, bg: '#F2EEE7', border: '#B8966E' },
}

const LOCAL_ELEMENTS_KEY = 'seating_layout_elements'
const MIN_ZOOM = 0.2
const MAX_ZOOM = 2.5
const GRID = 10
const snap = (v: number) => Math.round(v / GRID) * GRID
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))
const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? n
const byName = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' })

type View = { x: number; y: number; zoom: number }
type Interaction =
  | { kind: 'pan'; sx: number; sy: number; ox: number; oy: number; moved: boolean }
  | { kind: 'table' | 'element'; id: string; dx: number; dy: number; x: number; y: number; moved: boolean }
  | { kind: 'tableResize' | 'elementResize'; id: string; x0: number; y0: number; w: number; h: number; square: boolean; moved: boolean }

type Plan = { tableId: string; guestIds: string[]; seat?: number | null }

export default function AdminSeatingPage() {
  // ── Data ──────────────────────────────────────────────────────────
  const [guests, setGuests] = useState<Guest[]>([])
  const [groups, setGroups] = useState<GuestGroup[]>([])
  const [tables, setTables] = useState<SeatingTable[]>([])
  const [assignments, setAssignments] = useState<SeatAssignment[]>([])
  const [rsvps, setRsvps] = useState<RSVP[]>([])
  const [elements, setElements] = useState<LayoutElement[]>([])
  const [elementsLocal, setElementsLocal] = useState(false)
  const [seatNumbersOk, setSeatNumbersOk] = useState(true)
  const [loading, setLoading] = useState(true)

  // ── UI state ──────────────────────────────────────────────────────
  const [tab, setTab] = useState<'plan' | 'groups'>('plan')
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)
  const [selectedGuests, setSelectedGuests] = useState<Set<string>>(new Set())
  const [selectedTable, setSelectedTable] = useState<string | null>(null)
  const [selectedElement, setSelectedElement] = useState<string | null>(null)
  const [detailTable, setDetailTable] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [locating, setLocating] = useState<string | null>(null)
  const [runners, setRunners] = useState<Runner[]>([])
  const [popping, setPopping] = useState<Set<string>>(new Set())
  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'warn' } | null>(null)
  const [showExport, setShowExport] = useState(false)
  const [view, setView] = useState<View>({ x: 40, y: 40, zoom: 0.8 })
  const [panning, setPanning] = useState(false)

  const [showGroupModal, setShowGroupModal] = useState(false)
  const [editingGroup, setEditingGroup] = useState<GuestGroup | null>(null)
  const [groupName, setGroupName] = useState('')
  const [groupColor, setGroupColor] = useState(GROUP_COLORS[0])
  const [groupSearch, setGroupSearch] = useState('')

  const [showTableModal, setShowTableModal] = useState(false)
  const [editingTable, setEditingTable] = useState<SeatingTable | null>(null)
  const [tableName, setTableName] = useState('')
  const [tableShape, setTableShape] = useState<SeatingTable['shape']>('circle')
  const [tableCapacity, setTableCapacity] = useState(10)
  const [tableW, setTableW] = useState(120)
  const [tableH, setTableH] = useState(120)

  const [showElementModal, setShowElementModal] = useState(false)
  const [editingElement, setEditingElement] = useState<LayoutElement | null>(null)
  const [elementKind, setElementKind] = useState<LayoutElementKind>('dance_floor')
  const [elementLabel, setElementLabel] = useState(ELEMENT_KINDS.dance_floor.label)

  const viewportRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef(view)
  const interRef = useRef<Interaction | null>(null)
  const lastTap = useRef<{ id: string; t: number } | null>(null)
  const runnerSeq = useRef(0)
  const didFit = useRef(false)

  useEffect(() => { viewRef.current = view }, [view])

  const showToast = useCallback((msg: string, tone: 'info' | 'warn' = 'info') => {
    setToast({ msg, tone })
    window.setTimeout(() => setToast(t => (t?.msg === msg ? null : t)), 4200)
  }, [])

  // ── Load (silent after the first time: no flashing) ──────────────
  const loadData = useCallback(async () => {
    const [g, gr, t, a, r, el] = await Promise.all([
      listGuests(), listGuestGroups(), listSeatingTables(), listSeatAssignments(), listRSVPs(), listLayoutElements(),
    ])
    setGuests(g)
    setGroups(gr)
    setTables(t)
    setAssignments(a)
    setRsvps(r)
    if (el) {
      setElements(el)
      setElementsLocal(false)
    } else {
      try { setElements(JSON.parse(localStorage.getItem(LOCAL_ELEMENTS_KEY) ?? '[]') as LayoutElement[]) } catch { setElements([]) }
      setElementsLocal(true)
    }
    setSeatNumbersOk(isSeatNumberSupported() && (a.length === 0 || 'seat_number' in a[0]))
    setLoading(false)
  }, [])

  useEffect(() => {
    const id = requestAnimationFrame(() => { void loadData() })
    return () => cancelAnimationFrame(id)
  }, [loadData])

  // ── Derived data ──────────────────────────────────────────────────
  const guestMap = useMemo(() => Object.fromEntries(guests.map(g => [g.id, g])) as Record<string, Guest>, [guests])
  const groupMap = useMemo(() => Object.fromEntries(groups.map(g => [g.id, g])) as Record<string, GuestGroup>, [groups])
  const tableMap = useMemo(() => Object.fromEntries(tables.map(t => [t.id, t])) as Record<string, SeatingTable>, [tables])

  const rsvpByGuest = useMemo(() => {
    const m: Record<string, RSVP> = {}
    for (const r of rsvps) if (!m[r.guest_id]) m[r.guest_id] = r // list comes newest first
    return m
  }, [rsvps])

  const statusOf = useCallback((g: Guest): RsvpStatus => {
    const r = rsvpByGuest[g.id]
    return r ? (r.attending ? 'confirmed' : 'declined') : 'pending'
  }, [rsvpByGuest])

  /** Companions that need a seat: confirmed count, or the maximum allowed while pending. */
  const companionsOf = useCallback((g: Guest | undefined): number => {
    if (!g) return 0
    const r = rsvpByGuest[g.id]
    if (r) return r.attending ? Math.max(0, r.companion_count ?? 0) : 0
    return Math.max(0, g.max_companions ?? 0)
  }, [rsvpByGuest])

  const seatsNeeded = useCallback((id: string) => 1 + companionsOf(guestMap[id]), [companionsOf, guestMap])

  const assignmentsByTable = useMemo(() => {
    const m: Record<string, SeatAssignment[]> = {}
    for (const a of assignments) (m[a.table_id] ??= []).push(a)
    return m
  }, [assignments])

  const resolveFor = useCallback((table: SeatingTable, list: SeatAssignment[]): ResolvedTable =>
    resolveSeats(table.capacity, list.map(a => ({ guestId: a.guest_id, seat: a.seat_number, companions: companionsOf(guestMap[a.guest_id]) }))),
  [companionsOf, guestMap])

  const resolved = useMemo(() => {
    const m: Record<string, ResolvedTable> = {}
    for (const t of tables) m[t.id] = resolveFor(t, assignmentsByTable[t.id] ?? [])
    return m
  }, [tables, assignmentsByTable, resolveFor])

  const tableOfGuest = useMemo(() => {
    const m: Record<string, string> = {}
    for (const a of assignments) m[a.guest_id] = a.table_id
    return m
  }, [assignments])

  const familySize = useMemo(() => {
    const m: Record<string, number> = {}
    for (const g of guests) if (g.family_id) m[g.family_id] = (m[g.family_id] ?? 0) + 1
    return m
  }, [guests])

  const allRows: GuestRow[] = useMemo(() => guests.map(g => {
    const tId = tableOfGuest[g.id]
    const t = tId ? tableMap[tId] : null
    return {
      guest: g,
      group: g.group_id ? groupMap[g.group_id] ?? null : null,
      status: statusOf(g),
      companions: companionsOf(g),
      tableName: t?.name ?? null,
      seatNo: t ? resolved[t.id]?.hostSeat[g.id] ?? null : null,
      familySize: g.family_id ? familySize[g.family_id] ?? 1 : 1,
    }
  }).sort((a, b) => byName(a.guest.name, b.guest.name)), [guests, tableOfGuest, tableMap, groupMap, statusOf, companionsOf, resolved, familySize])

  const filteredRows = useMemo(() => {
    const f = filters
    const q = f.search.trim().toLowerCase()
    return allRows.filter(r => {
      const g = r.guest
      if (q && !g.name.toLowerCase().includes(q)) return false
      if (f.side.length && !f.side.includes(g.side ?? 'none')) return false
      if (f.rsvp.length && !f.rsvp.includes(r.status)) return false
      if (f.delivered.length && !f.delivered.includes(g.invitation_delivered ? 'yes' : 'no')) return false
      if (f.seat.length && !f.seat.includes(r.tableName ? 'seated' : 'unseated')) return false
      if (f.groups.length && !f.groups.includes(g.group_id ?? 'none')) return false
      return true
    })
  }, [allRows, filters])

  const filtering = activeFilterCount(filters) > 0
  const matchSet = useMemo(() => new Set(filteredRows.map(r => r.guest.id)), [filteredRows])
  const runningKeys = useMemo(() => new Set(runners.map(r => r.occupantKey)), [runners])

  const personInfo = useCallback((o: Occupant): PersonInfo => {
    const host = guestMap[occupantHost(o)]
    const color = (host?.group_id && groupMap[host.group_id]?.color) || '#B8966E'
    const status = host ? statusOf(host) : 'pending'
    if (o.kind === 'companion') {
      return { name: `Acompañante de ${host?.name ?? ''}`, short: '+1', color, companion: true, hostName: host?.name ?? '', side: host?.side ?? null, status, diet: '' }
    }
    return {
      name: host?.name ?? '', short: host ? firstName(host.name) : '', color, companion: false,
      side: host?.side ?? null, status, diet: (host && rsvpByGuest[host.id]?.dietary_notes) || '',
    }
  }, [guestMap, groupMap, statusOf, rsvpByGuest])

  // ── Stats ─────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    const attending = guests.filter(g => statusOf(g) !== 'declined')
    const expectedPeople = attending.reduce((s, g) => s + 1 + companionsOf(g), 0)
    const seatedPeople = tables.reduce((s, t) => s + (resolved[t.id]?.occupied ?? 0), 0)
    const capacity = tables.reduce((s, t) => s + t.capacity, 0)
    const unseated = attending.filter(g => !tableOfGuest[g.id]).length
    const overfull = tables.filter(t => (resolved[t.id]?.overflow.length ?? 0) > 0)
    const declinedSeated = guests.filter(g => statusOf(g) === 'declined' && tableOfGuest[g.id])
    return { expectedPeople, seatedPeople, capacity, unseated, overfull, declinedSeated }
  }, [guests, tables, resolved, statusOf, companionsOf, tableOfGuest])

  const selectedTableObj = selectedTable ? tableMap[selectedTable] : undefined
  const selectedElementObj = elements.find(el => el.id === selectedElement)
  const selectedSeats = useMemo(() => [...selectedGuests].reduce((s, id) => s + seatsNeeded(id), 0), [selectedGuests, seatsNeeded])

  // ── View: pan & zoom without scrollbars ───────────────────────────
  const toCanvas = (clientX: number, clientY: number) => {
    const vp = viewportRef.current
    const v = viewRef.current
    if (!vp) return { x: 0, y: 0 }
    const rect = vp.getBoundingClientRect()
    return { x: (clientX - rect.left - v.x) / v.zoom, y: (clientY - rect.top - v.y) / v.zoom }
  }

  const zoomAround = useCallback((factorOrZoom: { factor?: number; zoom?: number }, clientX?: number, clientY?: number) => {
    const vp = viewportRef.current
    if (!vp) return
    const rect = vp.getBoundingClientRect()
    const px = clientX !== undefined ? clientX - rect.left : rect.width / 2
    const py = clientY !== undefined ? clientY - rect.top : rect.height / 2
    setView(v => {
      const z = clampZoom(factorOrZoom.zoom ?? v.zoom * (factorOrZoom.factor ?? 1))
      const k = z / v.zoom
      return { zoom: z, x: px - (px - v.x) * k, y: py - (py - v.y) * k }
    })
  }, [])

  const contentBounds = useCallback(() => {
    const boxes = [
      ...tables.map(t => ({ x: t.x - 50, y: t.y - 50, w: t.width + 100, h: t.height + 100 })),
      ...elements.map(e => ({ x: e.x, y: e.y, w: e.width, h: e.height })),
    ]
    if (!boxes.length) return null
    const minX = Math.min(...boxes.map(b => b.x)), minY = Math.min(...boxes.map(b => b.y))
    const maxX = Math.max(...boxes.map(b => b.x + b.w)), maxY = Math.max(...boxes.map(b => b.y + b.h))
    return { minX, minY, w: maxX - minX, h: maxY - minY }
  }, [tables, elements])

  const fitToContent = useCallback(() => {
    const vp = viewportRef.current
    const b = contentBounds()
    if (!vp) return
    if (!b) { setView({ x: 40, y: 40, zoom: 0.8 }); return }
    const z = clampZoom(Math.min(1.3, Math.min(vp.clientWidth / b.w, vp.clientHeight / b.h) * 0.9))
    setView({ zoom: z, x: (vp.clientWidth - b.w * z) / 2 - b.minX * z, y: (vp.clientHeight - b.h * z) / 2 - b.minY * z })
  }, [contentBounds])

  const centerOn = useCallback((cx: number, cy: number, minZoom = 0.9) => {
    const vp = viewportRef.current
    if (!vp) return
    setView(v => {
      const z = Math.max(v.zoom, minZoom)
      return { zoom: z, x: vp.clientWidth / 2 - cx * z, y: vp.clientHeight / 2 - cy * z }
    })
  }, [])

  const hasViewport = !loading && tab === 'plan'

  // Fit once after the first load
  useEffect(() => {
    if (!hasViewport || didFit.current) return
    didFit.current = true
    const id = requestAnimationFrame(() => fitToContent())
    return () => cancelAnimationFrame(id)
  }, [hasViewport, fitToContent])

  // Trackpad: two fingers pan, pinch zooms. Mouse wheel: scroll pans, Ctrl/⌘ zooms.
  useEffect(() => {
    const vp = viewportRef.current
    if (!vp) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? vp.clientHeight : 1
      if (e.ctrlKey || e.metaKey) {
        zoomAround({ factor: Math.exp(-Math.max(-30, Math.min(30, e.deltaY * unit)) * 0.009) }, e.clientX, e.clientY)
      } else {
        const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit
        const dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit
        setView(v => ({ ...v, x: v.x - dx, y: v.y - dy }))
      }
    }
    let gestureStart = 1
    type GestureEv = Event & { scale: number; clientX: number; clientY: number }
    const onGestureStart = (e: Event) => { e.preventDefault(); gestureStart = viewRef.current.zoom }
    const onGestureChange = (e: Event) => {
      e.preventDefault()
      const g = e as GestureEv
      zoomAround({ zoom: gestureStart * g.scale }, g.clientX, g.clientY)
    }
    vp.addEventListener('wheel', onWheel, { passive: false })
    vp.addEventListener('gesturestart', onGestureStart)
    vp.addEventListener('gesturechange', onGestureChange)
    return () => {
      vp.removeEventListener('wheel', onWheel)
      vp.removeEventListener('gesturestart', onGestureStart)
      vp.removeEventListener('gesturechange', onGestureChange)
    }
  }, [hasViewport, zoomAround])

  // ── Pointer interactions (pan, move, resize) ─────────────────────
  const persistElementChange = async (id: string, updates: Partial<LayoutElement>) => {
    if (elementsLocal) {
      setElements(prev => {
        const next = prev.map(el => el.id === id ? { ...el, ...updates } : el)
        localStorage.setItem(LOCAL_ELEMENTS_KEY, JSON.stringify(next))
        return next
      })
    } else {
      await updateLayoutElement(id, updates)
    }
  }

  const onPointerMove = (ev: PointerEvent) => {
    const it = interRef.current
    if (!it) return
    if (it.kind === 'pan') {
      const dx = ev.clientX - it.sx, dy = ev.clientY - it.sy
      if (Math.abs(dx) + Math.abs(dy) > 3) it.moved = true
      setView(v => ({ ...v, x: it.ox + dx, y: it.oy + dy }))
      return
    }
    const pt = toCanvas(ev.clientX, ev.clientY)
    if (it.kind === 'table' || it.kind === 'element') {
      const x = snap(pt.x - it.dx), y = snap(pt.y - it.dy)
      if (x === it.x && y === it.y) return
      it.moved = true
      it.x = x; it.y = y
      if (it.kind === 'table') setTables(prev => prev.map(t => t.id === it.id ? { ...t, x, y } : t))
      else setElements(prev => prev.map(e => e.id === it.id ? { ...e, x, y } : e))
      return
    }
    if (it.kind !== 'tableResize' && it.kind !== 'elementResize') return
    let w = Math.max(it.kind === 'tableResize' ? 50 : 40, snap(pt.x - it.x0))
    let h = Math.max(it.kind === 'tableResize' ? 50 : 30, snap(pt.y - it.y0))
    if (it.square) { w = h = Math.max(w, h) }
    if (w === it.w && h === it.h) return
    it.moved = true
    it.w = w; it.h = h
    if (it.kind === 'tableResize') setTables(prev => prev.map(t => t.id === it.id ? { ...t, width: w, height: h } : t))
    else setElements(prev => prev.map(e => e.id === it.id ? { ...e, width: w, height: h } : e))
  }

  const onPointerUp = (ev: PointerEvent) => {
    const it = interRef.current
    interRef.current = null
    setPanning(false)
    window.removeEventListener('pointermove', onPointerMove)
    if (!it) return
    if (it.kind === 'pan') {
      if (!it.moved) { setSelectedTable(null); setSelectedElement(null) }
      return
    }
    if (!it.moved) {
      if (it.kind === 'table') {
        const now = ev.timeStamp
        if (lastTap.current?.id === it.id && now - lastTap.current.t < 380) {
          setDetailTable(it.id)
          lastTap.current = null
        } else {
          lastTap.current = { id: it.id, t: now }
        }
      }
      return
    }
    if (it.kind === 'table') void updateSeatingTable(it.id, { x: it.x, y: it.y })
    if (it.kind === 'tableResize') void updateSeatingTable(it.id, { width: it.w, height: it.h })
    if (it.kind === 'element') void persistElementChange(it.id, { x: it.x, y: it.y })
    if (it.kind === 'elementResize') void persistElementChange(it.id, { width: it.w, height: it.h })
  }

  const begin = (e: React.PointerEvent, it: Interaction) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    interRef.current = it
    if (it.kind === 'pan') setPanning(true)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp, { once: true })
  }

  const startPan = (e: React.PointerEvent) => {
    begin(e, { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y, moved: false })
  }

  const startTableDrag = (e: React.PointerEvent, t: SeatingTable) => {
    const pt = toCanvas(e.clientX, e.clientY)
    setSelectedTable(t.id)
    setSelectedElement(null)
    begin(e, { kind: 'table', id: t.id, dx: pt.x - t.x, dy: pt.y - t.y, x: t.x, y: t.y, moved: false })
  }

  const startElementDrag = (e: React.PointerEvent, el: LayoutElement) => {
    const pt = toCanvas(e.clientX, e.clientY)
    setSelectedElement(el.id)
    setSelectedTable(null)
    begin(e, { kind: 'element', id: el.id, dx: pt.x - el.x, dy: pt.y - el.y, x: el.x, y: el.y, moved: false })
  }

  // ── Seating logic ─────────────────────────────────────────────────
  /** Seats several guests (with runners). Moves them from other tables if needed. */
  const applyPlans = async (plans: Plan[]) => {
    const vp = viewportRef.current
    const v = viewRef.current
    const spawn = vp
      ? { x: (vp.clientWidth - 30 - v.x) / v.zoom, y: (vp.clientHeight / 2 - v.y) / v.zoom }
      : { x: 0, y: 0 }

    let next = assignments.slice()
    const newRunners: Runner[] = []
    const seatUpdates: { guestId: string; seat: number }[] = []
    const inserts: { guestId: string; tableId: string; seat: number | null }[] = []
    const skipped: string[] = []
    let order = 0

    for (const plan of plans) {
      const table = tableMap[plan.tableId]
      if (!table) continue
      const moving = new Set(plan.guestIds)
      next = next.filter(a => !(moving.has(a.guest_id) && a.table_id !== plan.tableId))
      const current = next.filter(a => a.table_id === plan.tableId)
      const already = new Set(current.map(a => a.guest_id))
      const before = resolveFor(table, current)
      let free = table.capacity - before.occupied
      const toAdd: string[] = []
      for (const id of plan.guestIds) {
        if (already.has(id)) continue
        const need = seatsNeeded(id)
        if (need <= free) { toAdd.push(id); free -= need } else skipped.push(id)
      }
      if (!toAdd.length) continue

      const hosts: HostEntry[] = [
        ...current.map(a => ({ guestId: a.guest_id, seat: before.hostSeat[a.guest_id] ?? null, companions: companionsOf(guestMap[a.guest_id]) })),
        ...toAdd.map(id => ({ guestId: id, seat: toAdd.length === 1 && plan.seat != null && !before.seats[plan.seat] ? plan.seat : null, companions: companionsOf(guestMap[id]) })),
      ]
      const after = resolveSeats(table.capacity, hosts)
      const pts = seatPositions(table)

      // Existing guests keep their place but store it explicitly
      next = next.map(a => {
        if (a.table_id !== plan.tableId) return a
        const s = after.hostSeat[a.guest_id] ?? null
        if (s != null && s !== a.seat_number) seatUpdates.push({ guestId: a.guest_id, seat: s })
        return { ...a, seat_number: s }
      })
      for (const id of toAdd) {
        const s = after.hostSeat[id] ?? null
        next.push({ id: `tmp-${id}`, guest_id: id, table_id: plan.tableId, seat_number: s, created_at: new Date().toISOString() })
        inserts.push({ guestId: id, tableId: plan.tableId, seat: s })
        const g = guestMap[id]
        const color = (g?.group_id && groupMap[g.group_id]?.color) || '#6B2437'
        after.seats.forEach((occ, i) => {
          if (!occ || occupantHost(occ) !== id) return
          const k = ++runnerSeq.current
          newRunners.push({
            key: `r${k}`, occupantKey: occupantKey(occ),
            label: g ? firstName(g.name) : '', color, companion: occ.kind === 'companion',
            from: { x: spawn.x, y: spawn.y + ((order % 5) - 2) * 26 },
            to: { x: pts[i].x, y: pts[i].y },
            delay: Math.min(order, 30) * 140,
          })
          order++
        })
      }
    }

    if (skipped.length) {
      showToast(`${skipped.length} invitado${skipped.length !== 1 ? 's' : ''} no cupieron (cuentan sus acompañantes).`, 'warn')
    }
    if (!inserts.length) return

    const seated = new Set(inserts.map(i => i.guestId))
    setAssignments(next)
    setRunners(prev => [...prev.filter(r => !newRunners.some(n => n.occupantKey === r.occupantKey)), ...newRunners])
    setSelectedGuests(prev => new Set([...prev].filter(id => !seated.has(id))))

    const results = await Promise.all(inserts.map(i => assignGuestToTable(i.guestId, i.tableId, i.seat)))
    const upd = await updateSeatNumbers(seatUpdates)
    if (results.some(r => r.error) || upd.error) {
      showToast('No se pudieron guardar algunos cambios. Se recargó el plano.', 'warn')
      void loadData()
    }
    setSeatNumbersOk(isSeatNumberSupported())
  }

  const seatGuests = (guestIds: string[], tableId: string, seat: number | null = null) => {
    // Keep families and groups next to each other
    const ids = guestIds.filter(id => guestMap[id]).sort((a, b) => {
      const ga = guestMap[a], gb = guestMap[b]
      return byName(ga.group_id ?? '~', gb.group_id ?? '~') || byName(ga.family_id ?? ga.id, gb.family_id ?? gb.id) || byName(ga.name, gb.name)
    })
    void applyPlans([{ tableId, guestIds: ids, seat }])
  }

  /** Distributes the selection over tables with room, keeping families and groups together. */
  const autoSeat = () => {
    const ids = [...selectedGuests].filter(id => guestMap[id] && !tableOfGuest[id] && statusOf(guestMap[id]) !== 'declined')
    if (!ids.length) { showToast('Selecciona invitados sin mesa (que no hayan declinado).'); return }
    const clusters = new Map<string, string[]>()
    for (const id of ids) {
      const g = guestMap[id]
      const k = g.family_id ?? g.id
      if (!clusters.has(k)) clusters.set(k, [])
      clusters.get(k)!.push(id)
    }
    const groupKey = (id: string) => guestMap[id].group_id ?? ''
    const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
    // Grouped clusters first (bigger groups first), ungrouped at the end
    const groupNeed: Record<string, number> = {}
    for (const id of ids) { const k = groupKey(id); if (k) groupNeed[k] = (groupNeed[k] ?? 0) + seatsNeeded(id) }
    const list = [...clusters.values()].sort((a, b) => {
      const ka = groupKey(a[0]), kb = groupKey(b[0])
      if (!ka !== !kb) return ka ? -1 : 1
      return (groupNeed[kb] ?? 0) - (groupNeed[ka] ?? 0) || cmp(ka, kb) || b.length - a.length
    })
    const free: Record<string, number> = {}
    const groupsAt: Record<string, Record<string, number>> = {}
    for (const t of tables) {
      free[t.id] = t.capacity - (resolved[t.id]?.occupied ?? 0)
      groupsAt[t.id] = {}
      for (const a of assignmentsByTable[t.id] ?? []) {
        const gid = guestMap[a.guest_id]?.group_id
        if (gid) groupsAt[t.id][gid] = (groupsAt[t.id][gid] ?? 0) + 1
      }
    }
    const plan: Record<string, string[]> = {}
    let last: string | null = selectedTable
    let skipped = 0
    for (const cl of list) {
      const need = cl.reduce((s, id) => s + seatsNeeded(id), 0)
      const gid = groupKey(cl[0])
      const remaining = gid ? groupNeed[gid] : need
      const options = tables.filter(t => free[t.id] >= need)
      if (!options.length) { skipped += cl.length; continue }
      const score = (t: SeatingTable) =>
        (gid ? (groupsAt[t.id][gid] ?? 0) * 100 : 0) +            // where the group already sits
        (free[t.id] >= remaining ? 60 : 0) +                       // room for the whole group
        (t.id === last ? 30 : 0) -                                 // keep filling the same table
        Math.abs(free[t.id] - remaining) / 100                     // best fit
      options.sort((a, b) => score(b) - score(a))
      const t = options[0]
      ;(plan[t.id] ??= []).push(...cl)
      free[t.id] -= need
      if (gid) { groupsAt[t.id][gid] = (groupsAt[t.id][gid] ?? 0) + cl.length; groupNeed[gid] -= need }
      last = t.id
    }
    if (skipped) showToast(`${skipped} invitado${skipped !== 1 ? 's' : ''} no cupieron en ninguna mesa.`, 'warn')
    void applyPlans(Object.entries(plan).map(([tableId, guestIds]) => ({ tableId, guestIds })))
  }

  const removeGuests = async (ids: string[]) => {
    const set = new Set(ids)
    setAssignments(prev => prev.filter(a => !set.has(a.guest_id)))
    const res = await Promise.all(ids.map(id => removeGuestFromTable(id)))
    if (res.some(r => r.error)) void loadData()
  }

  /** Moves a guest to another seat of its table; swaps if the seat belongs to someone else. */
  const moveHost = async (hostId: string, seat: number) => {
    const tableId = tableOfGuest[hostId]
    const table = tableId ? tableMap[tableId] : null
    if (!table) return
    const r = resolved[table.id]
    const list = assignmentsByTable[table.id] ?? []
    const from = r.hostSeat[hostId]
    const occ = r.seats[seat]
    const other = occ ? occupantHost(occ) : null
    if (other === hostId) return
    const want: Record<string, number | null> = {}
    for (const a of list) want[a.guest_id] = r.hostSeat[a.guest_id] ?? null
    want[hostId] = seat
    if (other) want[other] = from ?? null
    const hosts: HostEntry[] = list.map(a => ({ guestId: a.guest_id, seat: want[a.guest_id], companions: companionsOf(guestMap[a.guest_id]) }))
    // The moved guest wins its seat; the rest keep theirs when possible
    const placed = resolveSeats(table.capacity, hosts, hostId)
    const updates: { guestId: string; seat: number }[] = []
    for (const a of list) {
      const s = placed.hostSeat[a.guest_id]
      if (s != null && s !== a.seat_number) updates.push({ guestId: a.guest_id, seat: s })
    }
    setAssignments(prev => prev.map(a => a.table_id === table.id ? { ...a, seat_number: placed.hostSeat[a.guest_id] ?? null } : a))
    const res = await updateSeatNumbers(updates)
    if (res.error) void loadData()
    setSeatNumbersOk(isSeatNumberSupported())
  }

  const handleRunnerDone = useCallback((r: Runner) => {
    setRunners(prev => prev.filter(x => x.key !== r.key))
    setPopping(prev => new Set(prev).add(r.occupantKey))
    window.setTimeout(() => setPopping(prev => { const n = new Set(prev); n.delete(r.occupantKey); return n }), 700)
  }, [])

  // ── Guest drag from the list ──────────────────────────────────────
  const handleGuestDragStart = (e: React.DragEvent, guestId: string) => {
    const ids = selectedGuests.has(guestId) ? [...selectedGuests] : [guestId]
    e.dataTransfer.setData('application/x-guests', ids.join(','))
    e.dataTransfer.setData('text/plain', ids.join(','))
    e.dataTransfer.effectAllowed = 'move'
    const ghost = document.createElement('div')
    const g = guestMap[guestId]
    ghost.textContent = ids.length > 1 ? `${ids.length} invitados` : g?.name ?? ''
    ghost.style.cssText = 'position:absolute;top:-1000px;padding:6px 14px;border-radius:999px;background:#2C2012;color:white;font:600 12px Montserrat,sans-serif;box-shadow:0 4px 12px rgba(0,0,0,.25)'
    document.body.appendChild(ghost)
    e.dataTransfer.setDragImage(ghost, 20, 16)
    window.setTimeout(() => ghost.remove(), 0)
  }

  const readDropIds = (e: React.DragEvent) =>
    (e.dataTransfer.getData('application/x-guests') || e.dataTransfer.getData('text/plain') || '').split(',').filter(id => guestMap[id])

  const handleTableDrop = (e: React.DragEvent, tableId: string, seat: number | null = null) => {
    e.preventDefault()
    e.stopPropagation()
    setDropTarget(null)
    const ids = readDropIds(e)
    if (ids.length) seatGuests(ids, tableId, ids.length === 1 ? seat : null)
  }

  const locateGuest = (guestId: string) => {
    const tId = tableOfGuest[guestId]
    const t = tId ? tableMap[tId] : null
    if (!t) return
    setSelectedTable(t.id)
    setSelectedElement(null)
    centerOn(t.x + t.width / 2, t.y + t.height / 2)
    setLocating(t.id)
    window.setTimeout(() => setLocating(l => (l === t.id ? null : l)), 2800)
  }

  const selectFamily = (guestId: string) => {
    const fam = guestMap[guestId]?.family_id
    if (!fam) return
    setSelectedGuests(prev => new Set([...prev, ...guests.filter(g => g.family_id === fam).map(g => g.id)]))
  }

  // ── Groups ────────────────────────────────────────────────────────
  const handleSaveGroup = async () => {
    if (!groupName.trim()) return
    if (editingGroup) await updateGuestGroup(editingGroup.id, { name: groupName.trim(), color: groupColor })
    else await createGuestGroup({ name: groupName.trim(), color: groupColor })
    setShowGroupModal(false)
    setEditingGroup(null)
    setGroupName('')
    setGroupColor(GROUP_COLORS[0])
    void loadData()
  }

  const handleDeleteGroup = async (id: string) => {
    await deleteGuestGroup(id)
    void loadData()
  }

  const handleAssignGroup = async (guestId: string, groupId: string | null) => {
    setGuests(prev => prev.map(g => g.id === guestId ? { ...g, group_id: groupId } : g))
    await updateGuest(guestId, { group_id: groupId })
  }

  // ── Tables ────────────────────────────────────────────────────────
  const nextTableName = () => {
    const nums = tables.map(t => /^Mesa (\d+)$/i.exec(t.name)?.[1]).filter(Boolean).map(Number)
    return `Mesa ${nums.length ? Math.max(...nums) + 1 : tables.length + 1}`
  }

  const viewCenter = () => {
    const vp = viewportRef.current
    const v = viewRef.current
    if (!vp) return { x: 300, y: 300 }
    return { x: (vp.clientWidth / 2 - v.x) / v.zoom, y: (vp.clientHeight / 2 - v.y) / v.zoom }
  }

  const openNewTable = () => {
    setEditingTable(null)
    setTableName(nextTableName())
    setTableShape('circle')
    setTableCapacity(TABLE_DEFAULTS.circle.capacity)
    setTableW(TABLE_DEFAULTS.circle.width)
    setTableH(TABLE_DEFAULTS.circle.height)
    setShowTableModal(true)
  }

  const openEditTable = (t: SeatingTable) => {
    setEditingTable(t)
    setTableName(t.name)
    setTableShape(t.shape)
    setTableCapacity(t.capacity)
    setTableW(t.width)
    setTableH(t.height)
    setShowTableModal(true)
  }

  const handleSaveTable = async () => {
    if (!tableName.trim()) return
    const data = { name: tableName.trim(), shape: tableShape, capacity: tableCapacity, width: tableW, height: tableShape === 'square' ? tableW : tableH }
    if (editingTable) {
      setTables(prev => prev.map(t => t.id === editingTable.id ? { ...t, ...data } : t))
      setShowTableModal(false)
      await updateSeatingTable(editingTable.id, data)
    } else {
      const c = viewCenter()
      setShowTableModal(false)
      const created = await createSeatingTable({ ...data, x: snap(c.x - data.width / 2), y: snap(c.y - data.height / 2), rotation: 0 })
      if (created) { setTables(prev => [...prev, created]); setSelectedTable(created.id) }
      else showToast('No se pudo crear la mesa.', 'warn')
    }
    setEditingTable(null)
  }

  const duplicateTable = async (t: SeatingTable) => {
    const created = await createSeatingTable({
      name: nextTableName(), shape: t.shape, capacity: t.capacity,
      x: t.x + t.width + 90, y: t.y, width: t.width, height: t.height, rotation: 0,
    })
    if (created) { setTables(prev => [...prev, created]); setSelectedTable(created.id) }
  }

  const handleDeleteTable = async (t: SeatingTable) => {
    const n = (assignmentsByTable[t.id] ?? []).length
    if (n > 0 && !window.confirm(`${t.name} tiene ${n} invitado${n !== 1 ? 's' : ''}. ¿Eliminarla? Quedarán sin mesa.`)) return
    setTables(prev => prev.filter(x => x.id !== t.id))
    setAssignments(prev => prev.filter(a => a.table_id !== t.id))
    if (selectedTable === t.id) setSelectedTable(null)
    await deleteSeatingTable(t.id)
  }

  // ── Layout elements ───────────────────────────────────────────────
  const handleSaveElement = async () => {
    const label = elementLabel.trim() || ELEMENT_KINDS[elementKind].label
    if (editingElement) {
      setElements(prev => prev.map(el => el.id === editingElement.id ? { ...el, kind: elementKind, label } : el))
      setShowElementModal(false)
      await persistElementChange(editingElement.id, { kind: elementKind, label })
    } else {
      const def = ELEMENT_KINDS[elementKind]
      const c = viewCenter()
      const base = { kind: elementKind, label, x: snap(c.x - def.width / 2), y: snap(c.y - def.height / 2), width: def.width, height: def.height }
      setShowElementModal(false)
      if (elementsLocal) {
        const created: LayoutElement = { ...base, id: crypto.randomUUID(), created_at: new Date().toISOString() }
        setElements(prev => { const next = [...prev, created]; localStorage.setItem(LOCAL_ELEMENTS_KEY, JSON.stringify(next)); return next })
        setSelectedElement(created.id)
      } else {
        const created = await createLayoutElement(base)
        if (created) { setElements(prev => [...prev, created]); setSelectedElement(created.id) }
      }
    }
    setEditingElement(null)
  }

  const handleDeleteElement = async (id: string) => {
    setElements(prev => {
      const next = prev.filter(el => el.id !== id)
      if (elementsLocal) localStorage.setItem(LOCAL_ELEMENTS_KEY, JSON.stringify(next))
      return next
    })
    if (selectedElement === id) setSelectedElement(null)
    if (!elementsLocal) await deleteLayoutElement(id)
  }

  // ── Keyboard shortcuts ────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (showTableModal || showElementModal || showGroupModal || detailTable) return
      if (e.key === 'Escape') { setSelectedTable(null); setSelectedElement(null); setSelectedGuests(new Set()) }
      if (e.key === 'Enter' && selectedTable) setDetailTable(selectedTable)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showTableModal, showElementModal, showGroupModal, detailTable, selectedTable])

  // ── Export ────────────────────────────────────────────────────────
  const buildReport = (): SeatingReport => {
    const person = (o: Occupant): ReportPerson => {
      const pi = personInfo(o)
      const host = guestMap[occupantHost(o)]
      return {
        name: pi.companion ? `Acompañante de ${pi.hostName}` : pi.name,
        note: pi.companion ? `Acompañante de ${pi.hostName}` : '',
        companion: pi.companion,
        side: pi.side === 'bride' ? 'Novia' : pi.side === 'groom' ? 'Novio' : '',
        group: host?.group_id ? groupMap[host.group_id]?.name ?? '' : '',
        status: { confirmed: 'Confirmado', pending: 'Pendiente', declined: 'No asiste' }[pi.status],
        diet: pi.diet,
      }
    }
    const sorted = tables.slice().sort((a, b) => byName(a.name, b.name) || a.name.length - b.name.length)
    return {
      title: 'Plan de mesas',
      tables: sorted.map(t => ({
        table: t,
        seats: (resolved[t.id]?.seats ?? []).map(o => (o ? person(o) : null)),
        overflow: (resolved[t.id]?.overflow ?? []).map(person),
      })),
      elements: elements.map(e => ({ ...e, icon: (ELEMENT_KINDS[e.kind] ?? ELEMENT_KINDS.other).icon })),
      unseated: guests.filter(g => !tableOfGuest[g.id] && statusOf(g) !== 'declined').map(g => ({
        name: g.name, note: companionsOf(g) ? `+${companionsOf(g)}` : '', companion: false,
        side: g.side === 'bride' ? 'Novia' : g.side === 'groom' ? 'Novio' : '',
        group: g.group_id ? groupMap[g.group_id]?.name ?? '' : '',
        status: { confirmed: 'Confirmado', pending: 'Pendiente', declined: 'No asiste' }[statusOf(g)], diet: '',
      })),
    }
  }

  // ── Detail modal data ─────────────────────────────────────────────
  const detailObj = detailTable ? tableMap[detailTable] : undefined
  const candidates: Candidate[] = useMemo(() => {
    if (!detailTable) return []
    return allRows
      .filter(r => !r.tableName && r.status !== 'declined')
      .map(r => ({
        id: r.guest.id, name: r.guest.name, color: r.group?.color ?? '#B8966E', seatsNeeded: 1 + r.companions,
        detail: [r.companions ? `+${r.companions}` : '', r.guest.side === 'bride' ? 'Novia' : r.guest.side === 'groom' ? 'Novio' : ''].filter(Boolean).join(' · '),
      }))
  }, [detailTable, allRows])

  // ── Render ────────────────────────────────────────────────────────
  if (loading) {
    return (
      <AdminLayout title="Plano de Mesas" wide>
        <div className="text-center py-16 font-serif italic" style={{ color: 'var(--color-muted)' }}>Cargando...</div>
      </AdminLayout>
    )
  }

  const renderElement = (el: LayoutElement) => {
    const def = ELEMENT_KINDS[el.kind] ?? ELEMENT_KINDS.other
    const isSel = selectedElement === el.id
    const dark = el.kind === 'dj'
    return (
      <div key={el.id}
        onPointerDown={e => startElementDrag(e, el)}
        onDoubleClick={e => { e.stopPropagation(); setEditingElement(el); setElementKind(el.kind); setElementLabel(el.label); setShowElementModal(true) }}
        style={{
          position: 'absolute', left: el.x, top: el.y, width: el.width, height: el.height,
          background: def.bg, border: `2px ${isSel ? 'solid' : 'dashed'} ${isSel ? 'var(--color-wine)' : def.border}`,
          borderRadius: 18, zIndex: 0, userSelect: 'none', touchAction: 'none',
          cursor: 'grab',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4,
          boxShadow: isSel ? '0 8px 28px rgba(107,36,55,0.18)' : '0 1px 0 rgba(0,0,0,0.02)', opacity: 0.95,
        }}>
        <span style={{ fontSize: Math.min(40, Math.max(16, Math.min(el.width, el.height) / 3)), lineHeight: 1 }}>{def.icon}</span>
        <span className="font-sans font-semibold" style={{
          fontSize: 12, color: dark ? 'white' : 'var(--color-dark)', textAlign: 'center', padding: '1px 8px',
          background: dark ? 'transparent' : 'rgba(255,255,255,0.8)', borderRadius: 999, letterSpacing: '.02em',
        }}>{el.label}</span>
        {isSel && <ResizeHandle onPointerDown={e => begin(e, { kind: 'elementResize', id: el.id, x0: el.x, y0: el.y, w: el.width, h: el.height, square: false, moved: false })} />}
      </div>
    )
  }

  const renderTable = (table: SeatingTable) => {
    const r = resolved[table.id]
    const pts = seatPositions(table)
    const isSel = selectedTable === table.id
    const over = (r?.overflow.length ?? 0) > 0
    const occupied = r?.occupied ?? 0
    const full = !over && occupied >= table.capacity
    const hasMatch = filtering && r?.seats.some(o => o && matchSet.has(occupantHost(o)))
    const borderColor = over ? '#A4372A' : isSel ? 'var(--color-wine)' : full ? 'var(--color-sage)' : 'var(--color-gold-light)'
    const pct = Math.min(1, occupied / Math.max(1, table.capacity))

    return (
      <div key={table.id}>
        {pts.map((p, i) => {
          const occ = r?.seats[i] ?? null
          const key = occ ? occupantKey(occ) : null
          const visible = occ && !runningKeys.has(key!)
          const pi = visible ? personInfo(occ) : null
          const dim = filtering && occ && !matchSet.has(occupantHost(occ))
          const pop = key ? popping.has(key) : false
          const c = Math.cos(p.angle)
          const align = c > 0.35 ? 'left' : c < -0.35 ? 'right' : 'center'
          const lx = p.x + Math.cos(p.angle) * (SEAT_R + 5)
          const ly = p.y + Math.sin(p.angle) * (SEAT_R + 5)
          return (
            <div key={i} style={{ opacity: dim ? 0.22 : 1, transition: 'opacity .25s' }}>
              {pop && <span className="seat-ripple" style={{ position: 'absolute', left: p.x - SEAT_R, top: p.y - SEAT_R, width: SEAT_R * 2, height: SEAT_R * 2, borderRadius: '50%', background: pi?.color ?? 'var(--color-gold)', pointerEvents: 'none' }} />}
              <div
                title={pi ? pi.name : `Asiento ${i + 1} libre`}
                className={pop ? 'seat-pop' : undefined}
                onDragOver={e => { e.preventDefault(); e.stopPropagation(); setDropTarget(table.id) }}
                onDrop={e => handleTableDrop(e, table.id, occ ? null : i)}
                style={{
                  position: 'absolute', left: p.x - SEAT_R, top: p.y - SEAT_R,
                  width: SEAT_R * 2, height: SEAT_R * 2, borderRadius: '50%',
                  background: pi ? (pi.companion ? `${pi.color}70` : pi.color) : 'white',
                  border: pi ? '2px solid white' : '1.5px dashed var(--color-gold-light)',
                  boxShadow: pi ? '0 2px 5px rgba(44,32,18,0.22)' : 'none',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: pi ? 'white' : 'var(--color-gold-light)', fontSize: 9, fontWeight: 700, fontFamily: 'var(--font-sans)',
                }}>
                {pi ? (pi.companion ? '+' : pi.short.charAt(0).toUpperCase()) : i + 1}
              </div>
              {pi && !pi.companion && (
                <span style={{
                  position: 'absolute', left: lx, top: ly, pointerEvents: 'none',
                  transform: `translate(${align === 'left' ? '0' : align === 'right' ? '-100%' : '-50%'}, -50%)`,
                  fontSize: 10, fontFamily: 'var(--font-sans)', fontWeight: 600, color: 'var(--color-dark)', whiteSpace: 'nowrap',
                  background: 'rgba(255,255,255,0.85)', padding: '0 4px', borderRadius: 4,
                }}>
                  {pi.short}
                </span>
              )}
            </div>
          )
        })}

        <div
          className={`${dropTarget === table.id ? 'drop-target' : ''} ${locating === table.id ? 'table-locate' : ''}`}
          onPointerDown={e => startTableDrag(e, table)}
          onDragOver={e => { e.preventDefault(); e.stopPropagation(); setDropTarget(table.id) }}
          onDragLeave={() => setDropTarget(d => (d === table.id ? null : d))}
          onDrop={e => handleTableDrop(e, table.id)}
          style={{
            position: 'absolute', left: table.x, top: table.y, width: table.width, height: table.height,
            background: isSel ? '#FBF4EC' : 'white', border: `2px solid ${borderColor}`, borderRadius: tableRadius(table.shape),
            cursor: 'grab', touchAction: 'none',
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3,
            boxShadow: isSel ? '0 10px 30px rgba(107,36,55,0.18)' : hasMatch ? '0 0 0 6px rgba(184,150,110,0.25)' : '0 3px 12px rgba(44,32,18,0.07)',
            zIndex: isSel ? 10 : 1, userSelect: 'none',
          }}>
          <span className="font-serif font-semibold" style={{ fontSize: 15, color: 'var(--color-dark)', lineHeight: 1.05, textAlign: 'center', padding: '0 6px' }}>
            {table.name}
          </span>
          <span className="font-sans" style={{ fontSize: 10, color: over ? '#A4372A' : 'var(--color-muted)', fontWeight: over ? 700 : 500 }}>
            {occupied}/{table.capacity}{over ? ' · sobrecupo' : ''}
          </span>
          <span style={{ width: Math.min(60, table.width * 0.5), height: 3, borderRadius: 2, background: 'var(--color-khaki)', overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${pct * 100}%`, background: over ? '#A4372A' : full ? 'var(--color-sage)' : 'var(--color-gold)', transition: 'width .4s' }} />
          </span>
          {isSel && <ResizeHandle inset={table.shape === 'circle' ? table.width * 0.146 : 0} onPointerDown={e => begin(e, { kind: 'tableResize', id: table.id, x0: table.x, y0: table.y, w: table.width, h: table.height, square: table.shape === 'square', moved: false })} />}
        </div>
      </div>
    )
  }

  const gridSize = 28 * view.zoom
  const seatedPct = stats.expectedPeople ? Math.min(100, Math.round((stats.seatedPeople / stats.expectedPeople) * 100)) : 0
  const groupList = groupSearch
    ? guests.filter(g => g.name.toLowerCase().includes(groupSearch.toLowerCase())).sort((a, b) => byName(a.name, b.name))
    : guests.filter(g => !g.group_id).sort((a, b) => byName(a.name, b.name))

  return (
    <AdminLayout title="Plano de Mesas" wide>
      {/* Summary */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-3 px-4 py-2 rounded-2xl bg-white" style={{ border: '1px solid var(--color-border)' }}>
          <div>
            <p className="font-sans text-[10px] uppercase tracking-wider" style={{ color: 'var(--color-muted)' }}>Personas sentadas</p>
            <p className="font-serif text-xl leading-none mt-0.5" style={{ color: 'var(--color-dark)' }}>
              {stats.seatedPeople}<span className="text-sm" style={{ color: 'var(--color-muted)' }}> / {stats.expectedPeople}</span>
            </p>
          </div>
          <div className="w-28 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--color-khaki)' }}>
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${seatedPct}%`, background: 'var(--color-sage)' }} />
          </div>
          <span className="font-sans text-xs font-semibold" style={{ color: 'var(--color-sage)' }}>{seatedPct}%</span>
        </div>
        {[
          { label: 'Mesas', value: String(tables.length) },
          { label: 'Lugares', value: `${stats.seatedPeople}/${stats.capacity}` },
        ].map(s => (
          <div key={s.label} className="px-4 py-2 rounded-2xl bg-white" style={{ border: '1px solid var(--color-border)' }}>
            <p className="font-sans text-[10px] uppercase tracking-wider" style={{ color: 'var(--color-muted)' }}>{s.label}</p>
            <p className="font-serif text-xl leading-none mt-0.5" style={{ color: 'var(--color-dark)' }}>{s.value}</p>
          </div>
        ))}
        <button onClick={() => setFilters({ ...EMPTY_FILTERS, seat: ['unseated'], rsvp: ['confirmed', 'pending'] })}
          className="px-4 py-2 rounded-2xl text-left transition-shadow hover:shadow-md"
          style={{ background: stats.unseated ? '#FBF1DC' : '#E4EFE6', border: `1px solid ${stats.unseated ? '#E9D3A6' : '#C3DCC8'}` }}
          title="Ver invitados sin mesa">
          <p className="font-sans text-[10px] uppercase tracking-wider" style={{ color: stats.unseated ? '#8A6417' : '#2F6B3E' }}>Sin mesa</p>
          <p className="font-serif text-xl leading-none mt-0.5" style={{ color: stats.unseated ? '#8A6417' : '#2F6B3E' }}>{stats.unseated}</p>
        </button>
        {(stats.overfull.length > 0 || stats.declinedSeated.length > 0) && (
          <div className="px-3 py-2 rounded-2xl font-sans text-[11px] space-y-0.5" style={{ background: '#A4372A0D', border: '1px solid #A4372A33', color: '#A4372A' }}>
            {stats.overfull.length > 0 && (
              <p>Sobrecupo: {stats.overfull.map(t => (
                <button key={t.id} onClick={() => { setSelectedTable(t.id); centerOn(t.x + t.width / 2, t.y + t.height / 2) }} className="underline underline-offset-2 mr-1">{t.name}</button>
              ))}</p>
            )}
            {stats.declinedSeated.length > 0 && (
              <p>
                <button onClick={() => setFilters({ ...EMPTY_FILTERS, seat: ['seated'], rsvp: ['declined'] })} className="underline underline-offset-2">
                  {stats.declinedSeated.length} sentado{stats.declinedSeated.length !== 1 ? 's' : ''} que no asistirá{stats.declinedSeated.length !== 1 ? 'n' : ''}
                </button>
              </p>
            )}
          </div>
        )}
        <span className="flex-1" />
        <div className="relative">
          <button onClick={() => setShowExport(s => !s)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl font-sans text-xs font-semibold"
            style={{ background: 'var(--color-dark)', color: 'white' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></svg>
            Descargar
          </button>
          {showExport && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setShowExport(false)} />
              <div className="absolute right-0 mt-2 w-72 rounded-2xl bg-white p-2 z-40 shadow-xl" style={{ border: '1px solid var(--color-border)' }}>
                <button onClick={() => { setShowExport(false); printSeatingPlan(buildReport()) }}
                  className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[var(--color-surface)]">
                  <p className="font-sans text-xs font-semibold" style={{ color: 'var(--color-dark)' }}>PDF para organizadores</p>
                  <p className="font-sans text-[11px]" style={{ color: 'var(--color-muted)' }}>Plano general, una hoja por mesa con asientos numerados y directorio alfabético. Elige “Guardar como PDF”.</p>
                </button>
                <button onClick={() => { setShowExport(false); downloadSeatingExcel(buildReport()) }}
                  className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[var(--color-surface)]">
                  <p className="font-sans text-xs font-semibold" style={{ color: 'var(--color-dark)' }}>Excel</p>
                  <p className="font-sans text-[11px]" style={{ color: 'var(--color-muted)' }}>Por mesa y asiento, alfabético, resumen de mesas y sin mesa.</p>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="inline-flex gap-1 mb-4 p-1 rounded-2xl" style={{ background: 'var(--color-khaki)' }}>
        {(['plan', 'groups'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className="px-5 py-2 rounded-xl font-sans text-sm transition-all"
            style={{
              background: tab === t ? 'white' : 'transparent', color: 'var(--color-dark)', fontWeight: tab === t ? 600 : 400,
              boxShadow: tab === t ? '0 1px 4px rgba(0,0,0,0.08)' : 'none',
            }}>
            {t === 'plan' ? 'Plano de mesas' : 'Grupos de invitados'}
          </button>
        ))}
      </div>

      {tab === 'plan' && (
        <div className="flex flex-col lg:flex-row gap-4" style={{ height: 'calc(100vh - 290px)', minHeight: 520 }}>
          {/* Canvas */}
          <div className="relative flex-1 min-w-0 min-h-[420px] rounded-3xl overflow-hidden" style={{ border: '1px solid var(--color-border)', boxShadow: '0 4px 24px rgba(44,32,18,0.05)' }}>
            <div
              ref={viewportRef}
              onPointerDown={startPan}
              onDragOver={e => e.preventDefault()}
              onDragLeave={e => { if (e.currentTarget === e.target) setDropTarget(null) }}
              className="absolute inset-0"
              style={{
                cursor: panning ? 'grabbing' : 'default', touchAction: 'none', overscrollBehavior: 'contain',
                background: '#FCFAF6',
                backgroundImage: 'radial-gradient(circle, rgba(184,150,110,0.28) 1px, transparent 1.2px)',
                backgroundSize: `${gridSize}px ${gridSize}px`,
                backgroundPosition: `${view.x}px ${view.y}px`,
              }}>
              <div style={{ position: 'absolute', left: 0, top: 0, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, transformOrigin: '0 0' }}>
                {elements.map(renderElement)}
                {tables.map(renderTable)}
                {runners.map(r => <RunnerFigure key={r.key} runner={r} onDone={handleRunnerDone} />)}
              </div>

              {tables.length === 0 && elements.length === 0 && (
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <p className="font-serif text-2xl mb-2" style={{ color: 'var(--color-muted)' }}>Tu salón está vacío</p>
                  <p className="font-sans text-sm" style={{ color: 'var(--color-muted)' }}>Agrega mesas y elementos como la pista o el DJ para empezar</p>
                </div>
              )}
            </div>

            {/* Floating toolbar */}
            <div className="absolute top-3 left-3 flex items-center gap-1.5 p-1.5 rounded-2xl bg-white/95 backdrop-blur shadow-md" style={{ border: '1px solid var(--color-border)' }}>
              <ToolButton primary onClick={openNewTable}>+ Mesa</ToolButton>
              <ToolButton onClick={() => { setEditingElement(null); setElementKind('dance_floor'); setElementLabel(ELEMENT_KINDS.dance_floor.label); setShowElementModal(true) }}>+ Elemento</ToolButton>
            </div>

            <div className="absolute top-3 right-3 flex items-center gap-0.5 p-1 rounded-2xl bg-white/95 backdrop-blur shadow-md" style={{ border: '1px solid var(--color-border)' }}>
              <ToolButton onClick={() => zoomAround({ factor: 1 / 1.2 })} title="Alejar">−</ToolButton>
              <button onClick={() => zoomAround({ zoom: 1 })} className="font-sans text-xs w-12 text-center" style={{ color: 'var(--color-muted)' }} title="100%">
                {Math.round(view.zoom * 100)}%
              </button>
              <ToolButton onClick={() => zoomAround({ factor: 1.2 })} title="Acercar">+</ToolButton>
              <span className="w-px h-5 mx-1" style={{ background: 'var(--color-border)' }} />
              <ToolButton onClick={fitToContent} title="Ver todo el salón">Ver todo</ToolButton>
            </div>

            {/* Inspector for the selected table / element */}
            {selectedTableObj && (
              <div className="absolute bottom-3 left-3 flex items-center gap-2 pl-4 pr-1.5 py-1.5 rounded-2xl bg-white/95 backdrop-blur shadow-lg" style={{ border: '1px solid var(--color-border)' }}>
                <div className="mr-1">
                  <p className="font-serif text-base leading-none" style={{ color: 'var(--color-dark)' }}>{selectedTableObj.name}</p>
                  <p className="font-sans text-[10px] mt-0.5" style={{ color: 'var(--color-muted)' }}>
                    {resolved[selectedTableObj.id]?.occupied ?? 0}/{selectedTableObj.capacity} lugares · {Math.round(selectedTableObj.width)}×{Math.round(selectedTableObj.height)}
                  </p>
                </div>
                <ToolButton primary onClick={() => setDetailTable(selectedTableObj.id)}>Acomodar asientos</ToolButton>
                <ToolButton onClick={() => openEditTable(selectedTableObj)}>Editar</ToolButton>
                <ToolButton onClick={() => void duplicateTable(selectedTableObj)}>Duplicar</ToolButton>
                <ToolButton danger onClick={() => void handleDeleteTable(selectedTableObj)}>Eliminar</ToolButton>
              </div>
            )}
            {selectedElementObj && (
              <div className="absolute bottom-3 left-3 flex items-center gap-2 pl-4 pr-1.5 py-1.5 rounded-2xl bg-white/95 backdrop-blur shadow-lg" style={{ border: '1px solid var(--color-border)' }}>
                <p className="font-serif text-base mr-1" style={{ color: 'var(--color-dark)' }}>{(ELEMENT_KINDS[selectedElementObj.kind] ?? ELEMENT_KINDS.other).icon} {selectedElementObj.label}</p>
                <ToolButton onClick={() => { setEditingElement(selectedElementObj); setElementKind(selectedElementObj.kind); setElementLabel(selectedElementObj.label); setShowElementModal(true) }}>Editar</ToolButton>
                <ToolButton danger onClick={() => void handleDeleteElement(selectedElementObj.id)}>Eliminar</ToolButton>
              </div>
            )}

            {!selectedTableObj && !selectedElementObj && (
              <p className="absolute bottom-3 left-4 font-sans text-[11px] pointer-events-none px-3 py-1.5 rounded-full bg-white/80" style={{ color: 'var(--color-muted)' }}>
                Dos dedos para moverte · pellizca para zoom · doble clic en una mesa para acomodar asientos
              </p>
            )}

            {(!seatNumbersOk || (elementsLocal && elements.length > 0)) && (
              <div className="absolute top-16 left-3 right-3 sm:right-auto sm:max-w-md px-3 py-2 rounded-xl font-sans text-[11px]" style={{ background: '#FBF1DC', border: '1px solid #E9D3A6', color: '#8A6417' }}>
                {!seatNumbersOk && <p>Falta la columna de asientos en Supabase: el orden dentro de cada mesa no se guardará hasta ejecutar el SQL.</p>}
                {elementsLocal && elements.length > 0 && <p>Los elementos del plano se guardan solo en este navegador hasta crear la tabla layout_elements.</p>}
              </div>
            )}

            {toast && (
              <div className="absolute bottom-16 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full font-sans text-xs shadow-lg"
                style={{ background: toast.tone === 'warn' ? '#A4372A' : 'var(--color-dark)', color: 'white' }}>
                {toast.msg}
              </div>
            )}
          </div>

          {/* Guest panel */}
          <div className="w-full lg:w-[360px] flex-shrink-0 flex flex-col min-h-0" style={{ maxHeight: '100%' }}>
            <GuestPanel
              rows={filteredRows}
              total={guests.length}
              groups={groups}
              filters={filters}
              setFilters={setFilters}
              selected={selectedGuests}
              setSelected={setSelectedGuests}
              selectedTableName={selectedTableObj?.name ?? null}
              selectedSeats={selectedSeats}
              onDragStartGuest={handleGuestDragStart}
              onLocate={locateGuest}
              onSelectFamily={selectFamily}
              onSeatSelectedAtTable={() => selectedTableObj && seatGuests([...selectedGuests], selectedTableObj.id)}
              onAutoSeat={autoSeat}
              onUnseatSelected={() => void removeGuests([...selectedGuests].filter(id => tableOfGuest[id]))}
            />
          </div>
        </div>
      )}
      {tab === 'groups' && (
        <div className="flex flex-col lg:flex-row gap-5">
          <div className="flex-1">
            <div className="flex items-center gap-3 mb-4">
              <button onClick={() => { setEditingGroup(null); setGroupName(''); setGroupColor(GROUP_COLORS[groups.length % GROUP_COLORS.length]); setShowGroupModal(true) }}
                className="px-4 py-2 rounded-xl font-sans text-sm font-medium"
                style={{ background: 'var(--color-dark)', color: 'white' }}>
                + Crear grupo
              </button>
            </div>
            {groups.length === 0 ? (
              <div className="text-center py-12 rounded-2xl" style={{ background: 'white', border: '1px solid var(--color-border)' }}>
                <p className="font-serif text-lg mb-2" style={{ color: 'var(--color-muted)' }}>No hay grupos todavia</p>
                <p className="font-sans text-sm" style={{ color: 'var(--color-muted)' }}>
                  Crea grupos como "Amigos universidad", "Familia novia", etc.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {groups.map(group => {
                  const gGuests = guests.filter(g => g.group_id === group.id)
                  return (
                    <div key={group.id} className="rounded-xl p-4" style={{ background: 'white', border: `2px solid ${group.color}33` }}>
                      <div className="flex items-center gap-3 mb-3">
                        <span style={{ width: 14, height: 14, borderRadius: '50%', background: group.color, flexShrink: 0 }} />
                        <h3 className="font-sans text-sm font-semibold flex-1" style={{ color: 'var(--color-dark)' }}>{group.name}</h3>
                        <span className="font-sans text-xs" style={{ color: 'var(--color-muted)' }}>{gGuests.length} invitados</span>
                        <button onClick={() => { setEditingGroup(group); setGroupName(group.name); setGroupColor(group.color); setShowGroupModal(true) }}
                          className="px-2 py-1 rounded-lg font-sans text-xs"
                          style={{ background: 'var(--color-surface)', color: 'var(--color-muted)' }}>Editar</button>
                        <button onClick={() => void handleDeleteGroup(group.id)}
                          className="px-2 py-1 rounded-lg font-sans text-xs" style={{ color: '#E05555' }}>Eliminar</button>
                      </div>
                      {gGuests.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {gGuests.map(g => (
                            <span key={g.id} className="px-2.5 py-1 rounded-full font-sans text-xs"
                              style={{ background: `${group.color}18`, border: `1px solid ${group.color}44`, color: 'var(--color-dark)' }}>
                              {g.name}
                              <button onClick={() => void handleAssignGroup(g.id, null)} className="ml-1.5 opacity-40 hover:opacity-100">x</button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          <div className="w-full lg:w-80 flex-shrink-0">
            <div className="rounded-2xl p-4" style={{ background: 'white', border: '1px solid var(--color-border)' }}>
              <h3 className="font-serif text-lg mb-3" style={{ color: 'var(--color-dark)' }}>Asignar a grupo</h3>
              <input type="text" placeholder="Buscar invitado..." value={groupSearch} onChange={e => setGroupSearch(e.target.value)}
                className="w-full px-3 py-2 rounded-lg font-sans text-sm mb-3"
                style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', color: 'var(--color-dark)' }} />
              <div className="space-y-1 max-h-[28rem] overflow-y-auto no-scrollbar fade-edges pr-1">
                {groupList.slice(0, 80).map(guest => {
                  const grp = guest.group_id ? groupMap[guest.group_id] : null
                  return (
                    <div key={guest.id} className="flex items-center gap-2 px-3 py-2 rounded-lg"
                      style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
                      {grp && <span style={{ width: 8, height: 8, borderRadius: '50%', background: grp.color, flexShrink: 0 }} />}
                      <span className="font-sans text-xs flex-1 truncate" style={{ color: 'var(--color-dark)' }}>{guest.name}</span>
                      <select value={guest.group_id ?? ''} onChange={e => void handleAssignGroup(guest.id, e.target.value || null)}
                        className="px-1.5 py-1 rounded font-sans text-xs"
                        style={{ background: 'white', border: '1px solid var(--color-border)', color: 'var(--color-dark)', maxWidth: 110 }}>
                        <option value="">Sin grupo</option>
                        {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                      </select>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Group modal */}
      {showGroupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-6" style={{ background: 'rgba(44,32,18,0.55)', backdropFilter: 'blur(4px)' }}>
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl" style={{ border: '1px solid var(--color-border)' }}>
            <h3 className="font-serif text-xl mb-4" style={{ color: 'var(--color-dark)' }}>
              {editingGroup ? 'Editar grupo' : 'Nuevo grupo'}
            </h3>
            <label className="block font-sans text-xs mb-1" style={{ color: 'var(--color-muted)' }}>Nombre del grupo</label>
            <input value={groupName} onChange={e => setGroupName(e.target.value)}
              placeholder="Ej: Amigos universidad"
              className="w-full px-3 py-2 rounded-lg font-sans text-sm mb-4"
              style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', color: 'var(--color-dark)' }} />
            <label className="block font-sans text-xs mb-2" style={{ color: 'var(--color-muted)' }}>Color</label>
            <div className="flex flex-wrap gap-2 mb-5">
              {GROUP_COLORS.map(c => (
                <button key={c} onClick={() => setGroupColor(c)} className="rounded-full transition-transform"
                  style={{ width: 28, height: 28, background: c,
                    border: groupColor === c ? '3px solid var(--color-dark)' : '2px solid transparent',
                    transform: groupColor === c ? 'scale(1.15)' : 'scale(1)' }} />
              ))}
            </div>
            <div className="flex gap-3">
              <button onClick={() => setShowGroupModal(false)}
                className="flex-1 py-2.5 rounded-xl font-sans text-sm"
                style={{ background: 'var(--color-khaki)', color: 'var(--color-muted)', border: '1px solid var(--color-border)' }}>Cancelar</button>
              <button onClick={() => void handleSaveGroup()}
                className="flex-1 py-2.5 rounded-xl font-sans text-sm font-medium"
                style={{ background: 'var(--color-dark)', color: 'white' }}>{editingGroup ? 'Guardar' : 'Crear'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Layout element modal */}
      {showElementModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-6" style={{ background: 'rgba(44,32,18,0.55)', backdropFilter: 'blur(4px)' }}>
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl" style={{ border: '1px solid var(--color-border)' }}>
            <h3 className="font-serif text-xl mb-4" style={{ color: 'var(--color-dark)' }}>
              {editingElement ? 'Editar elemento' : 'Nuevo elemento'}
            </h3>
            <label className="block font-sans text-xs mb-2" style={{ color: 'var(--color-muted)' }}>Tipo</label>
            <div className="grid grid-cols-4 gap-2 mb-4">
              {(Object.keys(ELEMENT_KINDS) as LayoutElementKind[]).map(k => {
                const d = ELEMENT_KINDS[k]
                const active = elementKind === k
                return (
                  <button key={k}
                    onClick={() => {
                      const prevDefault = ELEMENT_KINDS[elementKind].label
                      setElementKind(k)
                      if (!elementLabel.trim() || elementLabel === prevDefault) setElementLabel(d.label)
                    }}
                    className="py-2 rounded-xl font-sans text-center transition-all"
                    style={{
                      fontSize: 10,
                      background: active ? 'var(--color-dark)' : 'var(--color-surface)',
                      color: active ? 'white' : 'var(--color-dark)',
                      border: `1px solid ${active ? 'var(--color-dark)' : 'var(--color-border)'}`,
                    }}>
                    <div className="text-lg leading-none mb-1">{d.icon}</div>{d.label}
                  </button>
                )
              })}
            </div>
            <label className="block font-sans text-xs mb-1" style={{ color: 'var(--color-muted)' }}>Nombre</label>
            <input value={elementLabel} onChange={e => setElementLabel(e.target.value)}
              className="w-full px-3 py-2 rounded-lg font-sans text-sm mb-5"
              style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', color: 'var(--color-dark)' }} />
            <div className="flex gap-3">
              <button onClick={() => setShowElementModal(false)}
                className="flex-1 py-2.5 rounded-xl font-sans text-sm"
                style={{ background: 'var(--color-khaki)', color: 'var(--color-muted)', border: '1px solid var(--color-border)' }}>Cancelar</button>
              <button onClick={() => void handleSaveElement()}
                className="flex-1 py-2.5 rounded-xl font-sans text-sm font-medium"
                style={{ background: 'var(--color-dark)', color: 'white' }}>{editingElement ? 'Guardar' : 'Crear'}</button>
            </div>
          </div>
        </div>
      )}


      {/* Table modal */}
      {showTableModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-6" style={{ background: 'rgba(44,32,18,0.55)', backdropFilter: 'blur(4px)' }}
          onClick={() => setShowTableModal(false)}>
          <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl" style={{ border: '1px solid var(--color-border)' }} onClick={e => e.stopPropagation()}>
            <h3 className="font-serif text-2xl mb-4" style={{ color: 'var(--color-dark)' }}>{editingTable ? 'Editar mesa' : 'Nueva mesa'}</h3>
            <div className="flex gap-5">
              <div className="flex-1 min-w-0">
                <label className="block font-sans text-[11px] uppercase tracking-wider mb-1" style={{ color: 'var(--color-muted)' }}>Nombre</label>
                <input value={tableName} onChange={e => setTableName(e.target.value)} placeholder="Ej: Mesa 1, Mesa de honor" autoFocus
                  className="w-full px-3 py-2 rounded-xl font-sans text-sm mb-4 outline-none"
                  style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', color: 'var(--color-dark)' }} />
                <label className="block font-sans text-[11px] uppercase tracking-wider mb-1.5" style={{ color: 'var(--color-muted)' }}>Forma</label>
                <div className="flex gap-2 mb-4">
                  {([
                    { value: 'circle' as const, label: 'Redonda' },
                    { value: 'square' as const, label: 'Cuadrada' },
                    { value: 'rectangle' as const, label: 'Imperial' },
                  ]).map(s => (
                    <button key={s.value}
                      onClick={() => {
                        setTableShape(s.value)
                        if (!editingTable) { const d = TABLE_DEFAULTS[s.value]; setTableCapacity(d.capacity); setTableW(d.width); setTableH(d.height) }
                        else if (s.value === 'square') setTableH(tableW)
                      }}
                      className="flex-1 py-2 rounded-xl font-sans text-xs transition-all"
                      style={{
                        background: tableShape === s.value ? 'var(--color-dark)' : 'var(--color-surface)',
                        color: tableShape === s.value ? 'white' : 'var(--color-dark)',
                        border: `1px solid ${tableShape === s.value ? 'var(--color-dark)' : 'var(--color-border)'}`,
                      }}>{s.label}</button>
                  ))}
                </div>
                <Slider label="Asientos" value={tableCapacity} min={1} max={30} onChange={setTableCapacity} />
                <Slider label={tableShape === 'square' ? 'Tamaño' : 'Largo'} value={tableW} min={50} max={600} step={10} onChange={v => { setTableW(v); if (tableShape === 'square') setTableH(v) }} />
                {tableShape !== 'square' && <Slider label="Ancho" value={tableH} min={50} max={400} step={10} onChange={setTableH} />}
              </div>
              <div className="w-36 flex-shrink-0 flex items-center justify-center rounded-2xl" style={{ background: 'var(--color-surface)' }}>
                <TablePreview shape={tableShape} width={tableW} height={tableShape === 'square' ? tableW : tableH} capacity={tableCapacity} />
              </div>
            </div>
            <p className="font-sans text-[11px] mt-1 mb-4" style={{ color: 'var(--color-muted)' }}>También puedes cambiar el tamaño en el plano arrastrando la esquina de la mesa seleccionada.</p>
            <div className="flex gap-3">
              <button onClick={() => setShowTableModal(false)} className="flex-1 py-2.5 rounded-xl font-sans text-sm"
                style={{ background: 'var(--color-khaki)', color: 'var(--color-muted)', border: '1px solid var(--color-border)' }}>Cancelar</button>
              <button onClick={() => void handleSaveTable()} className="flex-1 py-2.5 rounded-xl font-sans text-sm font-medium"
                style={{ background: 'var(--color-dark)', color: 'white' }}>{editingTable ? 'Guardar' : 'Crear'}</button>
            </div>
          </div>
        </div>
      )}

      {detailObj && resolved[detailObj.id] && (
        <TableDetailModal
          table={detailObj}
          resolved={resolved[detailObj.id]}
          info={personInfo}
          candidates={candidates}
          onMoveHost={(h, s) => void moveHost(h, s)}
          onRemove={id => void removeGuests([id])}
          onAdd={(id, seat) => seatGuests([id], detailObj.id, seat)}
          onEditTable={() => openEditTable(detailObj)}
          onClose={() => setDetailTable(null)}
        />
      )}
    </AdminLayout>
  )
}

function ToolButton({ children, onClick, primary, danger, title }: { children: React.ReactNode; onClick: () => void; primary?: boolean; danger?: boolean; title?: string }) {
  return (
    <button onClick={onClick} title={title} onPointerDown={e => e.stopPropagation()}
      className={`px-3 h-8 rounded-xl font-sans text-xs font-medium whitespace-nowrap transition-colors ${!primary && !danger ? 'hover:bg-[var(--color-surface)]' : ''}`}
      style={{
        background: primary ? 'var(--color-dark)' : danger ? '#A4372A10' : undefined,
        color: primary ? 'white' : danger ? '#A4372A' : 'var(--color-dark)',
      }}>
      {children}
    </button>
  )
}

function ResizeHandle({ onPointerDown, inset = 0 }: { onPointerDown: (e: React.PointerEvent) => void; inset?: number }) {
  return (
    <div title="Arrastra para cambiar tamaño" onPointerDown={onPointerDown}
      style={{
        position: 'absolute', right: inset - 9, bottom: inset - 9, width: 18, height: 18, borderRadius: 6,
        background: 'var(--color-wine)', border: '2.5px solid white', cursor: 'nwse-resize', touchAction: 'none',
        boxShadow: '0 2px 6px rgba(0,0,0,0.25)', zIndex: 20,
      }} />
  )
}

function Slider({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between mb-1">
        <span className="font-sans text-[11px] uppercase tracking-wider" style={{ color: 'var(--color-muted)' }}>{label}</span>
        <input type="number" value={value} min={min} max={max} step={step}
          onChange={e => onChange(Math.max(min, Math.min(max, Number(e.target.value) || min)))}
          className="w-16 px-2 py-0.5 rounded-lg font-sans text-xs text-right outline-none"
          style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', color: 'var(--color-dark)' }} />
      </div>
      <input type="range" value={value} min={min} max={max} step={step} onChange={e => onChange(Number(e.target.value))}
        className="w-full" style={{ accentColor: 'var(--color-wine)' }} />
    </div>
  )
}

function TablePreview({ shape, width, height, capacity }: { shape: SeatingTable['shape']; width: number; height: number; capacity: number }) {
  const pts = seatPositions({ x: 0, y: 0, width, height, shape, capacity })
  const pad = SEAT_R + 4
  const minX = Math.min(0, ...pts.map(p => p.x)) - pad, minY = Math.min(0, ...pts.map(p => p.y)) - pad
  const maxX = Math.max(width, ...pts.map(p => p.x)) + pad, maxY = Math.max(height, ...pts.map(p => p.y)) + pad
  return (
    <svg viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} width="124" height="124">
      {shape === 'circle'
        ? <ellipse cx={width / 2} cy={height / 2} rx={width / 2} ry={height / 2} fill="white" stroke="#2C2012" strokeWidth="3" />
        : <rect x="0" y="0" width={width} height={height} rx={shape === 'square' ? 12 : 16} fill="white" stroke="#2C2012" strokeWidth="3" />}
      {pts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={SEAT_R} fill="#B8966E" stroke="white" strokeWidth="2" />)}
    </svg>
  )
}
