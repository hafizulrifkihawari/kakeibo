import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { closestName, fixNames, looseKey, type KnownName } from '../name-fix'
import { parseReceipt } from '../receipt-parser'

const known: KnownName[] = [
  { name: 'カルビーポテト シアワセバターW', price: 178 },
  { name: 'ピザポテト ジェノベーゼ味', price: 190 },
  { name: 'カルピスウォーター 500ml', price: 170 },
  { name: '牛乳', price: 218 },
]

const item = (name: string, price: number) => ({ name, price })

describe('looseKey', () => {
  it('ignores the marks that the model drops', () => {
    expect(looseKey('ｶﾙﾋﾟｽｳｫｰﾀｰ')).toBe(looseKey('カルヒスウオタ'))
  })
})

describe('closestName', () => {
  it.each([
    ['カルビーホテトシセター', 178, 'カルビーポテト シアワセバターW'],
    ['カルビーホトシワセター', 178, 'カルビーポテト シアワセバターW'],
    ['ヒザホトェハーセ味', 190, 'ピザポテト ジェノベーゼ味'],
    ['ヒサポテトェーセ味', 190, 'ピザポテト ジェノベーゼ味'],
    ['カルヒスーター 500ml', 170, 'カルピスウォーター 500ml'],
    ['カルヒター 500ml', 170, 'カルピスウォーター 500ml'],
  ])('fixes %s', (name, price, expected) => {
    expect(closestName(item(name, price), known)).toBe(expected)
  })

  it.each([
    ['カルピスソーダ 500ml', 170],
    ['ピザポテト うすしお', 190],
    ['牛肉', 218],
    ['ヒザホトェハーセ味', 500],
  ])('leaves %s as read', (name, price) => {
    expect(closestName(item(name, price), known)).toBeNull()
  })

  it('leaves a discount as read', () => {
    expect(closestName(item('値引額', -32), known)).toBeNull()
  })

  it('leaves the name as read when two saved names fit equally', () => {
    const two = [...known, { name: 'カルピスソーダ 500ml', price: 170 }]
    expect(closestName(item('カルヒ 500ml', 170), two)).toBeNull()
  })
})

describe('fixNames', () => {
  it('fixes the on-device reading of the セブン-イレブン receipt', () => {
    const text = readFileSync(new URL('./fixtures/seven.paddle.txt', import.meta.url), 'utf8')
    const r = parseReceipt(text, new Date('2026-12-08'))
    const { items, fixes } = fixNames(r.items, known)
    expect(items.map((i) => i.name)).toEqual([
      'カルビーポテト シアワセバターW',
      'ピザポテト ジェノベーゼ味',
      'カルピスウォーター 500ml',
      '値引|額',
    ])
    expect(fixes).toHaveLength(3)
  })

  it('fixes the on-device reading of the ローソン receipt', () => {
    const text = readFileSync(new URL('./fixtures/lawson.paddle.txt', import.meta.url), 'utf8')
    const r = parseReceipt(text, new Date('2026-12-08'))
    const saved: KnownName[] = [
      { name: 'サントリー テンネンスイ550ML', price: 127 },
      { name: 'MACHIカフェラテ(M)', price: 230 },
      { name: 'Lチキレギュラー', price: 248 },
    ]
    expect(fixNames(r.items, saved).items.map((i) => i.name)).toEqual(saved.map((k) => k.name))
  })
})
