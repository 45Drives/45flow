import { inject, onBeforeUnmount, provide, ref, type InjectionKey, type Ref } from 'vue'
import type { SettingsChange } from '../utils/settingsChanges'

type SettingsForms = {
  footer: Ref<HTMLElement | null>
  guards: Set<() => 'busy' | 'dirty' | null>
  /** Each open form lists its unsaved edits so Settings can show them before discarding. */
  changes: Set<() => SettingsChange[]>
}
const key: InjectionKey<SettingsForms> = Symbol('settings-forms')

export function provideSettingsForms() {
  const context: SettingsForms = { footer: ref(null), guards: new Set(), changes: new Set() }
  provide(key, context)
  return context
}

export const useSettingsForms = () => inject(key, null)

/** Registers a form's change list for as long as the calling component is mounted. */
export function useSettingsChanges(list: () => SettingsChange[]) {
  const context = useSettingsForms()
  context?.changes.add(list)
  onBeforeUnmount(() => context?.changes.delete(list))
}
