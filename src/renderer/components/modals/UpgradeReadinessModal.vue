<template>
    <FlowModal v-model="visible" title="Review server upgrade" size="lg" :busy="busy"
        :description="`${selection?.serverName ?? 'Server'} — package ${selection?.targetVersion ?? ''}`">
        <div class="space-y-4">
            <p class="text-sm text-muted">Checks whether this server is ready to update safely. Running this check does not change any files or settings.</p>
            <p v-if="busy" role="status" class="text-sm">Checking server state. Keep this window open; backups can take a few minutes.</p>
            <FlowNotice v-if="error" tone="danger" title="Upgrade not verified" live>{{ error }}</FlowNotice>
            <FlowNotice v-if="notice" :tone="phase === 'complete' ? 'success' : 'info'" live>{{ notice }}</FlowNotice>
            <template v-if="report">
                <FlowNotice :tone="report.ready ? 'success' : 'warning'" :title="statusTitle">
                    <div class="flex flex-wrap items-center justify-between gap-3">
                        <span>{{ statusSubtitle }}</span>
                        <FlowButton v-if="blockers.length" variant="secondary" size="sm" @click="copySummary">
                            {{ copiedKey === 'summary' ? 'Copied summary' : 'Copy summary for IT' }}
                        </FlowButton>
                    </div>
                </FlowNotice>

                <ul v-if="blockers.length" class="space-y-3">
                    <li v-for="check in blockers" :key="check.code">
                        <FlowNotice tone="danger" :title="check.title">
                            <p>{{ check.message }}</p>
                            <ul v-if="check.details?.length" class="mt-2 list-disc pl-5 text-xs space-y-1 font-mono break-all">
                                <li v-for="item in check.details" :key="item">{{ item }}</li>
                            </ul>
                            <p v-if="check.remedy" class="mt-2">{{ check.remedy }}</p>
                            <div v-if="check.command" class="mt-3 space-y-1.5">
                                <div class="flex items-center justify-between gap-2 text-xs text-muted">
                                    <span>Command for server terminal (run as admin / IT):</span>
                                    <FlowButton variant="secondary" size="sm" @click="copyText(check.code, check.command)">
                                        {{ copiedKey === check.code ? 'Copied' : 'Copy command' }}
                                    </FlowButton>
                                </div>
                                <pre class="whitespace-pre-wrap break-all rounded-lg bg-default border border-default p-2.5 text-xs font-mono">{{ check.command }}</pre>
                            </div>
                        </FlowNotice>
                    </li>
                </ul>

                <template v-if="warnings.length">
                    <details v-if="blockers.length" class="text-sm">
                        <summary class="cursor-pointer font-medium">Reminders before you update ({{ warnings.length }})</summary>
                        <ul class="mt-3 space-y-3">
                            <li v-for="check in warnings" :key="check.code">
                                <FlowNotice tone="warning" :title="check.title">
                                    <p>{{ check.message }}</p>
                                    <ul v-if="check.details?.length" class="mt-2 list-disc pl-5 text-xs space-y-1 font-mono break-all">
                                        <li v-for="item in check.details" :key="item">{{ item }}</li>
                                    </ul>
                                    <p v-if="check.remedy" class="mt-2">{{ check.remedy }}</p>
                                    <div v-if="check.command" class="mt-2 space-y-1.5">
                                        <div class="flex items-center justify-between gap-2 text-xs text-muted">
                                            <span>Optional command for server terminal:</span>
                                            <FlowButton variant="secondary" size="sm" @click="copyText(check.code, check.command)">
                                                {{ copiedKey === check.code ? 'Copied' : 'Copy command' }}
                                            </FlowButton>
                                        </div>
                                        <pre class="whitespace-pre-wrap break-all rounded-lg bg-default border border-default p-2.5 text-xs font-mono">{{ check.command }}</pre>
                                    </div>
                                </FlowNotice>
                            </li>
                        </ul>
                    </details>
                    <ul v-else class="space-y-3">
                        <li v-for="check in warnings" :key="check.code">
                            <FlowNotice tone="warning" :title="check.title">
                                <p>{{ check.message }}</p>
                                <ul v-if="check.details?.length" class="mt-2 list-disc pl-5 text-xs space-y-1 font-mono break-all">
                                    <li v-for="item in check.details" :key="item">{{ item }}</li>
                                </ul>
                                <p v-if="check.remedy" class="mt-2">{{ check.remedy }}</p>
                                <div v-if="check.command" class="mt-2 space-y-1.5">
                                    <div class="flex items-center justify-between gap-2 text-xs text-muted">
                                        <span>Optional command for server terminal:</span>
                                        <FlowButton variant="secondary" size="sm" @click="copyText(check.code, check.command)">
                                            {{ copiedKey === check.code ? 'Copied' : 'Copy command' }}
                                        </FlowButton>
                                    </div>
                                    <pre class="whitespace-pre-wrap break-all rounded-lg bg-default border border-default p-2.5 text-xs font-mono">{{ check.command }}</pre>
                                </div>
                            </FlowNotice>
                        </li>
                    </ul>
                </template>

                <details v-if="passed.length" class="text-sm">
                    <summary class="cursor-pointer font-medium">Passed checks ({{ passed.length }})</summary>
                    <ul class="mt-3 space-y-2 text-muted">
                        <li v-for="check in passed" :key="check.code"><span class="font-medium text-default">{{ check.title }}:</span> {{ check.message }}</li>
                    </ul>
                </details>

                <label v-if="report.ready && phase === 'review'" class="flex items-start gap-3 text-sm">
                    <input v-model="acknowledgeWarnings" type="checkbox" class="input-checkbox mt-1" :disabled="busy" />
                    <span>I checked that media backups are up to date, existing share links work, and we have server console or SSH access if needed.</span>
                </label>
            </template>

            <details :open="!!error" class="text-sm">
                <summary class="cursor-pointer font-medium">Manual verification for older or unreachable servers</summary>
                <div class="mt-3 space-y-3">
                    <p>Updated server packages check server safety and back up settings automatically during a normal dnf or apt upgrade. No separate approval, app login or client IP is required. Older packages may still print approval steps; follow those until an updated package is available.</p>
                    <p>To check before installing, download the standalone checker and copy it to the server (requires Python 3.6+ and root access). Replace <code>YOUR_45FLOW_LOGIN</code> with your admin login and <code>YOUR_COMPUTER_IP</code> with the client IP as seen by the server. If shown, replace <code>TARGET_VERSION</code> and <code>APP_VERSION</code> with the exact package build and your installed app version.</p>
                    <div class="flex flex-wrap gap-2">
                        <FlowButton variant="secondary" size="sm" @click="downloadChecker">Download standalone checker</FlowButton>
                        <FlowButton variant="ghost" size="sm" @click="downloadGuide">Download preparation guide</FlowButton>
                        <FlowButton variant="ghost" size="sm" @click="copyText('manual', manualCommand)">
                            {{ copiedKey === 'manual' ? 'Copied command' : 'Copy command' }}
                        </FlowButton>
                    </div>
                    <pre class="whitespace-pre-wrap break-all rounded-lg bg-default border border-default p-3 text-xs font-mono">{{ manualCommand }}</pre>
                    <p class="text-muted">This optional check also reviews your sign-in account, network and app version. Resolve any server safety issues before updating. You can add <code>--authorize</code> to save an extra backup; updated packages do not require that approval and take a fresh backup before replacing files.</p>
                </div>
            </details>
        </div>
        <template #footer>
            <FlowButton variant="dismiss" :disabled="busy" @click="visible = false">Close</FlowButton>
            <FlowButton v-if="phase === 'review'" variant="secondary" :disabled="busy" @click="recheck">Recheck safety</FlowButton>
            <FlowButton v-if="phase !== 'review'" variant="secondary" :disabled="busy" @click="checkInstalledVersion">Check installed version</FlowButton>
            <FlowButton v-if="phase === 'review'" variant="primary" :disabled="!canInstall" @click="install">Back up and install</FlowButton>
        </template>
    </FlowModal>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import FlowModal from '../../ui/FlowModal.vue'
import FlowNotice from '../../ui/FlowNotice.vue'
import FlowButton from '../../ui/FlowButton.vue'
import { isUpgradePackageVersion, useUpgradeReadiness } from '../../composables/useUpgradeReadiness'

const { visible, busy, selection, report, error, notice, phase, acknowledgeWarnings, canInstall,
    clientVersion, recheck, install, checkInstalledVersion, downloadChecker, downloadGuide } = useUpgradeReadiness()

const blockers = computed(() => report.value?.checks.filter(check => check.status === 'blocked') ?? [])
const warnings = computed(() => report.value?.checks.filter(check => check.status === 'warning') ?? [])
const passed = computed(() => report.value?.checks.filter(check => check.status === 'pass') ?? [])

const statusTitle = computed(() => {
    if (report.value?.ready) return 'Ready to update'
    const count = blockers.value.length
    return count === 1 ? 'Fix 1 item before updating' : `Fix ${count} items before updating`
})

const statusSubtitle = computed(() => {
    if (report.value?.ready) {
        return 'All safety checks passed. Installing will automatically back up 45Flow settings and database first.'
    }
    return 'The update is paused until the issue below is resolved. Share this with your IT or storage admin if needed, then click Recheck safety.'
})

const manualCommand = computed(() => {
    const target = selection.value?.targetVersion
    return `sudo python3 ./upgrade-readiness.py --target-version ${isUpgradePackageVersion(target) ? target : 'TARGET_VERSION'} --user YOUR_45FLOW_LOGIN --client-address YOUR_COMPUTER_IP --client-version ${clientVersion || 'APP_VERSION'}`
})

const copiedKey = ref('')
let copiedTimer: ReturnType<typeof setTimeout> | null = null

async function copyText(key: string, text: string) {
    try {
        await navigator.clipboard.writeText(text)
        copiedKey.value = key
        if (copiedTimer) clearTimeout(copiedTimer)
        copiedTimer = setTimeout(() => {
            if (copiedKey.value === key) copiedKey.value = ''
        }, 2000)
    } catch {
        // Clipboard API may be unavailable in restricted contexts.
    }
}

function copySummary() {
    const server = selection.value?.serverName ?? 'Server'
    const target = selection.value?.targetVersion ?? ''
    const lines = [`45Flow Server Upgrade Check — ${server} (target ${target})`, '']
    for (const check of blockers.value) {
        lines.push(`[BLOCKED] ${check.title}: ${check.message}`)
        if (check.details?.length) {
            for (const item of check.details) lines.push(`  - ${item}`)
        }
        if (check.remedy) lines.push(`  How to fix: ${check.remedy}`)
        if (check.command) lines.push(`  Command: ${check.command}`)
        lines.push('')
    }
    copyText('summary', lines.join('\n').trim())
}
</script>
