<template>
	<fieldset class="min-w-0 space-y-2" :disabled="disabled">
		<div class="grid gap-3" :class="{ 'sm:grid-cols-2': upload && download }">
			<label v-if="upload" class="text-sm">Upload speed (Mbps)
				<input v-model="draft.upload" inputmode="numeric" :placeholder="placeholder"
					class="input-textlike border border-default rounded-lg px-3 py-1.5 text-sm w-full mt-1" />
			</label>
			<label v-if="download" class="text-sm">Download speed (Mbps)
				<input v-model="draft.download" inputmode="numeric" :placeholder="placeholder"
					class="input-textlike border border-default rounded-lg px-3 py-1.5 text-sm w-full mt-1" />
			</label>
		</div>
		<p class="text-xs text-muted">{{ server
			? 'All file transfers share these limits. Leave blank for unlimited speed. Video playback is excluded.'
			: 'Transfers on this link share each limit. Server limits still apply. Video playback is excluded.' }}</p>
		<p v-if="error" class="text-xs text-flow-danger" role="alert">{{ error }}</p>
	</fieldset>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { bandwidthDraft } from '../utils/bandwidth'

const props = defineProps<{ upload: boolean; download: boolean; server?: boolean; disabled: boolean; error: string }>()
const draft = defineModel<ReturnType<typeof bandwidthDraft>>({ required: true })
const placeholder = computed(() => props.server ? 'Unlimited' : 'Use server limit')
</script>
