<template>
	<button
		type="button"
		class="btn btn-dismiss mb-3 flex items-center gap-1.5"
	>
		<ArrowLeftIcon class="w-4 h-4" aria-hidden="true" />
		<slot>Back to Project</slot>
	</button>
</template>

<script setup lang="ts">
import { ArrowLeftIcon } from '@heroicons/vue/24/outline'
</script>
