import { ref, computed } from 'vue'

export type OnboardingFlag =
  | 'connectTourDone'
  | 'projectsTourDone'
  | 'projectDetailTourDone'
  | 'quickShareTourDone'
  | 'createLinkTourDone'
  | 'localUploadTourDone'
  | 'transferDockTourDone'
  | 'manageUsersTourDone'
  | 'inviteUsersTourDone'
  | 'manageTeamsTourDone'
  | 'manageRolesTourDone'
  | 'viewLogsTourDone'
  | 'settingsTourDone'
  | 'linkDetailsTourDone'
  | 'linkDetailsEditTourDone'

export interface TourCatalogItem {
  flag: OnboardingFlag
  label: string
  description: string
}

export const TOUR_CATALOG: readonly TourCatalogItem[] = [
  { flag: 'connectTourDone', label: 'Sign In', description: 'Connecting to a server and custom ports (desktop).' },
  { flag: 'projectsTourDone', label: 'Projects', description: 'Browsing projects, creating a new project, and header controls.' },
  { flag: 'projectDetailTourDone', label: 'Project Workspace', description: 'Creating links, adding files, Quick Share, and managing links.' },
  { flag: 'createLinkTourDone', label: 'Create Link', description: 'Selecting files, upload destinations, access rules, and sending links.' },
  { flag: 'localUploadTourDone', label: 'Add Files', description: 'Uploading files from this computer into a project folder.' },
  { flag: 'quickShareTourDone', label: 'Quick Share', description: 'Drag-and-drop upload and share in one step.' },
  { flag: 'linkDetailsTourDone', label: 'Link Details', description: 'Inspecting files, reviews, activity, and versions on a link.' },
  { flag: 'linkDetailsEditTourDone', label: 'Edit Link', description: 'Updating a live link without changing its URL.' },
  { flag: 'manageUsersTourDone', label: 'Client Access', description: 'Managing client accounts, teams, and roles.' },
  { flag: 'inviteUsersTourDone', label: 'Invite Clients & Teams', description: 'Selecting clients and teams with roles for an invite-only link.' },
  { flag: 'manageTeamsTourDone', label: 'Teams', description: 'Grouping clients into reusable teams.' },
  { flag: 'manageRolesTourDone', label: 'Roles', description: 'Viewing and creating custom permission roles.' },
  { flag: 'transferDockTourDone', label: 'Transfers Dock', description: 'Tracking background uploads and media processing.' },
  { flag: 'viewLogsTourDone', label: 'Log Viewer', description: 'Inspecting client and server audit logs.' },
  { flag: 'settingsTourDone', label: 'Settings', description: 'Finding settings, defaults, and tour preferences.' },
]

const DEFAULTS: Record<OnboardingFlag, boolean> = {
  connectTourDone: false,
  projectsTourDone: false,
  projectDetailTourDone: false,
  quickShareTourDone: false,
  createLinkTourDone: false,
  localUploadTourDone: false,
  transferDockTourDone: false,
  manageUsersTourDone: false,
  inviteUsersTourDone: false,
  manageTeamsTourDone: false,
  manageRolesTourDone: false,
  viewLogsTourDone: false,
  settingsTourDone: false,
  linkDetailsTourDone: false,
  linkDetailsEditTourDone: false,
}

const STORAGE_KEY = 'flow_onboarding_v1'

function load(): Record<OnboardingFlag, boolean> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      const state: Record<OnboardingFlag, boolean> = { ...DEFAULTS }
      for (const key of Object.keys(DEFAULTS) as OnboardingFlag[]) {
        if (typeof parsed[key] === 'boolean') state[key] = parsed[key] as boolean
      }
      // Migrate legacy single dashboardTourDone flag to the Projects list tour so
      // existing users aren't re-shown Projects, while still getting the Project Workspace tour.
      if (parsed.projectsTourDone === undefined && parsed.dashboardTourDone === true) {
        state.projectsTourDone = true
      }
      return state
    }
  } catch { /* ignore */ }
  return { ...DEFAULTS }
}

function persist(state: Record<OnboardingFlag, boolean>) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

const _state = ref<Record<OnboardingFlag, boolean>>(load())

export function useOnboarding() {
  const onboarding = computed(() => _state.value)

  function markDone(flag: OnboardingFlag) {
    _state.value = { ..._state.value, [flag]: true }
    persist(_state.value)
  }

  function resetFlag(flag: OnboardingFlag) {
    _state.value = { ..._state.value, [flag]: false }
    persist(_state.value)
  }

  function resetAll() {
    _state.value = { ...DEFAULTS }
    persist(_state.value)
  }

  function isDone(flag: OnboardingFlag): boolean {
    return _state.value[flag]
  }

  return { onboarding, markDone, resetFlag, resetAll, isDone }
}
