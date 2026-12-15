/**
 * The National Bank of Ukraine's official rates, for adding places in
 * different currencies together. Public: no key, and nothing about the
 * owner is sent.
 */

const URL_BASE = 'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange'
const CURRENCIES = ['USD', 'EUR']
const REQUEST_TIMEOUT_MS = 10_000

export interface Rate {
  day: string
  currency: string
  uah: number
}

async function readRate(currency: string, day: string, fetcher: typeof fetch): Promise<Rate> {
  const date = day.replaceAll('-', '')
  const response = await fetcher(`${URL_BASE}?valcode=${currency}&date=${date}&json`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`NBU answered ${response.status}`)

  const [row] = (await response.json()) as { cc?: string; rate?: unknown; exchangedate?: string }[]
  const published = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(row?.exchangedate ?? '')
  if (row?.cc !== currency || typeof row.rate !== 'number' || !(row.rate > 0) || !published) {
    throw new Error('NBU reply not understood')
  }
  const [, dd, mm, yyyy] = published
  return { day: `${yyyy}-${mm}-${dd}`, currency, uah: row.rate }
}

export function readRates(day: string, fetcher: typeof fetch = fetch): Promise<Rate[]> {
  return Promise.all(CURRENCIES.map((currency) => readRate(currency, day, fetcher)))
}

/** Every currency's rate for the day, by the number banks know it by. */
export async function readRatesByCode(
  day: string,
  fetcher: typeof fetch = fetch,
): Promise<Map<number, { currency: string; uah: number }>> {
  const response = await fetcher(`${URL_BASE}?date=${day.replaceAll('-', '')}&json`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`NBU answered ${response.status}`)

  const rows = (await response.json()) as { r030?: unknown; cc?: unknown; rate?: unknown }[]
  return new Map(
    rows.flatMap(({ r030, cc, rate }) =>
      typeof r030 === 'number' && typeof cc === 'string' && typeof rate === 'number' && rate > 0
        ? [[r030, { currency: cc, uah: rate }] as const]
        : [],
    ),
  )
}
