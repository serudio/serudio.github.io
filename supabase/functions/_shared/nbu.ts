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
