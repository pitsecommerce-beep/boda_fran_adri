import type { Guest, GuestGroup } from '@/types'

export type RsvpStatus = 'confirmed' | 'pending' | 'declined'

export interface Filters {
  search: string
  side: string[]      // 'bride' | 'groom' | 'none'
  rsvp: string[]      // RsvpStatus
  delivered: string[] // 'yes' | 'no'
  seat: string[]      // 'seated' | 'unseated'
  groups: string[]    // group id | 'none'
}

export const EMPTY_FILTERS: Filters = { search: '', side: [], rsvp: [], delivered: [], seat: [], groups: [] }

export const activeFilterCount = (f: Filters) =>
  f.side.length + f.rsvp.length + f.delivered.length + f.seat.length + f.groups.length + (f.search.trim() ? 1 : 0)

export interface GuestRow {
  guest: Guest
  group: GuestGroup | null
  status: RsvpStatus
  companions: number
  tableName: string | null
  seatNo: number | null
  familySize: number
}

