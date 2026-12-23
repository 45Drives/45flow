export type SettingsChange = { label: string; from?: string; to?: string }

export type ChangeField = { label: string; format?: (value: any) => string }

export const onOff = (value: unknown) => (value ? 'On' : 'Off')

const MAX_SHOWN = 120

/** Long text is cut so one edit can't fill the prompt. */
export const clip = (text: string) => (text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN - 1)}…` : text)

export function showValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Not set'
  if (typeof value === 'boolean') return onOff(value)
  if (Array.isArray(value)) return value.length ? value.map(showValue).join(', ') : 'None'
  return clip(String(value))
}

/** One entry per field whose value differs; `null` fields are compared by the caller but not listed. */
export function fieldChanges(before: readonly unknown[], after: readonly unknown[], fields: readonly (ChangeField | null)[]): SettingsChange[] {
  const out: SettingsChange[] = []
  fields.forEach((field, i) => {
    if (!field || JSON.stringify(before[i]) === JSON.stringify(after[i])) return
    const format = field.format ?? showValue
    out.push({ label: field.label, from: format(before[i]), to: format(after[i]) })
  })
  return out
}

/** Added and removed entries of a list, compared case-insensitively. */
export function listChanges(label: string, before: readonly string[], after: readonly string[]): SettingsChange[] {
  const has = (list: readonly string[], item: string) => list.some(x => x.toLowerCase() === item.toLowerCase())
  const added = after.filter(item => !has(before, item))
  const removed = before.filter(item => !has(after, item))
  const out: SettingsChange[] = []
  if (added.length) out.push({ label: `${label} added`, to: added.join(', ') })
  if (removed.length) out.push({ label: `${label} removed`, to: removed.join(', ') })
  return out
}
