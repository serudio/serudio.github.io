/**
 * What was typed, as a clean list: split at commas, trimmed, each name
 * once. One already in use keeps the spelling it has, so "Health" does
 * not start a second category beside "health".
 */
export function tidyCategories(typed: readonly string[], known: readonly string[]): string[] {
  const result = new Map<string, string>()
  for (const name of typed.flatMap((text) => text.split(','))) {
    const clean = name.trim().slice(0, 50)
    if (!clean) continue
    const key = clean.toLowerCase()
    if (result.has(key)) continue
    result.set(key, known.find((each) => each.toLowerCase() === key) ?? clean)
  }
  return [...result.values()].slice(0, 20)
}

/** Every category in use, alphabetically, each once. */
export function categoriesOf(rows: readonly { categories: string[] }[]): string[] {
  return [...new Set(rows.flatMap((row) => row.categories))].sort((a, b) => a.localeCompare(b))
}
