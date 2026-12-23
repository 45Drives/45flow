<template>
  <FlowModal :model-value="!!prompt" :title="prompt?.title" size="sm" role="alertdialog"
    initial-focus="[data-cancel]" :aria-describedby="descId" @update:model-value="open => { if (!open) emit('answer', 'cancel') }">
    <div v-if="prompt" :id="descId" class="text-sm" data-testid="confirm-prompt">
      <p>{{ prompt.message }}</p>
      <ul v-if="prompt.details?.length" class="mt-3 space-y-1 rounded border border-default bg-well px-3 py-2 text-xs break-words">
        <li v-for="(line, i) in prompt.details" :key="i">{{ line }}</li>
      </ul>
      <p v-if="prompt.note" class="mt-3 text-xs text-muted">{{ prompt.note }}</p>
    </div>

    <template #footer>
      <button class="btn btn-dismiss" data-cancel @click="emit('answer', 'cancel')">{{ prompt?.cancelText ?? 'Cancel' }}</button>
      <button v-if="prompt?.altText" class="btn btn-secondary" @click="emit('answer', 'alt')">{{ prompt.altText }}</button>
      <button class="btn" :class="prompt?.danger === false ? 'btn-primary' : 'btn-danger'" data-confirm
        @click="emit('answer', 'confirm')">{{ prompt?.confirmText }}</button>
    </template>
  </FlowModal>
</template>

<script setup lang="ts">
import { useId } from 'vue'
import FlowModal from '../../ui/FlowModal.vue'
import type { ConfirmChoice, ConfirmPrompt } from '../../composables/useConfirmPrompt'

defineProps<{ prompt: ConfirmPrompt | null }>()
const emit = defineEmits<{ (e: 'answer', choice: ConfirmChoice): void }>()
const descId = `${useId()}-desc`
</script>
