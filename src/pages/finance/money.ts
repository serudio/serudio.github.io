/** "$4,210.35" or "4 210,35 $": the symbol, never the ISO code. */
export function formatMoney(
  amount: number,
  currency: string,
  locale: string,
  options: Intl.NumberFormatOptions = {},
): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    ...options,
  }).format(amount)
}
