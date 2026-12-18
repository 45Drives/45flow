export type Bandwidth = { uploadMbps: number | null; downloadMbps: number | null }

export function bandwidthDraft(upload?: number | null, download?: number | null) {
	return { upload: String(upload ?? ''), download: String(download ?? '') }
}

export function parseBandwidth(draft: ReturnType<typeof bandwidthDraft>, upload = true, download = true) {
	const rate = (text: string) => {
		const value = text.trim()
		if (!value) return null
		return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 1000000 ? Number(value) : NaN
	}
	const body: Bandwidth = {
		uploadMbps: upload ? rate(draft.upload) : null,
		downloadMbps: download ? rate(draft.download) : null,
	}
	const error = Object.values(body).some(Number.isNaN)
		? 'Enter a whole number from 1 to 1,000,000 Mbps or leave the limit blank.'
		: ''
	return { body, error }
}
