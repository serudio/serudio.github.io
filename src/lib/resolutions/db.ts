import { supabase } from '../supabase'

/**
 * Year resolutions data access.
 *
 * Every row belongs to the signed-in account: row-level security in
 * migration 0025 scopes both tables to auth.uid(), so nothing here
 * filters by user itself.
 */

export interface Resolution {
  id: string
  year: number
  title: string
  why: string | null
  /** How many times over; 1 for something done once. */
  target: number
  categories: string[]
  createdAt: string
}

/** One step towards a resolution. */
export interface Mark {
  id: string
  resolutionId: string
  /** A DATE, "2026-11-05". */
  doneOn: string
  amount: number
  createdAt: string
}

export interface ResolutionInput {
  title: string
  why: string | null
  target: number
  categories: string[]
}

const REQUEST_TIMEOUT_MS = 8000
const PAGE = 1000
const RESOLUTION_COLUMNS = 'id, year, title, why, target, categories, created_at'
const MARK_COLUMNS = 'id, resolution_id, done_on, amount, created_at'

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

function signal() {
  return AbortSignal.timeout(REQUEST_TIMEOUT_MS)
}

async function currentUserId(): Promise<string> {
  const { data } = await client().auth.getUser()
  if (!data.user) throw new Error('Not signed in')
  return data.user.id
}

function toResolution(row: Record<string, unknown>): Resolution {
  return {
    id: row.id as string,
    year: row.year as number,
    title: row.title as string,
    why: (row.why as string | null) ?? null,
    target: Number(row.target),
    categories: (row.categories as string[] | null) ?? [],
    createdAt: row.created_at as string,
  }
}

function toMark(row: Record<string, unknown>): Mark {
  return {
    id: row.id as string,
    resolutionId: row.resolution_id as string,
    doneOn: row.done_on as string,
    amount: Number(row.amount),
    createdAt: row.created_at as string,
  }
}

function toRow(input: ResolutionInput) {
  return {
    title: input.title.trim(),
    why: input.why?.trim() || null,
    target: input.target,
    categories: input.categories,
  }
}

/** Every year at once: the year chips need each one's score. */
export async function getResolutions(): Promise<Resolution[]> {
  const { data, error } = await client()
    .from('resolutions')
    .select(RESOLUTION_COLUMNS)
    .order('created_at', { ascending: true })
    .abortSignal(signal())
  if (error) throw error
  return (data ?? []).map((row) => toResolution(row as Record<string, unknown>))
}

/**
 * Every mark, oldest first, however many pages that takes. PostgREST
 * caps a response without saying so; see getYear in lib/workouts/db.ts
 * for why this counts rows rather than trusting a short page.
 */
export async function getMarks(): Promise<Mark[]> {
  const all: Mark[] = []
  let total = Infinity
  while (all.length < total) {
    const { data, error, count } = await client()
      .from('resolution_marks')
      .select(MARK_COLUMNS, { count: 'exact' })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(all.length, all.length + PAGE - 1)
      .abortSignal(signal())
    if (error) throw error
    const rows = (data ?? []).map((row) => toMark(row as Record<string, unknown>))
    if (rows.length === 0) break
    all.push(...rows)
    if (typeof count === 'number') total = count
  }
  return all
}

export async function createResolution(
  year: number,
  input: ResolutionInput,
): Promise<Resolution> {
  const { data, error } = await client()
    .from('resolutions')
    .insert({ user_id: await currentUserId(), year, ...toRow(input) })
    .select(RESOLUTION_COLUMNS)
    .single()
  if (error) throw error
  return toResolution(data as Record<string, unknown>)
}

export async function updateResolution(
  id: string,
  input: ResolutionInput,
): Promise<Resolution> {
  const { data, error } = await client()
    .from('resolutions')
    .update({ ...toRow(input), updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(RESOLUTION_COLUMNS)
    .single()
  if (error) throw error
  return toResolution(data as Record<string, unknown>)
}

/** Its marks go with it: they cascade on the foreign key. */
export async function deleteResolution(id: string) {
  const { error } = await client().from('resolutions').delete().eq('id', id)
  if (error) throw error
}

export async function addMark(
  resolutionId: string,
  doneOn: string,
  amount: number,
): Promise<Mark> {
  const { data, error } = await client()
    .from('resolution_marks')
    .insert({
      user_id: await currentUserId(),
      resolution_id: resolutionId,
      done_on: doneOn,
      amount,
    })
    .select(MARK_COLUMNS)
    .single()
  if (error) throw error
  return toMark(data as Record<string, unknown>)
}

export async function deleteMarks(ids: string[]) {
  const { error } = await client().from('resolution_marks').delete().in('id', ids)
  if (error) throw error
}
