import { isNonProduct, toKatakana } from './products'
import type { ReceiptItem } from './receipt-parser'

/** A name that the user saved before, with the usual price of one piece when it is known. */
export interface KnownName {
  name: string
  price: number | null
}

export interface NameFix {
  from: string
  to: string
}

const SMALL: Record<string, string> = {
  ァ: 'ア', ィ: 'イ', ゥ: 'ウ', ェ: 'エ', ォ: 'オ', ッ: 'ツ', ャ: 'ヤ', ュ: 'ユ', ョ: 'ヨ', ヮ: 'ワ',
}

/**
 * The on-device model often drops or misreads ゛ and ゜, small kana, and long marks
 * ("カルヒスーター" for "カルピスウォーター"). This key ignores those differences.
 */
export function looseKey(name: string): string {
  return toKatakana(name.normalize('NFKC'))
    .normalize('NFD')
    .replace(/[゙゚]/g, '')
    .normalize('NFC')
    .replace(/[ァィゥェォッャュョヮ]/g, (c) => SMALL[c])
    .replace(/[\s・･·ー\-−‐|]/g, '')
    .toLowerCase()
}

// Letters that the on-device model reads for each other.
const LOOK_ALIKE = ['ハヘ', 'ソン', 'シツ', 'ロ口', 'エ工', 'カ力', 'ニ二', 'タ夕', 'ト卜', '千干']
const ALIKE = new Set(LOOK_ALIKE.flatMap(([a, b]) => [a + b, b + a]))

// The model drops letters much more often than it adds or changes them. A dropped letter
// costs little. An added or changed letter costs a lot, because it is more likely a
// different product ("カルピスソーダ" is not "カルピスウォーター").
const DROP = 0.3
const LOOK_ALIKE_COST = 0.3
const ADD_OR_CHANGE = 3

/** The cost to turn the saved name into what the model read. */
function readCost(read: string, saved: string): number {
  const r = [...read]
  const s = [...saved]
  let prev = Array.from({ length: s.length + 1 }, (_, j) => j * DROP)
  for (let i = 1; i <= r.length; i++) {
    const cur = [i * ADD_OR_CHANGE]
    for (let j = 1; j <= s.length; j++) {
      const a = r[i - 1]
      const b = s[j - 1]
      const swap = a === b ? 0 : ALIKE.has(a + b) ? LOOK_ALIKE_COST : ADD_OR_CHANGE
      cur[j] = Math.min(prev[j] + ADD_OR_CHANGE, cur[j - 1] + DROP, prev[j - 1] + swap)
    }
    prev = cur
  }
  return prev[s.length]
}

/** 1 when the read name is the saved name. Lower for each letter that the read lost or changed. */
function similarity(read: string, saved: string): number {
  const len = [...saved].length
  // A read that lost most of the name could stand for many saved names.
  if ([...read].length < len * MIN_SHARE) return 0
  return 1 - readCost(read, saved) / len
}

// A name this close is the same item. A price within PRICE_SLACK of the usual price lets a
// less similar name match too.
const SURE = 0.9
const WITH_PRICE = 0.75
const PRICE_SLACK = 0.2
// The best match must be this much better than the next one, or the name stays as read.
const MARGIN = 0.05
const MIN_LENGTH = 3
const MIN_SHARE = 0.5

function priceFits(item: ReceiptItem, known: KnownName): boolean {
  if (known.price === null || item.unit) return false
  const each = item.price / Math.max(1, item.qty ?? 1)
  return Math.abs(each - known.price) <= known.price * PRICE_SLACK
}

interface Candidate extends KnownName {
  key: string
}

/** One candidate per loose key. The first name wins, so pass the newest names first. */
function candidates(known: readonly KnownName[]): Candidate[] {
  const byKey = new Map<string, Candidate>()
  for (const k of known) {
    const key = looseKey(k.name)
    if ([...key].length >= MIN_LENGTH && !byKey.has(key)) byKey.set(key, { ...k, key })
  }
  return [...byKey.values()]
}

function closest(item: ReceiptItem, list: readonly Candidate[]): string | null {
  const key = looseKey(item.name)
  if ([...key].length < MIN_LENGTH || isNonProduct(item.name, item.price)) return null
  let best: Candidate | null = null
  let bestScore = 0
  let second = 0
  for (const c of list) {
    const sim = similarity(key, c.key)
    if (sim < WITH_PRICE || (sim < SURE && !priceFits(item, c))) continue
    if (sim > bestScore) {
      second = bestScore
      best = c
      bestScore = sim
    } else if (sim > second) second = sim
  }
  if (!best || best.name === item.name || bestScore - second < MARGIN) return null
  return best.name
}

/** The saved name that a misread item name stands for, or null when no name is clearly it. */
export function closestName(item: ReceiptItem, known: readonly KnownName[]): string | null {
  return closest(item, candidates(known))
}

/** Replaces each misread item name with the saved name that it stands for. */
export function fixNames(
  items: readonly ReceiptItem[],
  known: readonly KnownName[],
): { items: ReceiptItem[]; fixes: NameFix[] } {
  const list = candidates(known)
  const fixes: NameFix[] = []
  const out = items.map((item) => {
    const to = closest(item, list)
    if (!to) return item
    fixes.push({ from: item.name, to })
    return { ...item, name: to }
  })
  return { items: out, fixes }
}
