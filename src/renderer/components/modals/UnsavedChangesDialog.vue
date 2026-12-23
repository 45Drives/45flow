<template>
  <ConfirmDeleteModal :model-value="!!prompt" :title="prompt?.title" :confirm-text="prompt?.confirmText"
    cancel-text="Keep editing" danger close-is-cancel @confirm="emit('answer', true)" @cancel="emit('answer', false)"
    @update:model-value="open => { if (!open) emit('answer', false) }">
    <template v-if="prompt">
      <p>{{ prompt.message }}</p>
      <ul v-if="prompt.changes.length" class="mt-3 space-y-2" data-testid="unsaved-changes">
        <li v-for="(change, i) in prompt.changes" :key="i" class="rounded border border-default bg-well px-3 py-2">
          <div class="font-medium">{{ change.label }}</div>
          <div v-if="change.from !== undefined || change.to !== undefined" class="mt-0.5 text-xs text-muted break-words">
            <template v-if="change.from !== undefined">
              <span class="line-through">{{ change.from }}</span>
              <span aria-hidden="true"> → </span>
              <span class="sr-only"> changed to </span>
            </template>
            <span class="text-default">{{ change.to }}</span>
          </div>
        </li>
      </ul>
    </template>
  </ConfirmDeleteModal>
</template>

<script setup lang="ts">
import ConfirmDeleteModal from './ConfirmDeleteModal.vue'
import type { DiscardPrompt } from '../../composables/useDiscardPrompt'

defineProps<{ prompt: DiscardPrompt | null }>()
const emit = defineEmits<{ (e: 'answer', discard: boolean): void }>()
</script>
