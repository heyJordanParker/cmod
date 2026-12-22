import type { ReplyUsage } from './history.js'
import models from './past-prices.json'

type Prices = readonly number[]

type Model = { readonly pattern: string; readonly prices: Prices; readonly fast?: Prices; readonly above?: { readonly tokens: number; readonly prices: Prices } }

const priced = (models as readonly Model[]).map((model) => ({ ...model, match: new RegExp(model.pattern, 'i') }))

export function pastCostUsd({ model, input, output, cacheRead, cacheCreation, cacheCreationHour, isFast }: ReplyUsage): number | null {
  const found = priced.find(({ match }) => match.test(model))
  if (found === undefined) return null
  const { prices, fast, above } = found
  const rates = isFast === 1 && fast !== undefined ? fast : above !== undefined && input + cacheRead + cacheCreation > above.tokens ? above.prices : prices
  return [input, output, cacheRead, cacheCreation - cacheCreationHour, cacheCreationHour].reduce((total, tokens, index) => total + tokens * (rates[index] ?? 0), 0) / 1_000_000
}
