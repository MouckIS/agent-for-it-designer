/**
 * 小工具：类型守卫与集合辅助。
 *
 * 抽出来是因为 checks.mjs 与 gates.mjs 都要用，而两者都不该各自定义一份「什么算非空字符串」
 * —— 判定口径漂移正是 V5 §16.1 D-04 要防的事。
 */

export const asArray = (v) => (Array.isArray(v) ? v : [])
export const asObject = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
export const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== ''

/** 稳定排序（按 id 字典序），用于机械归集（§2.10 deterministic_collect）。 */
export function sortById(list) {
  return [...asArray(list)].sort((a, b) => String(a?.id ?? '').localeCompare(String(b?.id ?? '')))
}

/** 幂等的按 key 去重，保持首次出现顺序。 */
export function uniqueBy(list, keyFn) {
  const seen = new Set()
  const out = []
  for (const item of asArray(list)) {
    const key = keyFn(item)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

/** 两个字符串数组的交集（用于 C19 的 applicable_modules 判定）。 */
export function intersect(a, b) {
  const set = new Set(asArray(b))
  return asArray(a).filter((x) => set.has(x))
}

/** 分组：返回 Map<key, items[]>。 */
export function groupBy(list, keyFn) {
  const map = new Map()
  for (const item of asArray(list)) {
    const key = keyFn(item)
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(item)
  }
  return map
}

/** 工作日差（门禁 SLA 用，§10.2/10.3/10.4）。超期只提醒升级，绝不自动通过。 */
export function workdaysBetween(fromIso, toIso) {
  const from = new Date(fromIso)
  const to = new Date(toIso)
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return null
  let days = 0
  const cursor = new Date(from)
  while (cursor < to) {
    cursor.setDate(cursor.getDate() + 1)
    const dow = cursor.getDay()
    if (dow !== 0 && dow !== 6) days += 1
  }
  return days
}
