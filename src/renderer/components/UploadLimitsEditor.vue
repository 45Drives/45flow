<template>
	<fieldset :disabled="disabled" class="min-w-0 space-y-2">
		<div class="grid gap-3 sm:grid-cols-2">
			<label class="text-sm">Maximum per file
				<input v-model="draft.file" type="text" placeholder="No link limit"
					class="input-textlike border border-default rounded-lg px-3 py-1.5 text-sm w-full mt-1" />
			</label>
			<label class="text-sm">Total for this link
				<input v-model="draft.total" type="text" placeholder="No link limit"
					class="input-textlike border border-default rounded-lg px-3 py-1.5 text-sm w-full mt-1" />
			</label>
		</div>
		<p class="text-xs text-muted">Enter MB, GB or TB. Numbers without units use GB. Server limits still apply.</p>
		<p class="text-xs text-muted">Everyone using this link shares the total. Deleting files doesn't restore space.</p>
		<p v-if="error" role="alert" class="text-xs text-flow-danger">{{ error }}</p>
	</fieldset>
</template>

<script setup lang="ts">
import type { uploadLimitsDraft } from '../utils/uploadLimits'

defineProps<{ disabled: boolean; error: string }>()
const draft = defineModel<ReturnType<typeof uploadLimitsDraft>>({ required: true })
</script>
