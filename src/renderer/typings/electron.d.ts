// src/types/electron.d.ts

import type { IpcRendererEvent } from 'electron'
import type { SecureTokenApi } from '../../shared/secureTokens'
import type { HttpUploadOpts, HttpUploadProgress, HttpUploadResult } from '../../shared/chunkedUpload'

export type UploadResult = { ok?: boolean; path?: string; error?: string }
export type ProgressPayload = { percent: number; speed?: string; eta?: string }

export type { HttpUploadOpts, HttpUploadProgress, HttpUploadResult }

export type LinkType = 'upload' | 'download' | 'collection' | 'combined'
export type Status = 'active' | 'expired' | 'disabled' | 'archived'

export type LinkItem = {
  id: number | string
  type: LinkType
  title?: string | null
  notes?: string | null
  token?: string | null
  url: string
  downloadUrl?: string | null
  createdAt: number
  expiresAt: number | null
  isDisabled: boolean
  archived?: boolean
  passwordRequired?: boolean
  access_mode?: 'open' | 'restricted'
  auth_mode?: 'none' | 'password'
  allow_comments?: boolean
  generateReviewProxy?: boolean
  adaptiveHls?: boolean
  proxyQualities?: string[]
  watermark?: boolean
  watermarkFile?: string | null
  watermarkSettings?: import('../types/watermark').WatermarkSettings | null
  watermarkText?: import('../types/watermark').TextWatermarkLayer | null
  personalWatermark?: boolean
  watermarkProxyQualities?: string[]
  createdIp?: string | null
  createdUa?: string | null
  owner?: { id?: number|string|null, username?: string|null, display_name?: string|null }
  target?: { dirRel?: string; allowUpload?: boolean; files?: Array<{ id?: string; name?: string; size?: number; mime?: string }> }
  shareMode?: string | null
  thumbnailUrl?: string | null
  upload_enabled?: boolean
  upload_file_bytes?: number | null
  upload_total_bytes?: number | null
  uploaded_bytes?: number
  upload_mbps?: number | null
  download_mbps?: number | null
  share_enabled?: boolean
  auto_share_uploads?: boolean
  auto_watermark_uploads?: boolean
  auto_transcode_uploads?: boolean
  auto_transcode_proxy_qualities?: string[]
  project_id?: number | null
  project_name?: string | null
  project_root_dir?: string | null
  externalLink?: boolean
  /** Review counts for invite-only review links; null otherwise, absent on older servers. */
  review?: LinkReviewSummary | null
}
export type LinkReviewSummary = {
  hasApprover: boolean
  total: number
  pending: number
  approved: number
  changes_requested: number
  rejected: number
}
export type Role = {
  id: number
  name: string
  can_view: boolean
  can_comment: boolean
  can_download: boolean
  can_upload: boolean
  is_system?: boolean
}
export type AccessRow = {
  user_id: number
  user_name?: string
  name?: string
  user_email?: string
  display_color?: string | null
  company?: string | null
  tags?: string[]
  role_id?: number | null
  role_name?: string | null
  role?: {
    id: number
    name: string
    permissions: {
      view: boolean
      comment: boolean
      download: boolean
      upload: boolean
    }
  } | null
  granted_at?: string | null
  is_deleted?: boolean
  is_disabled?: boolean
}
export type Commenter = {
  key: string
  id?: number
  username?: string
  name?: string
  user_email?: string,
  display_color?: string
  company?: string | null
  tags?: string[]
  role_id?: number | null
  role_name?: string | null
  role?: Role | null

}
export type ExistingUser = {
  id?: string | number
  username: string
  name?: string
  user_email?: string
  display_color?: string
  company?: string | null
  tags?: string[]
  role_id?: number | null
  role_name?: string | null
  role?: Role | null
  default_role_id?: number | null
  default_role_name?: string | null
  default_role?: Role | null
}

export type Group = {
  id: number
  name: string
  description?: string | null
  display_color?: string | null
  member_count?: number
  members?: GroupMember[]
  created_at?: string
  updated_at?: string
}

export type GroupMember = {
  membership_id?: number
  user_id: number
  user_name?: string
  name?: string
  user_email?: string
  display_color?: string | null
  company?: string | null
  tags_json?: string | null
  joined_at?: string
}

export type GroupAccessRow = {
  group_id: number
  group_name: string
  group_description?: string | null
  group_color?: string | null
  member_count?: number
  role_id?: number | null
  role_name?: string | null
  role?: {
    id: number
    name: string
    permissions: {
      view: boolean
      comment: boolean
      download: boolean
      upload: boolean
    }
  } | null
  granted_at?: string | null
}

export type TranscodeOptions = {
  inputPath: string
  quality: 'original' | '1080p' | '720p'
  outputFormat: 'mp4' | 'hevc'
  useHardwareAccel: boolean
  preset?: 'fast' | 'balanced' | 'quality'
  watermarkPath?: string
}

export type TranscodeProgress = {
  percent: number
  fps: number
  speed: string
  eta: string
  message: string
}

export type TranscodeResult = { ok?: boolean; outputPath?: string; error?: string }

export type FullTranscodeOptions = {
  inputPath: string
  proxyQualities: ('720p' | '1080p' | 'original')[]
  generateHls: boolean
  watermarkPath?: string
  useHardwareAccel: boolean
  preset?: 'fast' | 'balanced' | 'quality'
}

export type FullTranscodeProgress = {
  phase: 'probe' | 'proxy' | 'hls'
  activeQuality?: string
  perQualityProgress: Record<string, number>
  overallPercent: number
  fps: number
  speed: string
  eta: string
  message: string
}

export type FullTranscodeResult = {
  ok?: boolean
  outputDir?: string
  proxyFiles?: Record<string, string>
  hlsDir?: string | null
  hlsMaster?: string | null
  error?: string
}

export interface ElectronApi {
  isWeb?: boolean
  /** Browser only: the tab's log as JSON lines, for support. */
  exportClientLogs?: () => string
  secureToken?: SecureTokenApi
  ipcRenderer: {
    send: (channel: string, data?: any) => void
    on: (
      channel: string,
      listener: (event: IpcRendererEvent, ...args: any[]) => void
    ) => void
    invoke: <T = any>(channel: string, ...args: any[]) => Promise<T>
    once?: (
      channel: string,
      listener: (event: IpcRendererEvent, ...args: any[]) => void
    ) => void
    removeListener?: (channel: string, listener: (...args: any[]) => void) => void
    removeAllListeners?: (channel: string) => void
  }

  // dialogs / misc
  selectFolder: () => Promise<string | null>
  getOS: () => Promise<string>
  isFirstRunNeeded: (host: string, share: string, smbUser: string) => Promise<boolean>

  // local picks
  pickFiles: () => Promise<Array<{ path: string; name: string; size: number }>>
  pickFolder: () => Promise<Array<{ path: string; name: string; size: number }>>
  pickWatermark: () => Promise<{ path: string; name: string; size: number; dataUrl?: string | null } | null>

  /** -------- HTTP chunked upload (primary path) -------- */
  httpUploadStart: (
    opts: HttpUploadOpts,
    onProgress?: (p: HttpUploadProgress) => void
  ) => Promise<{ id: string; done: Promise<HttpUploadResult> }>

  httpUploadCancel: (id: string) => void

  /** -------- Client-side Transcoding -------- */
  transcodeStart: (
    options: TranscodeOptions,
    onProgress?: (p: TranscodeProgress) => void
  ) => Promise<{ jobId: string; done: Promise<TranscodeResult> }>

  transcodeCancel: (jobId: string) => void

  /** Cancel ALL active client transcodes (used when link is disabled) */
  transcodeCancelAllActive: () => Promise<{ canceled: number }>

  /** Full multi-output transcode (proxies + HLS) */
  fullTranscodeStart: (
    options: FullTranscodeOptions,
    onProgress?: (p: FullTranscodeProgress) => void
  ) => Promise<{ jobId: string; done: Promise<FullTranscodeResult> }>

  fullTranscodeCancel: (jobId: string) => void

  /** Remove a transcode temp directory after rsync */
  cleanupTranscodeTemp: (dirPath: string) => Promise<{ ok: boolean; error?: string }>
  /** Remove a downloaded watermark temp file */
  cleanupWatermarkTemp: (filePath: string) => Promise<{ ok: boolean; error?: string }>

  /** Download a watermark image from the server to a local temp file */
  downloadWatermark: (opts: { apiBase: string; token: string; relPath: string }) => Promise<string | null>

  /** Get hardware acceleration capabilities */
  getTranscodeCapabilities: () => Promise<{
    hasHardwareAccel: boolean
    bestCodecH264: string
    bestCodecHevc: string
    hardwareDescription: string
    ffmpegSource: 'system' | 'bundled'
    ffmpegVersion: string
    probeResults: Record<string, boolean>
  }>

  /** Get the real filesystem path for a File from drag-and-drop (replaces deprecated File.path) */
  getPathForFile: (file: File) => string
}

// Houston owns Window.electron; extend its bridge instead of redeclaring it.
type FlowElectronApi = ElectronApi
declare module '@45drives/houston-common-lib' {
  interface ElectronApi extends FlowElectronApi {}
}

declare global {
  interface Window {
    electronAPI: ElectronApi

    /** New structured logging bridge → handled by main on 'log:info|warn|error' */
    appLog?: {
      info: (event: string, data?: any) => void
      warn: (event: string, data?: any) => void
      error: (event: string, data?: any) => void
    }

    /** (Optional) keep legacy logger if you still use it anywhere */
    logger?: {
      log: (...a: any[]) => void
      warn: (...a: any[]) => void
      error: (...a: any[]) => void
    }
  }
}
export { }
