import { addDays } from '../formatDate.ts'
import { dollarsFor, rateOn, type Rate } from './total.ts'

/**
 * What monobank payments say about spending. The payments are saved as
 * they came; everything here is worked out from them each time, so a
 * better rule or a changed mind applies to the past as well.
 */

export interface Payment {
  id: string
  /** The card or jar it was on. */
  source: string
  paidAt: string
  /** A DATE: the day in Kyiv. */
  day: string
  /** In the card's own currency; negative is money going out. */
  amount: number
  currency: string
  /** The shop's type, by the number all banks use. */
  mcc: number
  description: string
}

/** In the order they are offered. MUST match the check in migration 0032. */
export const CATEGORIES = [
  'groceries',
  'eatingOut',
  'transport',
  'home',
  'bills',
  'shopping',
  'health',
  'fun',
  'travel',
  'education',
  'charity',
  'people',
  'cash',
  'other',
  'own',
] as const
export type ChosenCategory = (typeof CATEGORIES)[number]
export type Category = ChosenCategory | 'unsorted'

/** Keyed by shopKey(). */
export type Rules = Map<string, ChosenCategory>

export interface Entry {
  payment: Payment
  category: Category
  /** Positive is spent, negative is a refund. Null when there is no rate. */
  usd: number | null
  uah: number | null
}

// en-CA writes a date as YYYY-MM-DD.
const kyivDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' })

type Codes = (number | [from: number, to: number])[]

/** The first that has the code wins. */
const MCC: [Category, Codes][] = [
  ['people', [4829, [6536, 6538]]],
  ['cash', [6010, 6011]],
  ['groceries', [5297, 5298, 5300, 5411, 5422, 5441, 5451, 5462, 5499, 5921]],
  ['eatingOut', [[5811, 5814]]],
  ['travel', [[3000, 3999], 4411, 4511, 4582, 4722, 4723, 7011, 7012, 7032, 7033, 7512, 7513, 7519]],
  ['transport', [4011, 4111, 4112, 4121, 4131, 4784, 4789, 5013, [5511, 5599], 5983, 7511, 7523, [7531, 7549]]],
  ['bills', [4812, 4814, 4816, 4899, 4900, 5960, 6300, [9211, 9402]]],
  ['home', [[1520, 1799], 5021, 5039, 5072, 5074, 5200, 5211, 5231, 5251, 5261, [5712, 5722], 6513, [7210, 7217], 7349, [7622, 7699]]],
  ['health', [4119, 5047, 5122, 5912, 5975, 5976, 5977, 7230, 7297, 7298, [8011, 8099]]],
  ['education', [[8211, 8299], 8351]],
  ['charity', [8398, 8661]],
  ['fun', [[5815, 5818], 7829, 7832, 7841, [7911, 7999]]],
  ['shopping', [5045, 5065, 5094, 5099, 5111, 5131, 5137, 5139, 5192, 5193, 5262, [5309, 5399], [5611, 5699], [5732, 5735], [5931, 5999]]],
]
/** Between accounts and people, rather than to a shop. */
const TRANSFERS: Codes = [4829, [6010, 6012], 6051, [6536, 6538]]

const has = (codes: Codes, mcc: number) =>
  codes.some((code) => (Array.isArray(code) ? mcc >= code[0] && mcc <= code[1] : mcc === code))

export function mccCategory(mcc: number): Category {
  return MCC.find(([, codes]) => has(codes, mcc))?.[0] ?? 'unsorted'
}

/** What one choice covers: every payment described the same way. */
export function shopKey(description: string): string {
  return description.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** The two sides of a move between own cards are booked together. */
const SAME_MOVE_MS = 5 * 60 * 1000
/** monobank's own rate is some way from the National Bank's. */
const RATE_TOLERANCE = 0.1

function ownTransfers(payments: Payment[], rates: Rate[]): Set<string> {
  const moves = payments
    .filter(({ mcc }) => has(TRANSFERS, mcc))
    .map((payment) => ({ payment, at: Date.parse(payment.paidAt) }))
    .sort((a, b) => a.at - b.at)
  const used = new Set<string>()

  const matches = (out: Payment, into: Payment) => {
    if (out.source === into.source || into.amount <= 0) return false
    if (out.currency === into.currency) return Math.abs(out.amount + into.amount) < 0.005
    const left = dollarsFor(rates, out.currency, out.day)
    const right = dollarsFor(rates, into.currency, into.day)
    if (left === null || right === null) return false
    return Math.abs((into.amount * right) / (-out.amount * left) - 1) < RATE_TOLERANCE
  }

  for (const [index, { payment: out, at }] of moves.entries()) {
    if (out.amount >= 0) continue
    let best: { id: string; gap: number } | null = null
    // Outwards from the payment, as far as the two could be one move.
    for (const step of [-1, 1]) {
      for (let i = index + step; moves[i] && Math.abs(moves[i].at - at) <= SAME_MOVE_MS; i += step) {
        const gap = Math.abs(moves[i].at - at)
        const into = moves[i].payment
        if (!used.has(into.id) && (!best || gap < best.gap) && matches(out, into)) {
          best = { id: into.id, gap }
        }
      }
    }
    if (best) used.add(best.id).add(out.id)
  }
  return used
}

/**
 * Every payment that is spending, with its category: the owner's choice,
 * else a move between own cards, else what the shop's type says.
 *
 * Money coming in is left out, unless it is from a shop: that is a
 * refund, and takes off what was spent there.
 */
export function sortPayments(payments: Payment[], rules: Rules, rates: Rate[]): Entry[] {
  const own = ownTransfers(payments, rates)
  return payments.flatMap((payment): Entry[] => {
    const category =
      rules.get(shopKey(payment.description)) ??
      (own.has(payment.id) ? 'own' : mccCategory(payment.mcc))
    const fromShop =
      !has(TRANSFERS, payment.mcc) && !['unsorted', 'people', 'cash', 'own'].includes(category)
    if (payment.amount === 0 || (payment.amount > 0 && !fromShop)) return []

    const usd = dollarsFor(rates, payment.currency, payment.day)
    const uah = rateOn(rates, payment.currency, payment.day)
    return [{
      payment,
      category,
      usd: usd === null ? null : -payment.amount * usd,
      uah: uah === null ? null : -payment.amount * uah,
    }]
  })
}

/** Null as soon as one is: a sum that silently left money out would be worse than none. */
function sum(entries: Entry[], of: 'usd' | 'uah'): number | null {
  let total = 0
  for (const entry of entries) {
    const value = entry[of]
    if (value === null) return null
    total += value
  }
  return total
}

export interface CategorySpending {
  category: Category
  usd: number | null
  uah: number | null
  /** Newest first. */
  entries: Entry[]
}

export interface MonthSpending {
  usd: number | null
  uah: number | null
  /** The largest first. */
  categories: CategorySpending[]
  /** Moves between the owner's own accounts, which are not counted. */
  own: Entry[]
}

/** `month` is "2026-12". */
export function monthSpending(entries: Entry[], month: string): MonthSpending {
  const inMonth = entries
    .filter(({ payment }) => payment.day.startsWith(month))
    .sort((a, b) => (a.payment.paidAt < b.payment.paidAt ? 1 : -1))
  const spent = inMonth.filter(({ category }) => category !== 'own')

  const categories = [...new Set(spent.map(({ category }) => category))]
    .map((category) => {
      const own = spent.filter((entry) => entry.category === category)
      return { category, usd: sum(own, 'usd'), uah: sum(own, 'uah'), entries: own }
    })
    .sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0))

  return {
    usd: sum(spent, 'usd'),
    uah: sum(spent, 'uah'),
    categories,
    own: inMonth.filter(({ category }) => category === 'own'),
  }
}

/** "2026-01" moved by whole months. */
export function addMonths(month: string, by: number): string {
  const [year, number] = month.split('-').map(Number)
  const index = year * 12 + number - 1 + by
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

/**
 * How much more than the month before, in dollars. A month still going is
 * held against the same days of the last one, which `partial` says. Null
 * when the month before is not all there.
 */
export function comparison(
  entries: Entry[],
  month: string,
  today: string,
  /** The first day from which every payment is known. */
  since: string | null,
): { difference: number; partial: boolean } | null {
  const before = addMonths(month, -1)
  if (since === null || since > `${before}-01`) return null

  const partial = today.startsWith(month)
  const until = partial ? `${before}-${today.slice(8)}` : `${before}-31`
  const usd = monthSpending(entries, month).usd
  const last = monthSpending(entries.filter(({ payment }) => payment.day <= until), before).usd
  return usd === null || last === null ? null : { difference: usd - last, partial }
}

/** Where the history starts. Matches START in the function's statements.ts. */
export const FIRST_DAY = '2026-01-01'

/** The first day from which every card has been read; null while one has not been at all. */
export function knownSince(coverage: { from: string | null }[]): string | null {
  let latest: string | null = null
  for (const { from } of coverage) {
    if (from === null) return null
    const day = kyivDate.format(new Date(from))
    const whole = day <= FIRST_DAY ? FIRST_DAY : addDays(day, 1)
    if (!latest || whole > latest) latest = whole
  }
  return latest
}
