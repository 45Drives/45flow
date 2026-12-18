<template>
	<button
		type="button"
		class="flex items-center gap-1.5"
		:class="dismiss ? 'btn btn-dismiss mb-3' : 'mb-1 py-2 rounded text-sm font-medium text-default hover:underline underline-offset-4'"
	>
		<ArrowLeftIcon class="w-4 h-4" aria-hidden="true" />
		<slot>Back to Project</slot>
	</button>
</template>

<script setup lang="ts">
import { ArrowLeftIcon } from '@heroicons/vue/24/outline'

defineProps<{ dismiss?: boolean }>()
</script>
