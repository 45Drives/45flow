import { inject, provide, ref, type InjectionKey, type Ref } from 'vue'

type SettingsForms = {
  footer: Ref<HTMLElement | null>
  guards: Set<() => 'busy' | 'dirty' | null>
}
const key: InjectionKey<SettingsForms> = Symbol('settings-forms')

export function provideSettingsForms() {
  const context: SettingsForms = { footer: ref(null), guards: new Set() }
  provide(key, context)
  return context
}

export const useSettingsForms = () => inject(key, null)
