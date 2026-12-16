import { useMemo, useState } from 'react'
import type { SeatingTable } from '@/types'
import { SEAT_R, seatPositions, tableRadius, occupantHost, occupantKey, type Occupant, type ResolvedTable } from './geometry'

export interface PersonInfo {
  name: string
  short: string
  color: string
  companion: boolean
  hostName?: string
  side: 'bride' | 'groom' | null
  status: 'confirmed' | 'pending' | 'declined'
  diet: string
}

export interface Candidate {
  id: string
  name: string
  color: string
  seatsNeeded: number
  detail: string
}

interface Props {
  table: SeatingTable
  resolved: ResolvedTable
  info: (o: Occupant) => PersonInfo
  candidates: Candidate[]
  onMoveHost: (hostId: string, seat: number) => void
  onRemove: (hostId: string) => void
  onAdd: (guestId: string, seat: number | null) => void
  onEditTable: () => void
  onClose: () => void
}

const STATUS_LABEL = { confirmed: 'Confirmado', pending: 'Pendiente', declined: 'No asiste' } as const
const STATUS_COLOR = { confirmed: '#3C7A4E', pending: '#A27B2C', declined: '#A4372A' } as const

export default function TableDetailModal({ table, resolved, info, candidates, onMoveHost, onRemove, onAdd, onEditTable, onClose }: Props) {
  const [picked, setPicked] = useState<string | null>(null) // host id picked up by click
  const [dragOver, setDragOver] = useState<number | null>(null)
  const [query, setQuery] = useState('')

  // Diagram in local coordinates (table at 0,0) scaled to fit the box
  const BOX_W = 520, BOX_H = 440, MARGIN = 78
  const local = { ...table, x: 0, y: 0 }
  const pts = seatPositions(local)
  const minX = Math.min(0, ...pts.map(p => p.x)) - MARGIN
  const minY = Math.min(0, ...pts.map(p => p.y)) - MARGIN * 0.6
  const maxX = Math.max(table.width, ...pts.map(p => p.x)) + MARGIN
  const maxY = Math.max(table.height, ...pts.map(p => p.y)) + MARGIN * 0.6
  const scale = Math.min(1.9, BOX_W / (maxX - minX), BOX_H / (maxY - minY))
  const ox = (BOX_W - (maxX - minX) * scale) / 2 - minX * scale
  const oy = (BOX_H - (maxY - minY) * scale) / 2 - minY * scale
  const tx = (x: number) => ox + x * scale
  const ty = (y: number) => oy + y * scale

  const filteredCandidates = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (q ? candidates.filter(c => c.name.toLowerCase().includes(q)) : candidates).slice(0, 80)
  }, [candidates, query])

  const free = resolved.seats.filter(s => !s).length
  const over = resolved.overflow.length

  const handleSeatClick = (i: number) => {
    const occ = resolved.seats[i]
    if (picked) {
      onMoveHost(picked, i)
      setPicked(null)
      return
    }
    if (occ) setPicked(occupantHost(occ))
  }

  const handleDrop = (e: React.DragEvent, i: number) => {
    e.preventDefault()
    setDragOver(null)
    const data = e.dataTransfer.getData('text/plain')
    if (data.startsWith('host:')) onMoveHost(data.slice(5), i)
    else if (data.startsWith('cand:')) onAdd(data.slice(5), i)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(44,32,18,0.55)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl flex flex-col overflow-hidden" style={{ maxHeight: '92vh', border: '1px solid var(--color-border)' }}
        onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: '1px solid var(--color-border)' }}>
          <div className="flex-1 min-w-0">
            <h3 className="font-serif text-2xl leading-tight" style={{ color: 'var(--color-dark)' }}>{table.name}</h3>
            <p className="font-sans text-xs mt-0.5" style={{ color: 'var(--color-muted)' }}>
              {resolved.occupied}/{table.capacity} lugares ocupados
              {free > 0 && <> · {free} libre{free !== 1 ? 's' : ''}</>}
              {over > 0 && <span style={{ color: '#A4372A' }}> · {over} sin lugar</span>}
            </p>
          </div>
          <button onClick={onEditTable} className="px-3 py-1.5 rounded-full font-sans text-xs"
            style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', color: 'var(--color-dark)' }}>
            Forma y tamaño
          </button>
          <button onClick={onClose} aria-label="Cerrar" className="w-8 h-8 rounded-full font-sans text-lg leading-none"
            style={{ background: 'var(--color-khaki)', color: 'var(--color-dark)' }}>×</button>
        </div>

        <div className="flex flex-col md:flex-row min-h-0 flex-1">
          {/* Diagram */}
          <div className="flex-shrink-0 p-5 flex flex-col items-center" style={{ background: 'var(--color-surface)' }}>
            <div style={{ position: 'relative', width: BOX_W, height: BOX_H, maxWidth: '100%' }}>
              <div style={{
                position: 'absolute', left: tx(0), top: ty(0), width: table.width * scale, height: table.height * scale,
                background: 'white', border: '2px solid var(--color-dark)', borderRadius: tableRadius(table.shape),
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: '0 6px 24px rgba(44,32,18,0.08)',
              }}>
                <span className="font-serif text-lg text-center px-2" style={{ color: 'var(--color-dark)' }}>{table.name}</span>
              </div>
              {pts.map((p, i) => {
                const occ = resolved.seats[i]
                const pi = occ ? info(occ) : null
                const host = occ ? occupantHost(occ) : null
                const isPicked = !!host && picked === host
                const r = SEAT_R * Math.max(1.25, scale * 0.95)
                const lx = tx(p.x) + Math.cos(p.angle) * (r + 8)
                const ly = ty(p.y) + Math.sin(p.angle) * (r + 8)
                const c = Math.cos(p.angle)
                const align = c > 0.35 ? 'left' : c < -0.35 ? 'right' : 'center'
                return (
                  <div key={i}>
                    <button
                      draggable={!!occ}
                      onDragStart={e => { if (host) { e.dataTransfer.setData('text/plain', `host:${host}`); e.dataTransfer.effectAllowed = 'move' } }}
                      onDragOver={e => { e.preventDefault(); setDragOver(i) }}
                      onDragLeave={() => setDragOver(d => d === i ? null : d)}
                      onDrop={e => handleDrop(e, i)}
                      onClick={() => handleSeatClick(i)}
                      title={pi ? `${pi.name}${pi.companion ? ` (acompañante de ${pi.hostName})` : ''}` : `Asiento ${i + 1} libre`}
                      className={`font-sans transition-transform ${occ ? 'cursor-grab' : 'cursor-pointer'}`}
                      style={{
                        position: 'absolute', left: tx(p.x) - r, top: ty(p.y) - r, width: r * 2, height: r * 2, borderRadius: '50%',
                        background: pi ? (pi.companion ? `${pi.color}66` : pi.color) : 'white',
                        border: isPicked ? '3px solid var(--color-wine)' : dragOver === i ? '2px dashed var(--color-wine)' : pi ? '2px solid white' : '1.5px dashed var(--color-gold)',
                        boxShadow: pi ? '0 2px 6px rgba(44,32,18,0.2)' : 'none',
                        transform: isPicked || dragOver === i ? 'scale(1.18)' : 'scale(1)',
                        color: pi ? 'white' : 'var(--color-muted)', fontSize: 11, fontWeight: 700,
                      }}>
                      {i + 1}
                    </button>
                    {pi && (
                      <span className="font-sans" style={{
                        position: 'absolute', left: lx, top: ly, pointerEvents: 'none',
                        transform: `translate(${align === 'left' ? '0' : align === 'right' ? '-100%' : '-50%'}, -50%)`,
                        fontSize: 11, fontWeight: pi.companion ? 400 : 600, whiteSpace: 'nowrap',
                        color: pi.companion ? 'var(--color-muted)' : 'var(--color-dark)', fontStyle: pi.companion ? 'italic' : 'normal',
                      }}>
                        {pi.companion ? `+1 ${pi.hostName?.split(' ')[0] ?? ''}` : pi.short}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
            <p className="font-sans text-xs mt-2 text-center" style={{ color: 'var(--color-muted)', maxWidth: BOX_W }}>
              {picked
                ? 'Ahora haz clic en el asiento al que quieres moverlo. Si está ocupado, intercambian lugar.'
                : 'Arrastra a una persona a otro asiento, o haz clic en ella y luego en el asiento destino. Los acompañantes se sientan junto a su invitado.'}
            </p>
          </div>

          {/* Seat list + add */}
          <div className="flex-1 min-w-0 flex flex-col min-h-0 p-5 gap-4">
            <div className="min-h-0 flex flex-col" style={{ flex: '1 1 55%' }}>
              <h4 className="font-sans text-[11px] uppercase tracking-wider mb-2" style={{ color: 'var(--color-muted)' }}>Orden de asientos</h4>
              <div className="no-scrollbar fade-edges overflow-y-auto space-y-1 pr-1 min-h-0">
                {resolved.seats.map((occ, i) => {
                  const pi = occ ? info(occ) : null
                  return (
                    <div key={i}
                      onDragOver={e => { e.preventDefault(); setDragOver(i) }}
                      onDragLeave={() => setDragOver(d => d === i ? null : d)}
                      onDrop={e => handleDrop(e, i)}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl"
                      style={{
                        background: dragOver === i ? 'var(--color-khaki)' : pi ? 'var(--color-surface)' : 'transparent',
                        border: `1px ${pi ? 'solid' : 'dashed'} var(--color-border)`,
                      }}>
                      <span className="font-sans text-xs font-bold w-5 text-right" style={{ color: 'var(--color-muted)' }}>{i + 1}</span>
                      {pi ? (
                        <>
                          <span style={{ width: 8, height: 8, borderRadius: '50%', background: pi.color, opacity: pi.companion ? 0.5 : 1, flexShrink: 0 }} />
                          <span className="font-sans text-xs flex-1 truncate" style={{ color: 'var(--color-dark)', fontStyle: pi.companion ? 'italic' : 'normal' }}>
                            {pi.companion ? `Acompañante de ${pi.hostName}` : pi.name}
                          </span>
                          {!pi.companion && (
                            <span className="font-sans text-[10px] px-1.5 py-0.5 rounded-full" style={{ color: STATUS_COLOR[pi.status], background: `${STATUS_COLOR[pi.status]}14` }}>
                              {STATUS_LABEL[pi.status]}
                            </span>
                          )}
                          {pi.diet && <span title={pi.diet} className="text-xs">🍽️</span>}
                          {occ?.kind === 'guest' && (
                            <button onClick={() => onRemove(occ.guestId)} title="Quitar de la mesa"
                              className="font-sans text-xs w-5 h-5 rounded-full opacity-40 hover:opacity-100" style={{ color: 'var(--color-dark)' }}>×</button>
                          )}
                        </>
                      ) : (
                        <span className="font-sans text-xs italic flex-1" style={{ color: 'var(--color-gold)' }}>Libre</span>
                      )}
                    </div>
                  )
                })}
                {resolved.overflow.map(o => {
                  const pi = info(o)
                  return (
                    <div key={occupantKey(o)} className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl" style={{ background: '#A4372A0F', border: '1px solid #A4372A33' }}>
                      <span className="font-sans text-xs font-bold w-5 text-right" style={{ color: '#A4372A' }}>!</span>
                      <span className="font-sans text-xs flex-1 truncate" style={{ color: '#A4372A' }}>
                        {pi.companion ? `Acompañante de ${pi.hostName}` : pi.name} · sin lugar
                      </span>
                      {o.kind === 'guest' && (
                        <button onClick={() => onRemove(o.guestId)} className="font-sans text-xs opacity-60 hover:opacity-100" style={{ color: '#A4372A' }}>×</button>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="min-h-0 flex flex-col" style={{ flex: '1 1 45%' }}>
              <h4 className="font-sans text-[11px] uppercase tracking-wider mb-2" style={{ color: 'var(--color-muted)' }}>Agregar a esta mesa</h4>
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar invitado sin mesa…"
                className="w-full px-3 py-2 rounded-xl font-sans text-xs mb-2 outline-none"
                style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', color: 'var(--color-dark)' }} />
              <div className="no-scrollbar fade-edges overflow-y-auto space-y-1 min-h-0">
                {filteredCandidates.length === 0 && (
                  <p className="font-sans text-xs italic px-1" style={{ color: 'var(--color-muted)' }}>No hay invitados sin mesa con ese nombre.</p>
                )}
                {filteredCandidates.map(c => (
                  <div key={c.id} draggable
                    onDragStart={e => { e.dataTransfer.setData('text/plain', `cand:${c.id}`); e.dataTransfer.effectAllowed = 'copy' }}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl cursor-grab hover:shadow-sm"
                    style={{ border: '1px solid var(--color-border)', background: 'white' }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: c.color, flexShrink: 0 }} />
                    <span className="font-sans text-xs flex-1 truncate" style={{ color: 'var(--color-dark)' }}>{c.name}</span>
                    <span className="font-sans text-[10px]" style={{ color: 'var(--color-muted)' }}>{c.detail}</span>
                    <button onClick={() => onAdd(c.id, null)} disabled={free < c.seatsNeeded}
                      className="font-sans text-[11px] px-2 py-0.5 rounded-full disabled:opacity-30"
                      style={{ background: 'var(--color-dark)', color: 'white' }}>
                      Sentar
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
