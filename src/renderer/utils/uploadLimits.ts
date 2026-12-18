import type { LinkItem } from '../typings/electron'

export function limitText(bytes?: number | null) {
	if (!bytes) return ''
	if (bytes >= 1e12) return `${bytes / 1e12} TB`
	if (bytes >= 1e9) return `${bytes / 1e9} GB`
	if (bytes >= 1e6) return `${bytes / 1e6} MB`
	return `${bytes} B`
}

export function uploadLimitsDraft(link?: LinkItem | null) {
	return { file: limitText(link?.upload_file_bytes), total: limitText(link?.upload_total_bytes) }
}

function parseLimit(text: string) {
	if (!text.trim()) return null
	const match = /^(\d+)(?:[.,](\d+))?\s*(TB|GB|MB|B)?$/i.exec(text.trim())
	if (!match) return NaN
	const digits = { B: 0, MB: 6, GB: 9, TB: 12 }[(match[3] || 'GB').toUpperCase()]!
	const fraction = (match[2] || '').replace(/0+$/, '')
	if (fraction.length > digits) return NaN
	const bytes = Number(match[1] + fraction.padEnd(digits, '0'))
	return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : NaN
}

export function parseUploadLimits(draft: ReturnType<typeof uploadLimitsDraft>) {
	const uploadFileBytes = parseLimit(draft.file)
	const uploadTotalBytes = parseLimit(draft.total)
	const error = Number.isNaN(uploadFileBytes) || Number.isNaN(uploadTotalBytes)
		? 'Enter a positive size such as 500 MB, 20 GB or 1.5 TB, or leave the field blank.'
		: uploadFileBytes && uploadTotalBytes && uploadFileBytes > uploadTotalBytes
			? 'The per-file limit cannot exceed the link total.'
			: ''
	return { error, body: { uploadFileBytes, uploadTotalBytes } }
}
