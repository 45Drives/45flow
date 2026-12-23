<template>
  <Teleport :to="context?.footer.value || 'body'" :disabled="!context?.footer.value">
    <footer class="settings-save-bar flex flex-wrap items-center justify-between gap-3"
      :class="context ? 'settings-save-bar--docked flow-modal__footer border-default' : 'mt-4 border-t border-default pt-3'">
      <div class="min-w-0 text-sm" :class="error ? 'text-flow-danger' : 'text-muted'" role="status">
        <template v-if="error">{{ error }}</template>
        <slot v-else name="status">{{ busy ? 'Working…' : dirty ? 'You have unsaved changes' : 'Changes apply to this server.' }}</slot>
      </div>
      <div class="flex flex-wrap items-center gap-2"><slot /></div>
    </footer>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import { useSettingsChanges, useSettingsForms } from '../composables/useSettingsForms'
import type { SettingsChange } from '../utils/settingsChanges'

const props = withDefaults(defineProps<{ dirty?: boolean; busy?: boolean; error?: string; changes?: SettingsChange[] }>(), { dirty: false, busy: false, error: '', changes: () => [] })
const context = useSettingsForms()
const guard = () => props.busy ? 'busy' : props.dirty ? 'dirty' : null
context?.guards.add(guard)
onBeforeUnmount(() => context?.guards.delete(guard))
useSettingsChanges(() => props.dirty ? props.changes : [])
</script>

<style scoped>
.settings-save-bar--docked {
  justify-content: space-between;
  background: var(--flow-surface-sunken);
}
</style>
