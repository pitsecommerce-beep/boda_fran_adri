import { useRef, useState } from 'react'
import type { GuestGroup } from '@/types'
import { EMPTY_FILTERS, activeFilterCount, type Filters, type GuestRow, type RsvpStatus } from './filters'

type Category = Exclude<keyof Filters, 'search'>

const OPTIONS: Record<Exclude<Category, 'groups'>, { title: string; items: { v: string; l: string; dot?: string }[] }> = {
  side: { title: 'Invitado de', items: [{ v: 'bride', l: 'Novia', dot: '#C9879A' }, { v: 'groom', l: 'Novio', dot: '#4A90D9' }, { v: 'none', l: 'Sin lado' }] },
  rsvp: { title: 'Confirmación', items: [{ v: 'confirmed', l: 'Confirmado', dot: '#3C7A4E' }, { v: 'pending', l: 'Pendiente', dot: '#C99A3C' }, { v: 'declined', l: 'No asiste', dot: '#A4372A' }] },
  delivered: { title: 'Invitación', items: [{ v: 'yes', l: 'Entregada' }, { v: 'no', l: 'Sin entregar' }] },
  seat: { title: 'Mesa', items: [{ v: 'unseated', l: 'Sin mesa' }, { v: 'seated', l: 'Con mesa' }] },
}

const STATUS_DOT: Record<RsvpStatus, string> = { confirmed: '#3C7A4E', pending: '#C99A3C', declined: '#A4372A' }
const STATUS_TEXT: Record<RsvpStatus, string> = { confirmed: 'Confirmado', pending: 'Pendiente', declined: 'No asiste' }

interface Props {
  rows: GuestRow[]
  total: number
  groups: GuestGroup[]
  filters: Filters
  setFilters: (f: Filters) => void
  selected: Set<string>
  setSelected: (s: Set<string>) => void
  selectedTableName: string | null
  selectedSeats: number
  onDragStartGuest: (e: React.DragEvent, guestId: string) => void
  onLocate: (guestId: string) => void
  onSelectFamily: (guestId: string) => void
  onSeatSelectedAtTable: () => void
  onAutoSeat: () => void
  onUnseatSelected: () => void
}

export default function GuestPanel(p: Props) {
  const { rows, filters, setFilters, selected, setSelected } = p
  const [open, setOpen] = useState(false)
  const lastClicked = useRef<string | null>(null)
  const count = activeFilterCount(filters)

  const toggle = (cat: Category, v: string) => {
    const cur = filters[cat]
    setFilters({ ...filters, [cat]: cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v] })
  }

  const chip = (cat: Category, v: string, label: string, dot?: string) => {
    const on = filters[cat].includes(v)
    return (
      <button key={`${cat}-${v}`} onClick={() => toggle(cat, v)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-sans text-[11px] transition-all"
        style={{
          background: on ? 'var(--color-dark)' : 'white',
          color: on ? 'white' : 'var(--color-dark)',
          border: `1px solid ${on ? 'var(--color-dark)' : 'var(--color-border)'}`,
          boxShadow: on ? '0 2px 6px rgba(44,32,18,0.18)' : 'none',
        }}>
        {dot && <span style={{ width: 7, height: 7, borderRadius: '50%', background: dot, boxShadow: on ? '0 0 0 1.5px white' : 'none' }} />}
        {label}
        {on && <span className="opacity-70">✓</span>}
      </button>
    )
  }

  // Active filters as removable pills
  const activePills: { cat: Category; v: string; l: string }[] = []
  for (const cat of Object.keys(OPTIONS) as Exclude<Category, 'groups'>[]) {
    for (const v of filters[cat]) activePills.push({ cat, v, l: OPTIONS[cat].items.find(i => i.v === v)?.l ?? v })
  }
  for (const g of filters.groups) activePills.push({ cat: 'groups', v: g, l: g === 'none' ? 'Sin grupo' : p.groups.find(x => x.id === g)?.name ?? 'Grupo' })

  const visibleIds = rows.map(r => r.guest.id)
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selected.has(id))
  const someVisibleSelected = visibleIds.some(id => selected.has(id))

  const toggleOne = (id: string, shift: boolean) => {
    const n = new Set(selected)
    if (shift && lastClicked.current) {
      const a = visibleIds.indexOf(lastClicked.current)
      const b = visibleIds.indexOf(id)
      if (a >= 0 && b >= 0) {
        const [s, e] = a < b ? [a, b] : [b, a]
        const turnOn = !selected.has(id)
        for (let i = s; i <= e; i++) { if (turnOn) n.add(visibleIds[i]); else n.delete(visibleIds[i]) }
        setSelected(n)
        lastClicked.current = id
        return
      }
    }
    if (n.has(id)) n.delete(id); else n.add(id)
    lastClicked.current = id
    setSelected(n)
  }

  const toggleAllVisible = () => {
    const n = new Set(selected)
    for (const id of visibleIds) { if (allVisibleSelected) n.delete(id); else n.add(id) }
    setSelected(n)
  }

  const selectedSeatedCount = [...selected].filter(id => rows.find(r => r.guest.id === id)?.tableName).length

  return (
    <div className="rounded-2xl flex-1 flex flex-col min-h-0 overflow-hidden" style={{ background: 'white', border: '1px solid var(--color-border)', boxShadow: '0 4px 20px rgba(44,32,18,0.04)' }}>
      {/* Header + search */}
      <div className="px-4 pt-4 pb-3 flex-shrink-0" style={{ borderBottom: '1px solid var(--color-border)' }}>
        <div className="flex items-baseline justify-between mb-2.5">
          <h3 className="font-serif text-xl" style={{ color: 'var(--color-dark)' }}>Invitados</h3>
          <span className="font-sans text-[11px]" style={{ color: 'var(--color-muted)' }}>
            {rows.length === p.total ? `${p.total}` : `${rows.length} de ${p.total}`}
          </span>
        </div>
        <div className="relative mb-2.5">
          <svg className="absolute left-3 top-1/2 -translate-y-1/2" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--color-muted)" strokeWidth="2.4" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input type="text" placeholder="Buscar invitado…" value={filters.search}
            onChange={e => setFilters({ ...filters, search: e.target.value })}
            className="w-full pl-8 pr-8 py-2 rounded-xl font-sans text-xs outline-none focus:ring-2"
            style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', color: 'var(--color-dark)' }} />
          {filters.search && (
            <button onClick={() => setFilters({ ...filters, search: '' })} className="absolute right-2.5 top-1/2 -translate-y-1/2 font-sans text-sm opacity-50 hover:opacity-100">×</button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button onClick={() => setOpen(o => !o)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-sans text-xs font-medium transition-all"
            style={{
              background: count > 0 ? 'var(--color-wine)' : 'var(--color-surface)',
              color: count > 0 ? 'white' : 'var(--color-dark)',
              border: `1px solid ${count > 0 ? 'var(--color-wine)' : 'var(--color-border)'}`,
            }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M3 5h18M6 12h12M10 19h4" /></svg>
            Filtros
            {count > 0 && <span className="px-1.5 rounded-full text-[10px] font-bold" style={{ background: 'white', color: 'var(--color-wine)' }}>{count}</span>}
            <span style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .2s', fontSize: 9 }}>▼</span>
          </button>
          {count > 0 && (
            <button onClick={() => setFilters({ ...EMPTY_FILTERS })} className="font-sans text-[11px] underline underline-offset-2" style={{ color: 'var(--color-muted)' }}>
              Limpiar filtros
            </button>
          )}
        </div>

        {open && (
          <div className="mt-3 space-y-2.5 no-scrollbar overflow-y-auto" style={{ maxHeight: 280 }}>
            {(Object.keys(OPTIONS) as Exclude<Category, 'groups'>[]).map(cat => (
              <div key={cat}>
                <p className="font-sans text-[10px] uppercase tracking-wider mb-1" style={{ color: 'var(--color-muted)' }}>{OPTIONS[cat].title}</p>
                <div className="flex flex-wrap gap-1.5">{OPTIONS[cat].items.map(i => chip(cat, i.v, i.l, i.dot))}</div>
              </div>
            ))}
            <div>
              <p className="font-sans text-[10px] uppercase tracking-wider mb-1" style={{ color: 'var(--color-muted)' }}>Grupo</p>
              <div className="flex flex-wrap gap-1.5">
                {p.groups.map(g => chip('groups', g.id, g.name, g.color))}
                {chip('groups', 'none', 'Sin grupo')}
              </div>
            </div>
            <p className="font-sans text-[10px] italic" style={{ color: 'var(--color-muted)' }}>
              Dentro de una categoría se suman las opciones; entre categorías se combinan.
            </p>
          </div>
        )}

        {!open && activePills.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2">
            {activePills.map(a => (
              <span key={`${a.cat}-${a.v}`} className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full font-sans text-[10px]"
                style={{ background: 'var(--color-wine)12', color: 'var(--color-wine)', border: '1px solid var(--color-wine)33' }}>
                {a.l}
                <button onClick={() => toggle(a.cat, a.v)} className="w-3.5 h-3.5 rounded-full leading-none hover:bg-white">×</button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Select all */}
      <div className="flex items-center gap-2 px-4 py-2 flex-shrink-0" style={{ borderBottom: '1px solid var(--color-border)', background: 'var(--color-surface)' }}>
        <Check checked={allVisibleSelected} partial={!allVisibleSelected && someVisibleSelected} onClick={toggleAllVisible} />
        <button onClick={toggleAllVisible} className="font-sans text-[11px] font-medium" style={{ color: 'var(--color-dark)' }}>
          {allVisibleSelected ? 'Quitar selección' : `Seleccionar ${count > 0 ? 'los filtrados' : 'todos'} (${rows.length})`}
        </button>
        <span className="flex-1" />
        <span className="font-sans text-[10px]" style={{ color: 'var(--color-muted)' }}>Shift+clic: rango</span>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto no-scrollbar fade-edges px-2 py-2 space-y-1 min-h-0">
        {rows.length === 0 && (
          <p className="font-sans text-xs italic text-center py-8" style={{ color: 'var(--color-muted)' }}>Ningún invitado coincide con los filtros.</p>
        )}
        {rows.map(r => {
          const g = r.guest
          const isSel = selected.has(g.id)
          const seated = !!r.tableName
          const color = r.group?.color ?? '#B8966E'
          return (
            <div key={g.id} draggable
              onDragStart={e => p.onDragStartGuest(e, g.id)}
              onClick={e => toggleOne(g.id, e.shiftKey)}
              className="group flex items-center gap-2.5 px-2.5 py-2 rounded-xl cursor-grab active:cursor-grabbing transition-all select-none"
              style={{
                background: isSel ? '#F6ECD9' : 'transparent',
                boxShadow: isSel ? 'inset 0 0 0 1.5px var(--color-gold)' : 'none',
              }}>
              <Check checked={isSel} onClick={e => { e.stopPropagation(); toggleOne(g.id, e.shiftKey) }} />
              <span className="flex-shrink-0 flex items-center justify-center rounded-full font-sans text-[11px] font-bold"
                style={{ width: 28, height: 28, background: seated ? `${color}33` : color, color: seated ? color : 'white', border: seated ? `1.5px dashed ${color}` : 'none' }}>
                {g.name.charAt(0).toUpperCase()}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-sans text-xs font-medium truncate" style={{ color: 'var(--color-dark)', opacity: r.status === 'declined' ? 0.5 : 1, textDecoration: r.status === 'declined' ? 'line-through' : 'none' }}>{g.name}</span>
                  {r.companions > 0 && (
                    <span className="font-sans text-[10px] px-1 rounded" title={`${r.companions} acompañante${r.companions > 1 ? 's' : ''}`} style={{ background: 'var(--color-khaki)', color: 'var(--color-muted)' }}>+{r.companions}</span>
                  )}
                </div>
                <div className="flex items-center gap-1 mt-0.5 font-sans text-[10px] whitespace-nowrap overflow-hidden" style={{ color: 'var(--color-muted)' }}>
                  <span className="inline-flex items-center gap-1 flex-shrink-0"><span style={{ width: 6, height: 6, borderRadius: '50%', background: STATUS_DOT[r.status] }} />{STATUS_TEXT[r.status]}</span>
                  {g.side && <span className="flex-shrink-0">· {g.side === 'bride' ? 'Novia' : 'Novio'}</span>}
                  {r.group && <span className="truncate min-w-0">· {r.group.name}</span>}
                </div>
              </div>
              {r.familySize > 1 && (
                <button onClick={e => { e.stopPropagation(); p.onSelectFamily(g.id) }} title={`Seleccionar familia (${r.familySize})`}
                  className="opacity-0 group-hover:opacity-100 font-sans text-[10px] px-1.5 py-0.5 rounded-full transition-opacity"
                  style={{ background: 'var(--color-khaki)', color: 'var(--color-dark)' }}>
                  Familia
                </button>
              )}
              {seated ? (
                <button onClick={e => { e.stopPropagation(); p.onLocate(g.id) }} title="Ver en el plano"
                  className="flex-shrink-0 font-sans text-[10px] px-2 py-0.5 rounded-full hover:shadow-sm"
                  style={{ background: 'var(--color-dark)', color: 'white' }}>
                  {r.tableName}{r.seatNo != null ? ` · ${r.seatNo + 1}` : ''}
                </button>
              ) : (
                <span className="flex-shrink-0 font-sans text-[10px] px-2 py-0.5 rounded-full" style={{ color: 'var(--color-muted)', border: '1px dashed var(--color-gold-light)' }}>
                  Sin mesa
                </span>
              )}
            </div>
          )
        })}
      </div>

      {/* Batch actions */}
      {selected.size > 0 && (
        <div className="flex-shrink-0 px-3 py-3 space-y-2" style={{ borderTop: '1px solid var(--color-border)', background: 'var(--color-surface)' }}>
          <div className="flex items-center gap-2">
            <span className="font-sans text-xs font-semibold" style={{ color: 'var(--color-dark)' }}>
              {selected.size} seleccionado{selected.size !== 1 ? 's' : ''}
            </span>
            <span className="font-sans text-[11px]" style={{ color: 'var(--color-muted)' }}>· {p.selectedSeats} lugar{p.selectedSeats !== 1 ? 'es' : ''}</span>
            <span className="flex-1" />
            <button onClick={() => setSelected(new Set())} className="font-sans text-[11px] underline underline-offset-2" style={{ color: 'var(--color-muted)' }}>Limpiar</button>
          </div>
          {p.selectedTableName ? (
            <button onClick={p.onSeatSelectedAtTable} className="w-full py-2 rounded-xl font-sans text-xs font-semibold" style={{ background: 'var(--color-dark)', color: 'white' }}>
              Sentar en {p.selectedTableName}
            </button>
          ) : (
            <p className="font-sans text-[11px]" style={{ color: 'var(--color-muted)' }}>Arrástralos a una mesa o selecciona una mesa en el plano.</p>
          )}
          <div className="flex gap-2">
            <button onClick={p.onAutoSeat} className="flex-1 py-1.5 rounded-xl font-sans text-[11px] font-medium"
              title="Llena las mesas con lugar disponible, manteniendo juntas a las familias y grupos"
              style={{ background: 'white', color: 'var(--color-dark)', border: '1px solid var(--color-border)' }}>
              Repartir en mesas libres
            </button>
            {selectedSeatedCount > 0 && (
              <button onClick={p.onUnseatSelected} className="flex-1 py-1.5 rounded-xl font-sans text-[11px] font-medium"
                style={{ background: 'white', color: '#A4372A', border: '1px solid #A4372A33' }}>
                Quitar de su mesa ({selectedSeatedCount})
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Check({ checked, partial, onClick }: { checked: boolean; partial?: boolean; onClick: (e: React.MouseEvent) => void }) {
  return (
    <button onClick={onClick} role="checkbox" aria-checked={partial ? 'mixed' : checked}
      className="flex-shrink-0 flex items-center justify-center rounded-md transition-all"
      style={{
        width: 16, height: 16,
        background: checked || partial ? 'var(--color-dark)' : 'white',
        border: `1.5px solid ${checked || partial ? 'var(--color-dark)' : 'var(--color-gold-light)'}`,
      }}>
      {checked && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>}
      {!checked && partial && <span style={{ width: 8, height: 2, background: 'white', borderRadius: 1 }} />}
    </button>
  )
}
