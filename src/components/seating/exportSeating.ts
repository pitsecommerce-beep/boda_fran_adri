import * as XLSX from 'xlsx'
import type { LayoutElement, SeatingTable } from '@/types'
import { SEAT_R, seatPositions } from './geometry'

export interface ReportPerson {
  name: string
  /** For companions: "Acompañante de X" */
  note: string
  companion: boolean
  side: string
  group: string
  status: string
  diet: string
}

export interface ReportTable {
  table: SeatingTable
  seats: (ReportPerson | null)[]
  overflow: ReportPerson[]
}

export interface SeatingReport {
  title: string
  tables: ReportTable[]
  elements: Array<LayoutElement & { icon: string }>
  unseated: ReportPerson[]
}

const byName = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' })

// ── Excel ────────────────────────────────────────────────────────────

export function downloadSeatingExcel(r: SeatingReport) {
  const byTable: Record<string, string | number>[] = []
  const alpha: Record<string, string | number>[] = []
  for (const t of r.tables) {
    t.seats.forEach((p, i) => {
      byTable.push({
        Mesa: t.table.name,
        Asiento: i + 1,
        Nombre: p ? p.name : '(libre)',
        Tipo: p ? (p.companion ? p.note : 'Invitado') : '',
        Lado: p?.side ?? '',
        Grupo: p?.group ?? '',
        Confirmación: p?.status ?? '',
        'Notas de dieta': p?.diet ?? '',
      })
      if (p) alpha.push({ Nombre: p.name, Mesa: t.table.name, Asiento: i + 1, Nota: p.companion ? p.note : '' })
    })
    for (const p of t.overflow) {
      byTable.push({ Mesa: t.table.name, Asiento: 'Sin lugar', Nombre: p.name, Tipo: p.companion ? p.note : 'Invitado', Lado: p.side, Grupo: p.group, Confirmación: p.status, 'Notas de dieta': p.diet })
      alpha.push({ Nombre: p.name, Mesa: t.table.name, Asiento: 'Sin lugar', Nota: p.companion ? p.note : '' })
    }
  }
  alpha.sort((a, b) => byName(String(a.Nombre), String(b.Nombre)))

  const unseated = r.unseated
    .slice().sort((a, b) => byName(a.name, b.name))
    .map(p => ({ Nombre: p.name, Lado: p.side, Grupo: p.group, Confirmación: p.status, Acompañantes: p.note }))

  const summary = r.tables.map(t => {
    const used = t.seats.filter(Boolean).length + t.overflow.length
    return { Mesa: t.table.name, Capacidad: t.table.capacity, Ocupados: used, Libres: Math.max(0, t.table.capacity - used) }
  })

  const wb = XLSX.utils.book_new()
  const add = (rows: object[], name: string, widths: number[]) => {
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ '': 'Sin datos' }])
    ws['!cols'] = widths.map(w => ({ wch: w }))
    XLSX.utils.book_append_sheet(wb, ws, name)
  }
  add(byTable, 'Por mesa', [18, 9, 30, 28, 9, 18, 14, 28])
  add(alpha, 'Alfabético', [30, 18, 9, 28])
  add(summary, 'Resumen mesas', [18, 10, 10, 10])
  add(unseated, 'Sin mesa', [30, 9, 18, 14, 16])
  XLSX.writeFile(wb, 'plan-de-mesas.xlsx')
}

// ── Printable plan (save as PDF from the print dialog) ──────────────

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

function tableShapeSvg(t: SeatingTable, fill: string, stroke: string) {
  if (t.shape === 'circle') {
    return `<ellipse cx="${t.x + t.width / 2}" cy="${t.y + t.height / 2}" rx="${t.width / 2}" ry="${t.height / 2}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`
  }
  const r = t.shape === 'square' ? 10 : 14
  return `<rect x="${t.x}" y="${t.y}" width="${t.width}" height="${t.height}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`
}

function overviewSvg(r: SeatingReport) {
  const boxes = [
    ...r.tables.map(t => ({ x: t.table.x - 45, y: t.table.y - 45, w: t.table.width + 90, h: t.table.height + 90 })),
    ...r.elements.map(e => ({ x: e.x, y: e.y, w: e.width, h: e.height })),
  ]
  if (!boxes.length) return ''
  const minX = Math.min(...boxes.map(b => b.x)) - 20
  const minY = Math.min(...boxes.map(b => b.y)) - 20
  const maxX = Math.max(...boxes.map(b => b.x + b.w)) + 20
  const maxY = Math.max(...boxes.map(b => b.y + b.h)) + 20
  const els = r.elements.map(e => `
    <rect x="${e.x}" y="${e.y}" width="${e.width}" height="${e.height}" rx="12" fill="#F4EFE6" stroke="#B8966E" stroke-dasharray="6 4" stroke-width="2"/>
    <text x="${e.x + e.width / 2}" y="${e.y + e.height / 2}" text-anchor="middle" dominant-baseline="middle" font-size="16">${e.icon} ${esc(e.label)}</text>`).join('')
  const tables = r.tables.map(t => {
    const seats = seatPositions(t.table).map((p, i) => `
      <circle cx="${p.x}" cy="${p.y}" r="${SEAT_R}" fill="${t.seats[i] ? '#B8966E' : '#fff'}" stroke="#B8966E" stroke-width="1.5"/>
      <text x="${p.x}" y="${p.y}" text-anchor="middle" dominant-baseline="central" font-size="10" fill="${t.seats[i] ? '#fff' : '#8B7355'}">${i + 1}</text>`).join('')
    return `${tableShapeSvg(t.table, '#fff', '#2C2012')}${seats}
      <text x="${t.table.x + t.table.width / 2}" y="${t.table.y + t.table.height / 2}" text-anchor="middle" dominant-baseline="middle" font-size="15" font-weight="700">${esc(t.table.name)}</text>`
  }).join('')
  return `<svg viewBox="${minX} ${minY} ${maxX - minX} ${maxY - minY}" class="overview">${els}${tables}</svg>`
}

function tableDetailSvg(t: ReportTable) {
  const table = t.table
  const pts = seatPositions(table)
  const pad = 190
  const minX = table.x - pad, minY = table.y - 70
  const w = table.width + pad * 2, h = table.height + 140
  const seats = pts.map((p, i) => {
    const person = t.seats[i]
    const lx = p.x + Math.cos(p.angle) * 24
    const ly = p.y + Math.sin(p.angle) * 24
    const c = Math.cos(p.angle)
    const anchor = c > 0.35 ? 'start' : c < -0.35 ? 'end' : 'middle'
    const name = person ? esc(person.companion ? `+1 de ${person.name.replace('Acompañante de ', '').split(' ')[0]}` : person.name) : ''
    return `
      <circle cx="${p.x}" cy="${p.y}" r="${SEAT_R}" fill="${person ? (person.companion ? '#D4B896' : '#6B2437') : '#fff'}" stroke="#6B2437" stroke-width="1.5"/>
      <text x="${p.x}" y="${p.y}" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="700" fill="${person ? '#fff' : '#6B2437'}">${i + 1}</text>
      <text x="${lx}" y="${ly}" text-anchor="${anchor}" dominant-baseline="middle" font-size="11">${name}</text>`
  }).join('')
  return `<svg viewBox="${minX} ${minY} ${w} ${h}" class="table-svg">
    ${tableShapeSvg(table, '#FAF7F2', '#2C2012')}
    <text x="${table.x + table.width / 2}" y="${table.y + table.height / 2}" text-anchor="middle" dominant-baseline="middle" font-size="16" font-weight="700">${esc(table.name)}</text>
    ${seats}
  </svg>`
}

export function printSeatingPlan(r: SeatingReport) {
  const tablesHtml = r.tables.map(t => {
    const used = t.seats.filter(Boolean).length + t.overflow.length
    const rows = t.seats.map((p, i) => `<tr class="${p ? '' : 'free'}"><td class="n">${i + 1}</td><td>${p ? (p.companion ? `<i>${esc(p.name)}</i>` : esc(p.name)) : 'Libre'}</td><td class="muted">${p?.diet ? esc(p.diet) : ''}</td></tr>`).join('')
    const over = t.overflow.length
      ? `<p class="warn">Sin lugar en esta mesa: ${t.overflow.map(p => esc(p.name)).join(', ')}</p>` : ''
    return `<section class="page">
      <h2>${esc(t.table.name)} <span class="muted">· ${used}/${t.table.capacity} lugares</span></h2>
      ${tableDetailSvg(t)}
      <table class="list"><thead><tr><th>#</th><th>Nombre</th><th>Notas</th></tr></thead><tbody>${rows}</tbody></table>
      ${over}
    </section>`
  }).join('')

  const alpha = r.tables.flatMap(t => [
    ...t.seats.map((p, i) => p ? { name: p.name, table: t.table.name, seat: String(i + 1) } : null).filter(Boolean),
    ...t.overflow.map(p => ({ name: p.name, table: t.table.name, seat: '—' })),
  ]) as { name: string; table: string; seat: string }[]
  alpha.sort((a, b) => byName(a.name, b.name))
  const alphaHtml = `<section class="page"><h2>Directorio de invitados</h2>
    <table class="list cols"><thead><tr><th>Nombre</th><th>Mesa</th><th>Asiento</th></tr></thead><tbody>
    ${alpha.map(a => `<tr><td>${esc(a.name)}</td><td>${esc(a.table)}</td><td class="n">${a.seat}</td></tr>`).join('')}
    </tbody></table></section>`

  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(r.title)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    body { font-family: 'Montserrat', system-ui, sans-serif; color: #2C2012; margin: 0; }
    h1 { font-family: 'Cormorant Garamond', Georgia, serif; font-weight: 500; font-size: 28px; margin: 0 0 4px; }
    h2 { font-family: 'Cormorant Garamond', Georgia, serif; font-weight: 600; font-size: 24px; margin: 0 0 10px; }
    .muted { color: #8B7355; font-weight: 400; font-size: 0.8em; }
    .page { page-break-after: always; break-after: page; }
    .page:last-child { page-break-after: auto; }
    svg { width: 100%; display: block; font-family: inherit; }
    .overview { max-height: 230mm; }
    .table-svg { max-height: 120mm; margin: 6px 0 12px; }
    table.list { width: 100%; border-collapse: collapse; font-size: 12px; }
    table.list th { text-align: left; border-bottom: 1.5px solid #2C2012; padding: 4px 6px; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
    table.list td { border-bottom: 1px solid #E8E0CF; padding: 4px 6px; }
    td.n { width: 40px; font-weight: 700; }
    tr.free td { color: #B8A88E; }
    .warn { color: #A4372A; font-size: 12px; }
    .legend { font-size: 11px; color: #8B7355; margin-bottom: 8px; }
  </style></head><body>
  <section class="page">
    <h1>${esc(r.title)}</h1>
    <p class="legend">Plano general · ${r.tables.length} mesas · los números indican el asiento</p>
    ${overviewSvg(r)}
  </section>
  ${tablesHtml}
  ${alphaHtml}
  </body></html>`

  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(frame)
  const doc = frame.contentDocument!
  doc.open(); doc.write(html); doc.close()
  setTimeout(() => {
    frame.contentWindow?.focus()
    frame.contentWindow?.print()
    setTimeout(() => frame.remove(), 1000)
  }, 300)
}
