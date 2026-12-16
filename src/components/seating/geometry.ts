import type { SeatingTable } from '@/types'

export const SEAT_R = 13
export const SEAT_GAP = 19

export type TableShapeLike = Pick<SeatingTable, 'x' | 'y' | 'width' | 'height' | 'shape' | 'capacity'>

export interface SeatPoint {
  x: number
  y: number
  /** Outward direction in radians (for placing labels) */
  angle: number
}

/** Seat centers around a table, clockwise starting at the top. */
export function seatPositions(t: TableShapeLike): SeatPoint[] {
  const cap = Math.max(0, t.capacity)
  const cx = t.x + t.width / 2
  const cy = t.y + t.height / 2
  if (cap === 0) return []

  if (t.shape === 'circle') {
    const rx = t.width / 2 + SEAT_GAP
    const ry = t.height / 2 + SEAT_GAP
    return Array.from({ length: cap }, (_, i) => {
      const a = (2 * Math.PI * i) / cap - Math.PI / 2
      return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a), angle: a }
    })
  }

  // Square / rectangle: distribute seats on the four sides proportionally to length
  const sides = [t.width, t.height, t.width, t.height]
  const perim = sides.reduce((a, b) => a + b, 0)
  const exact = sides.map(l => (cap * l) / perim)
  const counts = exact.map(Math.floor)
  let rest = cap - counts.reduce((a, b) => a + b, 0)
  const order = exact.map((v, i) => ({ i, f: v - Math.floor(v) })).sort((a, b) => b.f - a.f || a.i - b.i)
  for (let k = 0; rest > 0; k = (k + 1) % 4, rest--) counts[order[k].i]++

  const left = t.x, right = t.x + t.width, top = t.y, bottom = t.y + t.height
  const g = SEAT_GAP
  const pts: SeatPoint[] = []
  const place = (n: number, f: (u: number) => { x: number; y: number }, angle: number) => {
    for (let k = 0; k < n; k++) {
      const p = f((k + 0.5) / n)
      pts.push({ ...p, angle })
    }
  }
  place(counts[0], u => ({ x: left + u * t.width, y: top - g }), -Math.PI / 2)
  place(counts[1], u => ({ x: right + g, y: top + u * t.height }), 0)
  place(counts[2], u => ({ x: right - u * t.width, y: bottom + g }), Math.PI / 2)
  place(counts[3], u => ({ x: left - g, y: bottom - u * t.height }), Math.PI)
  return pts
}

// ── Seat resolution (hosts + their companions) ────────────────────────

export type Occupant =
  | { kind: 'guest'; guestId: string }
  | { kind: 'companion'; hostId: string; index: number }

export const occupantKey = (o: Occupant) => o.kind === 'guest' ? o.guestId : `${o.hostId}#${o.index}`
export const occupantHost = (o: Occupant) => o.kind === 'guest' ? o.guestId : o.hostId

export interface HostEntry {
  guestId: string
  seat: number | null | undefined
  companions: number
}

export interface ResolvedTable {
  seats: (Occupant | null)[]
  /** People that did not fit */
  overflow: Occupant[]
  hostSeat: Record<string, number>
  occupied: number
}

/**
 * Places each guest at its chosen seat (or the first free one) and its
 * companions on the next free seats clockwise.
 */
export function resolveSeats(capacity: number, hosts: HostEntry[], priorityId?: string): ResolvedTable {
  const seats: (Occupant | null)[] = Array.from({ length: Math.max(0, capacity) }, () => null)
  const overflow: Occupant[] = []
  const hostSeat: Record<string, number> = {}
  const valid = (s: number | null | undefined): s is number => s != null && s >= 0 && s < seats.length

  const rest = hosts.filter(h => h.guestId !== priorityId)
  const ordered = [
    ...hosts.filter(h => h.guestId === priorityId),
    ...rest.filter(h => valid(h.seat)).sort((a, b) => (a.seat as number) - (b.seat as number)),
    ...rest.filter(h => !valid(h.seat)),
  ]

  const firstFree = (from = 0) => {
    for (let k = 0; k < seats.length; k++) {
      const i = (from + k) % seats.length
      if (!seats[i]) return i
    }
    return -1
  }

  for (const h of ordered) {
    const pos = valid(h.seat) && !seats[h.seat] ? h.seat : firstFree()
    if (pos < 0) {
      overflow.push({ kind: 'guest', guestId: h.guestId })
      for (let c = 0; c < h.companions; c++) overflow.push({ kind: 'companion', hostId: h.guestId, index: c })
      continue
    }
    seats[pos] = { kind: 'guest', guestId: h.guestId }
    hostSeat[h.guestId] = pos
    for (let c = 0; c < h.companions; c++) {
      const p = firstFree(pos + 1)
      const occ: Occupant = { kind: 'companion', hostId: h.guestId, index: c }
      if (p < 0) overflow.push(occ)
      else seats[p] = occ
    }
  }
  return { seats, overflow, hostSeat, occupied: seats.filter(Boolean).length + overflow.length }
}

export function tableRadius(shape: SeatingTable['shape']) {
  return shape === 'circle' ? '50%' : shape === 'square' ? '12px' : '16px'
}
