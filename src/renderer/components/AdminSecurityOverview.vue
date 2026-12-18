<template>
    <section aria-label="Server security" class="text-default">
        <div class="flex flex-wrap items-center gap-2 mb-3">
            <p class="text-sm text-muted flex-auto" role="status">
                <template v-if="loading">Checking server settings…</template>
                <template v-else-if="report">
                    Checked <time :datetime="report.checkedAt">{{ new Date(report.checkedAt).toLocaleString() }}</time>
                </template>
            </p>
            <FlowButton size="sm" @click="emit('guide')">User Guide</FlowButton>
            <FlowButton size="sm" :loading="loading" @click="load">Refresh</FlowButton>
        </div>
        <FlowNotice v-if="error" tone="danger" live>{{ error }}</FlowNotice>
        <template v-if="report">
            <FlowNotice v-if="stale" tone="warning" live class="mb-3">This snapshot is out of date. Refresh before relying on it.</FlowNotice>
            <ul class="flow-list">
                <li v-for="row in rows" :key="row.key" class="flow-list__row flex-wrap">
                    <div class="flex-1 min-w-0 break-words" style="flex-basis: 16rem">
                        <h4 class="flow-list__title flex flex-wrap items-center gap-2">
                            {{ row.label }}
                            <FlowChip v-if="row.status === 'attention'" tone="warning" size="sm">Review</FlowChip>
                            <FlowChip v-else-if="row.status === 'unknown'" size="sm">Unknown</FlowChip>
                        </h4>
                        <p v-for="(line, index) in row.lines" :key="index" class="text-sm mt-1">{{ line }}</p>
                        <p class="flow-list__meta mt-1">{{ row.hint }}</p>
                    </div>
                    <FlowButton v-if="row.target" size="xs" @click="emit('openSection', row.target)">{{ row.action }}</FlowButton>
                </li>
            </ul>
        </template>
    </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useApi } from '../composables/useApi'
import { FlowButton, FlowChip, FlowNotice } from '../ui'

const checks = [
    { key: 'certificate', label: 'HTTPS certificate', target: 'certificate', action: 'HTTPS certificate', hint: 'Renew before expiry and verify trust from a recipient’s browser.' },
    { key: 'storage', label: 'Storage encryption', target: 'storage', action: 'Storage', hint: 'Confirm encryption at rest with the storage administrator before storing sensitive files.' },
    { key: 'mfa', label: 'Staff sign-in', target: 'staffMfa', action: 'Two-step sign-in', hint: 'Require a second factor to protect staff accounts if passwords are exposed.' },
    { key: 'links', label: 'New links', target: 'linkOptions', action: 'New link defaults', hint: 'Prefer invitations and an expiry date. Review existing links separately.' },
    { key: 'scanning', label: 'Upload scanning', target: 'adminSecurity', action: 'Scanner status', hint: 'Check signature updates and skipped files. Set enforcement under Upload security.' },
    { key: 'outbound', label: 'Outbound calls', target: 'outbound', action: 'Outbound connections', hint: 'Check what leaves this server and disable optional calls you do not need.' },
    { key: 'networks', label: 'Administrator access', target: 'adminNetworks', action: 'Admin networks', hint: 'Restrict sign-in to trusted networks. Keep a working management connection while making changes.' },
    { key: 'service', label: 'Service privileges', target: null, action: null, hint: 'The Broadcaster should run without root privileges. Ask the host administrator to verify the service configuration.' },
] as const

type Check = typeof checks[number]
type Result = { status: 'info' | 'attention' | 'unknown'; lines: string[] }
type Report = { checkedAt: string; sections: Partial<Record<Check['key'], Result>> }
const props = defineProps<{ connectionId: string }>()
const emit = defineEmits<{ openSection: [section: NonNullable<Check['target']>]; guide: [] }>()
const { apiFetch } = useApi(props.connectionId)
const report = ref<Report>()
const loading = ref(false)
const error = ref('')
const stale = ref(false)
const controller = new AbortController()
let timer: ReturnType<typeof setTimeout> | undefined
const rows = computed(() => checks.map(check => {
    const result = report.value?.sections[check.key]
    if (!result || !['info', 'attention', 'unknown'].includes(result.status) ||
        !Array.isArray(result.lines) || !result.lines.length || !result.lines.every(line => typeof line === 'string' && line.trim())) {
        return { ...check, status: 'unknown', lines: ['No reading available.'] }
    }
    return { ...check, status: result.status, lines: result.lines }
}))

async function load() {
    clearTimeout(timer)
    report.value = undefined
    loading.value = true
    error.value = ''
    try {
        const data = await apiFetch('/api/admin/security-overview', {
            cache: 'no-store', exposeServerMessage: true, signal: controller.signal,
        })
        if (controller.signal.aborted) return
        if (typeof data?.checkedAt !== 'string' || !Number.isFinite(Date.parse(data.checkedAt)) ||
            !data.sections || typeof data.sections !== 'object' || Array.isArray(data.sections)) {
            throw new Error('The server returned an invalid security report. Refresh or check the Broadcaster version.')
        }
        report.value = data
        const age = Date.now() - Date.parse(data.checkedAt)
        const lifetime = 5 * 60_000
        stale.value = age >= lifetime || age < -lifetime
        if (!stale.value) timer = setTimeout(() => { stale.value = true }, lifetime - Math.max(age, 0))
    } catch (e: unknown) {
        error.value = typeof e === 'object' && e && 'status' in e && e.status === 404
            ? 'Update Houston Broadcaster to view the security overview.'
            : e instanceof Error ? e.message : 'Could not check server security. Try refreshing.'
    } finally {
        loading.value = false
    }
}

onMounted(load)
onUnmounted(() => {
    controller.abort()
    clearTimeout(timer)
})
</script>
