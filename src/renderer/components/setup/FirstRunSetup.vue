<template>
  <FlowModal :model-value="true" :title="hasExistingProjects ? 'Review server setup' : 'Set up 45Flow'" size="xl" :dismissible="false" hide-close :close-on-backdrop="false"
    panel-class="h-[min(40rem,calc(100dvh-2rem))]" :body-class="['overscroll-contain scroll-pt-4', { 'flex flex-col': step === 4 }]">
    <div class="flex shrink-0 flex-wrap items-center gap-3 mb-3">
      <h3 ref="stepHeading" tabindex="0" class="text-lg font-semibold">{{ steps[step].title }}</h3>
      <FlowButton v-if="!toursDisabled" variant="ghost" size="xs" :aria-expanded="showTour" @click="showTour = !showTour">{{ showTour ? 'Hide setup tour' : 'Show setup tour' }}</FlowButton>
      <p class="ml-auto text-sm text-muted whitespace-nowrap" aria-live="polite">Step {{ step + 1 }} of {{ steps.length }}</p>
    </div>
    <FlowNotice v-if="showTour && !toursDisabled && !restarting" tone="info" size="sm" live class="mb-3">{{ steps[step].tip }}</FlowNotice>
    <SetupSettingsPanel v-if="panel" :key="panel" ref="settingsPanel" :section="panel" :connection-id="connectionId" :initial-status="localStatus" wizard
      @refreshed="updated" @restarting="restartChanged" @can-continue="storageCanContinue = $event" />
    <ShareSetupPanel v-else-if="step === 2" ref="sharingPanel" wizard :status="localStatus" :connection-id="connectionId"
      @refreshed="updated" @busy="sharingBusy = $event" />
    <AdminSmtpPanel v-else-if="step === 3" :key="connectionId" :connection-id="connectionId || ''" />
    <template v-else-if="step === 4">
      <p v-if="hasExistingProjects" class="text-sm text-muted mb-4">Project folders and files are kept, even when removing a project.</p>
      <p class="text-sm text-muted mb-4">Add one or more projects to finish setup. For each project, select its exact folder or create a new folder in the browser. The selected folder becomes the project folder; no extra folder is added.</p>
      <p class="text-sm mb-4">Main storage location: <code class="break-all">{{ localStatus.storageRoot?.path }}</code></p>
      <FlowNotice v-if="projectError" tone="danger" size="sm" live class="mb-3">{{ projectError }}</FlowNotice>
      <p v-if="loadingProjects" class="text-sm text-muted mb-3" role="status">Loading projects…</p>
      <ul v-if="projects.length" class="flow-list bg-default max-h-72 shrink-0 overflow-y-auto mb-4" aria-label="Projects">
        <li v-for="project in projects" :key="project.id" class="flow-list__row">
          <div class="min-w-0 flex-1">
            <p class="flow-list__title break-words">{{ project.name }}</p>
            <p class="flow-list__meta break-all">{{ project.root_dir }}</p>
          </div>
          <FlowButton variant="icon" size="sm" :aria-label="`Edit ${project.name}`" :title="`Edit ${project.name}`" :disabled="loadingProjects" @click="editingProject = project">
            <PencilSquareIcon class="h-4 w-4" aria-hidden="true" />
          </FlowButton>
          <FlowButton variant="danger" size="sm" :aria-label="`Delete ${project.name}`" :title="`Delete ${project.name}`" :disabled="loadingProjects" @click="deletingProject = project; deleteError = ''">
            <TrashIcon class="h-4 w-4" aria-hidden="true" />
          </FlowButton>
        </li>
      </ul>
      <div v-else-if="projectsLoaded" class="grid flex-1 place-items-center">
        <FlowEmpty title="No projects yet" description="Add a project to continue." compact>
          <template #actions>
            <FlowButton variant="primary" :disabled="loadingProjects" @click="creatingProject = true">Create project</FlowButton>
          </template>
        </FlowEmpty>
      </div>
      <FlowButton v-if="projectCreated" variant="primary" class="self-start" :disabled="loadingProjects" @click="creatingProject = true">Create another project</FlowButton>
    </template>
    <template #footer>
      <p v-if="step === 0" class="min-w-0 flex-1 truncate text-xs text-muted" :title="localStatus.storageRoot?.configured ? localStatus.storageRoot.path : undefined">
        Current storage: <code v-if="localStatus.storageRoot?.configured">{{ localStatus.storageRoot.path }}</code><span v-else>Not configured</span>
      </p>
      <FlowButton v-if="step === 4" class="mr-auto" :disabled="loadingProjects" @click="loadProjects">Refresh projects</FlowButton>
      <FlowButton :disabled="step === 0 || restarting || sharingBusy" @click="back">Back</FlowButton>
      <FlowButton v-if="step > 0 && step < 4" :disabled="restarting || sharingBusy" @click="advance">Skip for now</FlowButton>
      <FlowButton v-if="step < 4" variant="primary" :disabled="restarting || sharingBusy || continuing || (step === 0 && !storageCanContinue)" @click="advance">Next</FlowButton>
      <FlowButton v-else-if="projectCreated" variant="primary" :disabled="loadingProjects" @click="advance">Finish setup</FlowButton>
    </template>
    <CreateProjectModal v-if="creatingProject" v-model="creatingProject" :storage-root="localStatus.storageRoot?.path" :connection-id="connectionId" @created="created" />
    <CreateProjectModal v-if="editingProject" :model-value="true" :project="editingProject" :storage-root="localStatus.storageRoot?.path" :connection-id="connectionId"
      @update:model-value="editingProject = null" @saved="projectSaved" />
    <ConfirmDeleteModal :model-value="!!deletingProject" title="Delete project?" confirm-text="Delete project" :busy="deleting" :error="deleteError"
      @update:model-value="deletingProject = null" @confirm="deleteProject">
      <p>Delete <strong>{{ deletingProject?.name }}</strong> from 45Flow?</p>
      <p class="mt-2">Its folder and files will be kept. Existing share links will be kept but no longer belong to this project.</p>
    </ConfirmDeleteModal>
  </FlowModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { PencilSquareIcon, TrashIcon } from '@heroicons/vue/24/outline'
import { useApi } from '../../composables/useApi'
import { useTourPreferences } from '../../composables/useTourPreferences'
import { readSetupProgress, saveSetupProgress, SETUP_PROGRESS_VERSION, type SetupStatus, type SetupSection } from '../../composables/useSetupStatus'
import SetupSettingsPanel from './SetupSettingsPanel.vue'
import ShareSetupPanel from './ShareSetupPanel.vue'
import AdminSmtpPanel from '../AdminSmtpPanel.vue'
import CreateProjectModal, { type ProjectDetails } from '../modals/CreateProjectModal.vue'
import ConfirmDeleteModal from '../modals/ConfirmDeleteModal.vue'
import FlowModal from '../../ui/FlowModal.vue'
import FlowButton from '../../ui/FlowButton.vue'
import FlowEmpty from '../../ui/FlowEmpty.vue'
import FlowNotice from '../../ui/FlowNotice.vue'

const props = defineProps<{ status: SetupStatus; connectionId?: string; persistenceKey?: string }>()
const emit = defineEmits<{ complete: [projectCreated: boolean]; refreshed: [status: SetupStatus] }>()
const { apiFetch } = useApi(props.connectionId)
const hasExistingProjects = computed(() => (props.status.projects?.count ?? 0) > 0)
const { toursDisabled } = useTourPreferences()
const showTour = ref(!hasExistingProjects.value)
const steps = [
  { title: 'Storage', tip: 'Choose the parent folder for all projects. Next lets you review changes before saving.' },
  { title: 'Staff users', tip: 'Only add people who should manage this server. You can invite clients later from a project.' },
  { title: 'Sharing settings', tip: 'Pick how people outside your office reach share links. Only on my network needs no setup, so you can click Next.' },
  { title: 'Email (SMTP, optional)', tip: 'To send invitations by email, choose Save email settings before Next. You can also set this up later.' },
  { title: 'Projects', tip: 'Once at least one project is listed, choose Finish setup to open Projects.' },
]
const savedProgress: ReturnType<typeof readSetupProgress> = props.persistenceKey ? readSetupProgress(props.persistenceKey) : {}
// The previous four-step wizard ended at Projects (step 3). The new SMTP
// step takes that slot, so migrate old progress to the new Projects index.
const savedStep = savedProgress.step === undefined ? 0
  : savedProgress.version === SETUP_PROGRESS_VERSION ? savedProgress.step
    : savedProgress.step >= 3 ? savedProgress.step + 1 : savedProgress.step
const pendingRoot = props.persistenceKey ? readSetupProgress(props.persistenceKey + ':storage').restartPath : ''
const rootStillPending = pendingRoot && props.status.storageRoot?.path !== pendingRoot
if (pendingRoot && !rootStillPending && props.persistenceKey) saveSetupProgress(props.persistenceKey + ':storage', {})
const storageReady = props.status.storageRoot?.configured && props.status.storageRoot.writable !== false && !rootStillPending
const step = ref(storageReady && Number.isInteger(savedStep) ? Math.min(4, Math.max(0, savedStep || 0)) : 0)
const stepHeading = ref<HTMLElement | null>(null)
const localStatus = ref(props.status)
const settingsPanel = ref<InstanceType<typeof SetupSettingsPanel> | null>(null)
const sharingPanel = ref<InstanceType<typeof ShareSetupPanel> | null>(null)
const sharingBusy = ref(false)
const storageCanContinue = ref(false)
const continuing = ref(false)
const restarting = ref(false)
const creatingProject = ref(false)
const projects = ref<ProjectDetails[]>([])
const projectsLoaded = ref(false)
const loadingProjects = ref(false)
const projectError = ref('')
const editingProject = ref<ProjectDetails | null>(null)
const deletingProject = ref<ProjectDetails | null>(null)
const deleting = ref(false)
const deleteError = ref('')
const projectCreated = computed(() => projectsLoaded.value && projects.value.length > 0)
const stepPanels: (SetupSection | null)[] = ['storage', 'staff', null, null, null]
const panel = computed(() => stepPanels[step.value])
watch(step, value => { if (props.persistenceKey) saveSetupProgress(props.persistenceKey, { step: value, version: SETUP_PROGRESS_VERSION }) }, { flush: 'sync' })
watch(() => props.status, status => { localStatus.value = status })
watch(step, value => { if (value === 4) void loadProjects() }, { immediate: true })
watch(step, () => {
  stepHeading.value?.scrollIntoView?.({ block: 'start' })
  stepHeading.value?.focus({ preventScroll: true })
}, { flush: 'post' })
function restartChanged(value: boolean) {
  const wasRestarting = restarting.value
  restarting.value = value
  if (value && props.persistenceKey) saveSetupProgress(props.persistenceKey, { step: 1, version: SETUP_PROGRESS_VERSION })
  if (wasRestarting && !value && step.value === 0) step.value = 1
}
function updated(status: SetupStatus) { localStatus.value = status; emit('refreshed', status) }
async function advance() {
  if (restarting.value || continuing.value || sharingBusy.value) return
  if (step.value === 2 && !await sharingPanel.value?.prepareContinue()) return
  if (step.value === 0) {
    if (!storageCanContinue.value || !settingsPanel.value) return
    continuing.value = true
    try { if (!await settingsPanel.value.prepareContinue()) return }
    finally { continuing.value = false }
  }
  if (step.value === 4) {
    if (projectCreated.value && !loadingProjects.value) emit('complete', true)
  }
  else step.value++
}
async function back() {
  if (restarting.value || sharingBusy.value || step.value === 0) return
  if (step.value === 2 && !await sharingPanel.value?.prepareContinue()) return
  step.value--
}
async function loadProjects() {
  if (loadingProjects.value) return
  loadingProjects.value = true
  projectError.value = ''
  try {
    const data = await apiFetch('/api/projects')
    projects.value = data.projects
    projectsLoaded.value = true
  } catch (error) {
    projectError.value = error instanceof Error ? error.message : 'Could not load projects. Choose Refresh projects to try again.'
  } finally {
    loadingProjects.value = false
  }
}
function created(project: ProjectDetails) {
  projects.value = [...projects.value.filter(item => item.id !== project.id), project]
  creatingProject.value = false
}
function projectSaved(project: ProjectDetails) {
  projects.value = projects.value.map(item => item.id === project.id ? project : item)
  editingProject.value = null
}
async function deleteProject() {
  if (!deletingProject.value || deleting.value) return
  const project = deletingProject.value
  deleting.value = true
  deleteError.value = ''
  try {
    await apiFetch(`/api/projects/${project.id}?hard=1`, { method: 'DELETE', retry: 0 })
    projects.value = projects.value.filter(item => item.id !== project.id)
    deletingProject.value = null
  } catch (error) {
    deleteError.value = error instanceof Error ? error.message : 'Could not delete the project. Try again.'
  } finally {
    deleting.value = false
  }
}
</script>
