<template>
	<div class="h-full min-h-0 flex items-start justify-center pt-2 overflow-y-auto">
		<div class="mx-auto w-full max-w-screen-2xl px-4 sm:px-6 lg:px-8 pb-6">
			<ProjectBackButton @click="goBack" />
			<div class="grid w-full grid-cols-1 gap-4 text-xl min-w-0">
				<FlowCard variant="plain" class="w-full bg-well rounded-md shadow-xl min-w-0">
					<div class="ss-toned-panel flex flex-col gap-3 text-left min-w-0 p-3">
						<!-- Header -->
						<div class="flex flex-wrap items-start justify-between gap-3 min-w-0" data-tour="create-link-capabilities">
							<div class="min-w-0">
								<h2 class="text-xl font-semibold">Create Link</h2>
								<p class="text-sm opacity-80 -mt-0.5">
									Share files with a client, collect uploads from them, or both, in one link.
								</p>
							</div>
							<div v-if="projects.length" class="flex flex-wrap items-center gap-2 min-w-0 max-w-full w-full sm:w-auto">
								<label class="flex items-center gap-2 text-sm min-w-0 flex-1 sm:flex-initial" data-tour="create-link-project">
									<span class="font-semibold shrink-0">Project</span>
									<select
										v-model="selectedProjectId"
										class="input-textlike px-3 py-1.5 border border-default rounded-lg bg-default text-sm min-w-0 flex-1 sm:flex-initial sm:min-w-[12rem] max-w-full"
										@change="onProjectChange"
									>
										<option v-if="!selectedProjectId" :value="null" disabled>Choose a project</option>
										<option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
									</select>
								</label>
							</div>
						</div>

						<div v-if="initializing" class="border-t border-default pt-6 pb-4">
							<div class="flex flex-col items-center justify-center gap-3 text-center min-h-[16rem]">
								<span class="inline-block w-7 h-7 border-2 border-default border-t-transparent rounded-full animate-spin"></span>
								<div>
									<p class="text-base font-medium">Loading Create Link...</p>
									<p class="text-sm text-default">Resolving project and folder context.</p>
								</div>
							</div>
						</div>

						<template v-else>

						<!-- ══════ Section: Link title ══════ -->
						<section class="border-t border-default pt-3">
							<label class="flex flex-col gap-1.5 min-w-0">
								<span class="text-base font-semibold">Link name <span class="text-xs font-normal opacity-70">(optional)</span></span>
								<input
									type="text"
									v-model.trim="opts.linkTitle.value"
									class="input-textlike border rounded-lg px-3 py-2 w-full text-sm"
									placeholder="e.g. Rough Cut v2 for review"
								/>
							</label>
						</section>

						<!-- ══════ Section: Files to share ══════ -->
						<section class="border-t border-default pt-3 min-w-0" data-tour="create-link-share-files">
							<div class="flex flex-wrap items-baseline justify-between gap-2 mb-1">
								<h3 class="text-base font-semibold">Files to share</h3>
								<span class="text-xs opacity-75">
									Pick what your client should review or download. Check a folder to include everything in it.
									Leave this empty to make an upload-only link.
								</span>
							</div>
							<FileExplorer
								:apiFetch="apiFetch"
								:modelValue="shareFiles"
								@add="onShareAdd"
								@remove="onShareRemove"
								@error="onShareExplorerError"
								:startDir="fileBrowserBase"
								:rootDir="configuredRoot"
								:compact="true"
							/>

							<!-- Selected files -->
							<div v-if="shareFiles.length" class="mt-2 border border-default p-0.5 rounded bg-accent min-w-0">
								<div class="flex flex-wrap items-center justify-between gap-2 px-2 py-1 min-w-0">
									<div class="text-sm font-semibold">
										Selected <span class="text-default">({{ shareFiles.length }})</span>
									</div>
									<div class="flex flex-wrap items-center gap-2">
										<button class="btn btn-secondary text-xs px-2 py-1" @click="showSelected = !showSelected">
											{{ showSelected ? 'Hide' : 'Show' }}
										</button>
										<button class="btn btn-danger text-xs px-2 py-1" @click="shareFiles = []">Clear</button>
									</div>
								</div>

								<div v-show="showSelected" class="max-h-40 overflow-auto min-w-0">
									<div v-for="group in groupedShareFiles" :key="group.dir" class="border-t border-default">
										<div v-if="group.files.length > 1" class="grid items-center grid-cols-[minmax(0,1fr)_auto] min-w-0 bg-well/30">
											<div class="px-3 py-1.5 min-w-0 flex items-center gap-1.5" :title="group.dir">
												<span aria-hidden="true">📁</span>
												<span class="truncate font-medium text-default min-w-0">{{ group.dir.split('/').pop() || group.dir }}/</span>
												<span class="text-default shrink-0">({{ group.files.length }} files)</span>
											</div>
											<button class="btn btn-danger m-1.5 px-2 py-1" @click="removeShareGroup(group.files)" title="Remove entire folder">✕</button>
										</div>
										<div v-for="f in group.files" :key="f"
											class="grid items-center grid-cols-[minmax(0,1fr)_auto] border-t border-default first:border-t-0 text-sm min-w-0">
											<div class="relative px-3 py-2 rounded-md bg-default min-w-0" :class="{ 'ml-4': group.files.length > 1 }" :title="f">
												<span aria-hidden="true"
													class="pointer-events-none absolute inset-0 rounded-md flow-tone-success animate-pulse z-0"></span>
												<span class="truncate block text-default relative z-10 min-w-0">{{ group.files.length > 1 ? f.split('/').pop() : f }}</span>
											</div>
											<button class="btn btn-danger m-2 px-2 py-1" @click="removeShareFile(f)" title="Remove">✕</button>
										</div>
									</div>
								</div>
							</div>
						</section>

						<!-- ══════ Section: Client uploads (single line) ══════ -->
						<section class="border-t border-default pt-3 min-w-0" data-tour="create-link-upload-dest">
							<h3 class="text-base font-semibold mb-2">Details</h3>
							<div class="create-link-upload-row">
								<label class="inline-flex items-center gap-2 select-none cursor-pointer font-semibold text-sm whitespace-nowrap">
									<input type="checkbox" v-model="opts.uploadEnabled.value" class="proxy-quality-checkbox" />
									<span>Let client upload to</span>
								</label>
								<fieldset :disabled="!opts.uploadEnabled.value" class="min-w-0 flex-1" :class="{ 'opacity-50': !opts.uploadEnabled.value }">
									<PathInput
										v-model="uploadDest"
										:apiFetch="apiFetch"
										:dirsOnly="true"
										placeholder="Folder on the server, e.g. /tank/projects/spring/from-client"
										class="create-link-upload-path"
									/>
								</fieldset>
								<button
									type="button"
									class="btn btn-secondary text-sm px-3 py-1.5"
									:disabled="!opts.uploadEnabled.value"
									:aria-expanded="showUploadBrowser"
									@click="showUploadBrowser = !showUploadBrowser"
								>{{ showUploadBrowser ? 'Done' : 'Browse…' }}</button>
							</div>
							<p v-if="opts.uploadEnabled.value && uploadDestIsFilesystemRoot" class="text-xs text-flow-danger mt-1">
								The filesystem root (/) can't receive uploads. Choose a folder.
							</p>
							<p v-else class="text-xs opacity-70 mt-1">
								Client uploads land in this folder. If it doesn't exist yet, 45Flow creates it.
							</p>
							<div v-if="opts.uploadEnabled.value && showUploadBrowser" class="mt-2">
								<FolderPicker
									:key="uploadPickerKey"
									v-model="uploadDest"
									:apiFetch="apiFetch"
									useCase="upload"
									subtitle=""
									:auto-detect-roots="false"
									:allow-entire-tree="false"
									:hide-project-controls="true"
									:startDir="fileBrowserBase || undefined"
									v-model:project="uploadProjectBase"
									v-model:dest="uploadDest"
									:uploadLink="true"
									:compact="true"
								/>
							</div>
						</section>

						<!-- ══════ Section: Link Options ══════ -->
						<section class="pt-1" data-tour="create-link-options">
							<CommonLinkControls>
								<template #expiry>
									<div class="flex flex-col gap-3 min-w-0">
										<div class="flex items-center gap-3 min-w-0">
											<label class="font-semibold whitespace-nowrap shrink-0">Expires in:</label>
											<div class="flex items-center gap-2 min-w-0 flex-1">
												<input
													type="number"
													min="1"
													step="1"
													aria-label="Expires in amount"
													v-model.number="opts.expiresValue.value"
													class="input-textlike border rounded px-3 py-2 w-24"
												/>
												<select v-model="opts.expiresUnit.value" aria-label="Expires in unit" class="input-textlike border rounded px-3 py-2 w-32">
													<option value="hours">hours</option>
													<option value="days">days</option>
													<option value="weeks">weeks</option>
												</select>
											</div>
										</div>
										<div class="flex flex-nowrap gap-1 text-xs min-w-0">
											<button type="button" class="btn btn-secondary w-20" @click="opts.setPreset(1, 'hours')">1 hour</button>
											<button type="button" class="btn btn-secondary w-20" @click="opts.setPreset(1, 'days')">1 day</button>
											<button type="button" class="btn btn-secondary w-20" @click="opts.setPreset(1, 'weeks')">1 week</button>
											<button type="button" class="btn btn-secondary w-20" @click="opts.setNever()">Never</button>
										</div>
										<p class="text-xs text-default">
											After this time the link stops working and clients can no longer open it. Your files stay on the server, and you can extend the link later.
										</p>
									</div>
								</template>

								<template #title>
									<div class="flex flex-col gap-2 min-w-0" :class="{ 'opacity-40 pointer-events-none': !opts.uploadEnabled.value }">
										<span class="font-semibold sm:whitespace-nowrap">After a client uploads</span>
										<template v-if="opts.uploadEnabled.value">
											<label class="flex items-start gap-2 select-none cursor-pointer min-w-0">
												<input
													type="checkbox"
													v-model="autoShareUploads"
													class="proxy-quality-checkbox mt-0.5 shrink-0"
												/>
												<div class="min-w-0">
													<div class="text-sm font-medium">Share uploads back</div>
													<div class="text-xs text-default">
														<template v-if="opts.shareEnabled.value">Add each upload to the files shared on this link.</template>
														<template v-else>Let the client view and download each file right after they upload it, on this same link.</template>
													</div>
												</div>
											</label>
											<label class="flex items-start gap-2 select-none cursor-pointer min-w-0">
												<input
													type="checkbox"
													v-model="autoWatermarkUploads"
													class="proxy-quality-checkbox mt-0.5 shrink-0"
												/>
												<div class="min-w-0">
													<div class="text-sm font-medium">Watermark uploads</div>
													<div class="text-xs text-default">
														Apply this link's watermark settings to new uploads.
													</div>
												</div>
											</label>
											<label class="flex items-start gap-2 select-none cursor-pointer min-w-0">
												<input
													type="checkbox"
													v-model="autoTranscodeUploads"
													class="proxy-quality-checkbox mt-0.5 shrink-0"
												/>
												<div class="min-w-0">
													<div class="text-sm font-medium">Make proxy files for uploads</div>
													<div class="text-xs text-default">
														The server makes proxy files for each video the client uploads.
													</div>
												</div>
											</label>
											<div v-if="autoTranscodeUploads" class="ml-6 flex flex-col gap-1">
												<span class="text-xs font-medium text-default">Proxy sizes</span>
												<div class="flex flex-wrap gap-x-3 gap-y-1">
													<label class="inline-flex items-center gap-2 text-sm">
														<input type="checkbox" class="proxy-quality-checkbox" value="720p"
															:checked="autoTranscodeProxyQualities.includes('720p')"
															@change="toggleAutoTranscodeQuality('720p', ($event.target as HTMLInputElement).checked)" />
														<span>720p</span>
													</label>
													<label class="inline-flex items-center gap-2 text-sm">
														<input type="checkbox" class="proxy-quality-checkbox" value="1080p"
															:checked="autoTranscodeProxyQualities.includes('1080p')"
															@change="toggleAutoTranscodeQuality('1080p', ($event.target as HTMLInputElement).checked)" />
														<span>1080p</span>
													</label>
													<label class="inline-flex items-center gap-2 text-sm">
														<input type="checkbox" class="proxy-quality-checkbox" value="original"
															:checked="autoTranscodeProxyQualities.includes('original')"
															@change="toggleAutoTranscodeQuality('original', ($event.target as HTMLInputElement).checked)" />
														<span>Full Res (MP4)</span>
													</label>
												</div>
											</div>
										</template>
										<p v-else class="text-xs text-default italic">
											Turn on "Let client upload to" above to choose what happens after a client uploads.
										</p>
									</div>
								</template>

								<template #access>
									<div class="flex flex-col gap-1 min-w-0">
										<div class="flex flex-wrap items-center gap-3 min-w-0">
											<span class="font-semibold sm:whitespace-nowrap">Network:</span>
											<div class="flex flex-wrap gap-2 min-w-0" role="radiogroup" aria-label="Network">
												<label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-md cursor-pointer select-none transition border border-default bg-default hover:bg-well/40">
													<input type="radio" name="create-link-access-network" :value="true" v-model="opts.usePublicBase.value" class="h-4 w-4" />
													<span class="text-sm truncate">Internet (outside your network)</span>
												</label>
												<label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-md cursor-pointer select-none transition border border-default bg-default hover:bg-well/40">
													<input type="radio" name="create-link-access-network" :value="false" v-model="opts.usePublicBase.value" class="h-4 w-4" />
													<span class="text-sm truncate">Local Network only</span>
												</label>
											</div>
										</div>
										<p class="text-xs text-default">
											Internet links need port forwarding set up on your router. Local Network links only open for people on the same network as this server (for example, your office).
										</p>
									</div>
								</template>

								<template #accessExtra>
									<div v-if="opts.usePublicBase.value" class="flex flex-col gap-3 min-w-0">
										<CheckPortForwarding :apiFetch="apiFetch" endpoint="/api/forwarding/check" :autoCheckOnMount="false" :showDetails="true" />
									</div>
								</template>

								<template #after>
									<div class="border-t border-default mt-2 pt-2 min-w-0">
										<LinkAccessMode
											v-model="opts.accessMode.value"
											v-model:password="opts.password.value"
											v-model:showPassword="opts.showPassword.value"
											v-model:allowOpenComments="opts.allowOpenComments.value"
											:accessCount="opts.accessCount.value"
											:accessSatisfied="opts.accessSatisfied.value"
											radioName="create-link-access-mode"
											wrapperClass="ss-toned-panel min-w-0 p-3"
											@openUserModal="showAccessModal = true"
											@openCategoriesModal="showCategoriesModal = true"
										/>
									</div>
								</template>
							</CommonLinkControls>
						</section>

						<!-- ══════ Section: Media Options (video/image watermark, proxy) ══════ -->
						<section v-if="sharingMedia || watermarkUploads" class="border-t border-default pt-3"
							:data-tour="sharingMedia ? 'create-link-media-options' : 'create-link-upload-watermark'">
							<h3 v-if="sharingMedia" class="text-base font-semibold mb-2">{{ hasVideoSelected && hasImageSelected ? 'Media Options' : hasVideoSelected ? 'Video Options' : 'Image Options' }}</h3>
							<h3 v-else class="text-base font-semibold mb-2">Watermark for Uploads</h3>
							<p v-if="watermarkUploads" class="text-xs text-default mb-2">This watermark will be applied automatically to new uploads.</p>
							<VideoOptionsPanel
								v-model:proxyQualities="proxyQualities"
								v-model:watermarkEnabled="watermarkEnabled"
								v-model:selectedExistingWatermark="selectedExistingWatermark"
								v-model:showDefaultWatermarks="showDefaultWatermarks"
								:watermarkFile="watermarkFile"
								:existingWatermarkFiles="existingWatermarkFiles"
								:defaultWatermarks="validDefaultWatermarks"
								:effectiveWatermarkPreviewUrl="effectiveWatermarkPreviewUrl"
								:effectiveWatermarkName="effectiveWatermarkName"
								:usingExistingWatermark="usingExistingWatermark"
								:showHeading="false"
								:watermarkLabel="hasVideoSelected && hasImageSelected ? 'Watermark Media' : hasVideoSelected ? 'Watermark Videos' : 'Watermark Images'"
								:pickButtonLabel="usingExistingWatermark ? 'Replace...' : 'Browse...'"
								:hideProxyQualities="!sharingMedia || !hasVideoSelected"
								:hideWatermarkToggle="!sharingMedia"
								:hideWatermarkPicker="isPremiumActive"
								@pickWatermark="pickWatermark"
								@clearWatermark="clearWatermark"
								@refreshWatermarks="loadExistingWatermarks"
							/>

							<!-- Transcoding mode hint -->
							<div v-if="sharingMedia && hasVideoSelected" class="text-xs text-default flex items-center gap-1.5 mt-2">
								<template v-if="clientTranscodeEnabled">
									<span class="text-flow-success">✓</span>
									<span>Client-side transcoding: <strong class="text-default">Enabled</strong> — files will be streamed from the server and transcoded locally</span>
								</template>
								<template v-else>
									<span class="text-blue-500 dark:text-blue-400">ⓘ</span>
									<span>Transcoding will be handled by the server (files are already uploaded)</span>
								</template>
							</div>

							<!-- Existing watermark info message -->
							<p v-if="sharingMedia && existingFileWatermarkMessage && watermarkEnabled" class="text-xs text-flow-success mt-1.5 flex items-center gap-1.5">
								<svg class="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
									<path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
								</svg>
								{{ existingFileWatermarkMessage }}
								<span v-if="watermarkUnchanged" class="text-default">(no re-encode needed)</span>
							</p>

							<!-- Watermark Customizer (premium) or basic preview (free) -->
							<div v-if="watermarkEnabled && (watermarkFile || selectedExistingWatermark || isPremiumActive)" class="mt-3 border-t border-default pt-3">
								<WatermarkCustomizer v-if="isPremiumActive"
									v-model="watermarkSettings"
									v-model:text-layer="watermarkTextLayer"
									v-model:image-enabled="watermarkImageEnabled"
									allow-text
									:watermarkPreviewUrl="effectiveWatermarkPreviewUrl"
									:preview-sample="watermarkPreviewSample"
								>
									<template #image-source>
										<WatermarkImagePicker
											v-model:selectedExistingWatermark="selectedExistingWatermark"
											v-model:showDefaultWatermarks="showDefaultWatermarks"
											:watermarkFile="watermarkFile"
											:existingWatermarkFiles="existingWatermarkFiles"
											:defaultWatermarks="validDefaultWatermarks"
											:effectiveWatermarkName="effectiveWatermarkName"
											:usingExistingWatermark="usingExistingWatermark"
											:pickButtonLabel="usingExistingWatermark ? 'Replace...' : 'Browse...'"
											@pickWatermark="pickWatermark"
											@refreshWatermarks="loadExistingWatermarks"
										/>
									</template>
								</WatermarkCustomizer>
								<WatermarkPreview v-else
									:previewUrl="effectiveWatermarkPreviewUrl"
									label="Watermark (bottom-right)"
								/>
								<FlowNotice v-if="watermarkUploads && textUsesRecipient" tone="warning" size="sm" class="mt-2">
									Automatic uploads have no recipient. Use {link}, {date} or plain text instead of {recipient}, {email} or {company}.
								</FlowNotice>
								<FlowNotice v-else-if="personalCopies" tone="info" size="sm" class="mt-2">
									Each invited person gets their own copy with their details filled in, and only ever sees that copy.
								</FlowNotice>
								<FlowNotice v-else-if="textUsesRecipient" tone="warning" size="sm" class="mt-2">
									Limit access to invited people or remove {recipient}, {email} and {company}.
								</FlowNotice>
							</div>
						</section>

						<section v-if="supportsBandwidth && linkKind" class="border-t border-default pt-3">
							<h3 class="text-base font-semibold mb-2">Bandwidth</h3>
							<BandwidthEditor v-model="speeds" :upload="opts.uploadEnabled.value" :download="opts.shareEnabled.value"
								:disabled="loading" :error="bandwidth.error" />
						</section>
						<section v-if="opts.uploadEnabled.value && supportsUploadLimits" class="border-t border-default pt-3">
							<h3 class="text-base font-semibold mb-2">Upload limits</h3>
							<UploadLimitsEditor v-model="limitsDraft" :disabled="loading" :error="limits.error" />
						</section>

						<!-- ══════ File requirements for uploads (Pro) ══════ -->
						<section v-if="opts.uploadEnabled.value && isPremiumActive" class="border-t border-default pt-3" data-tour="create-link-upload-spec">
							<h3 class="text-base font-semibold mb-2">File requirements</h3>
							<UploadSpecRulesEditor v-model="uploadSpecRules" :disabled="loading" @update:invalid="(v) => (uploadSpecInvalid = v)" />
						</section>

						<!-- ══════ Email ══════ -->
						<section class="border-t border-default pt-4">
							<LinkEmailComposer ref="emailComposer" v-model="emailEnabled" :people="composerPeople" :email-off="egress.isOff('smtp')" :disabled="loading"
								@update:recipients="(v) => (emailRecipients = v)" @update:invalid="(v) => (emailInvalid = v)" />
						</section>

						<!-- ══════ Generate Button ══════ -->
						<section class="border-t border-default pt-4">
							<div v-if="error" class="p-3 rounded flow-tone-danger text-default border mb-3 text-sm text-center">
								{{ error }}
							</div>

							<div class="flex flex-wrap gap-2 w-full min-w-0">
								<button class="btn btn-secondary" :disabled="loading" @click="resetAll">
									Reset
								</button>
								<button
									data-tour="create-link-generate-btn"
									class="btn btn-primary flex-1 min-w-[14rem]"
									:disabled="!canGenerate || loading"
									@click="generateLink"
									title="Create the link with these options"
								>
									<span v-if="loading" class="inline-flex items-center gap-2">
										<span class="inline-block w-4 h-4 border-2 border-default border-t-transparent rounded-full animate-spin"></span>
										Generating…
									</span>
									<span v-else>{{ emailRecipients.length ? 'Generate & Send Flow link' : 'Generate Flow link' }}</span>
								</button>
							</div>
							<p class="text-xs mt-2" :class="linkKind ? 'opacity-80' : 'text-flow-danger'">
								<template v-if="linkKind === 'both'">This link lets your client review {{ shareFiles.length }} file{{ shareFiles.length === 1 ? '' : 's' }} and upload files to you.</template>
								<template v-else-if="linkKind === 'share'">This link lets your client review and download {{ shareFiles.length }} file{{ shareFiles.length === 1 ? '' : 's' }}.</template>
								<template v-else-if="linkKind === 'upload'">No files selected, so this is an upload-only link: your client can send you files.</template>
								<template v-else>Pick files to share, or turn on "Let client upload to", to create a link.</template>
							</p>

							<div v-if="resultUrl" class="p-3 border rounded flex flex-col items-center mt-1 min-w-0">
								<code class="max-w-full break-all">{{ resultUrl }}</code>
								<div class="flex flex-wrap gap-2 mt-2">
									<button class="btn btn-secondary" @click="copyResult">Copy</button>
									<button class="btn btn-primary" @click="openResult">Open</button>
								</div>
							</div>
							<EmailInvitationPanel v-if="resultUrl && createdLinkId" compact :email-off="egress.isOff('smtp')" :key="createdLinkId"
								:link-id="createdLinkId" :api-fetch="apiFetch" :auto-send="createdLinkEmails" class="mt-3 text-left" />
						</section>
						</template>
					</div>
				</FlowCard>
			</div>
		</div>
	</div>

	<!-- Outputs Exist Modal -->
	<ConfirmDeleteModal
		v-model="showOutputsExistModal"
		title="Proxy Files Already Exist"
		message="Streams or proxy files already exist for one or more selected files. Overwrite to make them again, or choose Generate Link to keep the existing ones."
		confirmText="Overwrite"
		cancelText="Generate Link"
		:danger="false"
		:closeIsCancel="false"
		@confirm="resolveOutputsExist('overwrite')"
		@cancel="resolveOutputsExist('keep')"
		@close="resolveOutputsExist('cancel')"
	/>

	<!-- Add Users Modal -->
	<AddUsersModal
		v-model="showAccessModal"
		:apiFetch="apiFetch"
		roleHint="view"
		:preselected="opts.accessUsers.value.map(c => ({
			id: c.id,
			username: c.username || '',
			name: c.name,
			user_email: c.user_email,
			display_color: c.display_color,
			role_id: c.role_id ?? undefined,
			role_name: c.role_name ?? undefined,
		}))"
		:preselectedGroups="opts.accessGroups.value"
		@apply="onApplyUsers"
	/>

	<!-- Category Management Modal (staged — the link does not exist yet) -->
	<CategoryManagementModal
		:is-open="showCategoriesModal"
		staged
		:categories="opts.stagedCommentCategories.value"
		@close="showCategoriesModal = false"
		@categories-updated="opts.stagedCommentCategories.value = $event"
	/>
</template>

<style scoped>
.create-link-upload-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.6rem;
	min-width: 0;
}

.create-link-upload-row fieldset {
	border: 0;
	padding: 0;
	margin: 0;
	min-width: min(18rem, 100%);
}

.create-link-upload-row :deep(.create-link-upload-path input) {
	border: 1px solid var(--border-default, currentColor);
	border-radius: 0.5rem;
	padding: 0.4rem 0.75rem;
	font-size: 0.875rem;
}
</style>

<script setup lang="ts">
import FlowCard from '../ui/FlowCard.vue'
import ProjectBackButton from '../components/ProjectBackButton.vue'
import FlowNotice from '../ui/FlowNotice.vue'
import { writeClipboard } from '../clipboard'
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'

import { Notification } from '@45drives/houston-common-ui'
import { useApi } from '../composables/useApi'
import { useResilientNav } from '../composables/useResilientNav'
import { DEFAULT_PROXY_QUALITY, linkProxyDefaults, useLinkOptions, type LinkProxySettings } from '../composables/useLinkOptions'
import { useExternalAddressReadiness, describeExternalAddressNotReady, describeExternalLinkCreateError, resolveCopyUrl } from '../composables/useExternalAddressReadiness'
import { useHeader } from '../composables/useHeader'
import { pushNotification } from '../composables/useNotificationQueue'
import { signalLinkCreated } from '../composables/useLinkRefresh'
import { useActiveProject } from '../composables/useActiveProject'
import { useTransferProgress } from '../composables/useTransferProgress'
import { useRemoteTranscode } from '../composables/useRemoteTranscode'
import { useClientTranscode } from '../composables/useClientTranscode'
import FolderPicker from '../components/FolderPicker.vue'
import FileExplorer from '../components/FileExplorer.vue'
import PathInput from '../components/PathInput.vue'
import CommonLinkControls from '../components/CommonLinkControls.vue'
import LinkEmailComposer from '../components/LinkEmailComposer.vue'
import { useEgressSwitches } from '../composables/useEgressSwitches'
import UploadSpecRulesEditor from '../components/UploadSpecRulesEditor.vue'
import UploadLimitsEditor from '../components/UploadLimitsEditor.vue'
import BandwidthEditor from '../components/BandwidthEditor.vue'
import { bandwidthDraft, parseBandwidth } from '../utils/bandwidth'
import { parseUploadLimits, uploadLimitsDraft } from '../utils/uploadLimits'
import { hasAnySpecRule, type UploadSpecRules } from '../utils/uploadSpec'
import EmailInvitationPanel, { type InvitePerson } from '../components/EmailInvitationPanel.vue'
import LinkAccessMode from '../components/LinkAccessMode.vue'
import CheckPortForwarding from '../components/CheckPortForwarding.vue'
import VideoOptionsPanel from '../components/VideoOptionsPanel.vue'
import WatermarkCustomizer from '../components/WatermarkCustomizer.vue'
import WatermarkImagePicker from '../components/WatermarkImagePicker.vue'
import { loadProjectWatermarks, canonicalWatermarkSelection } from '../composables/projectWatermarks'
import { uploadErrorMessage } from '../utils/uploadErrorMessage'
import WatermarkPreview from '../components/WatermarkPreview.vue'
import { useLicenseStatus } from '../composables/useLicenseStatus'
import { useContextTour } from '../composables/useContextTour'
import type { TourStep } from '../composables/useTourManager'
import ConfirmDeleteModal from '../components/modals/ConfirmDeleteModal.vue'
import AddUsersModal from '../components/modals/AddUsersModal.vue'
import CategoryManagementModal from '../components/modals/CategoryManagementModal.vue'
import { useCommentCategories } from '../composables/useCommentCategories'
import { DEFAULT_45FLOW_WATERMARKS, createDefaultWatermarkSettings, isUsableTextLayer, normalizeTextLayer, templateUsesRecipientVariables, type WatermarkSettings, type Default45FlowWatermark, type TextWatermarkLayer } from '../types/watermark'
import { buildLinkWatermarkFields, buildRecipientLinkFields, buildRecipientPolicy, buildSpec } from '../utils/watermarkRequest'
import { readGlobalWatermark, type GlobalWatermarkFields } from '../utils/globalWatermark'

useHeader('Create Link')
const route = useRoute()
const { apiFetch, meta } = useApi()
const egress = useEgressSwitches(apiFetch)
void egress.load()
const { to } = useResilientNav()
const { activeProject: globalActiveProject } = useActiveProject()
const transfer = useTransferProgress()
const { runRemoteTranscode } = useRemoteTranscode()
const { enabled: clientTranscodeEnabled } = useClientTranscode()
const opts = useLinkOptions()
const { checkExternalAddressReady } = useExternalAddressReadiness()

const { isPremiumActive } = useLicenseStatus()
const { getDefaultCategories } = useCommentCategories()

const showAccessModal = ref(false)
const showCategoriesModal = ref(false)
let draftLinkToken = ''

function onApplyUsers(users: any[], groups?: any[]) {
	opts.accessUsers.value = users.map(u => {
		const username = (u.username || '').trim()
		const name = (u.name || username).trim()
		const user_email = u.user_email?.trim() || undefined
		return {
			key: `${name}|${user_email || ''}|${username}`,
			id: u.id,
			username,
			name,
			user_email,
			display_color: u.display_color,
			role_id: u.role_id ?? null,
			role_name: u.role_name ?? null,
		}
	})
	opts.accessGroups.value = groups || []
}

// ── Projects ──
interface Project { id: number; name: string; root_dir: string; description: string | null; link_count: number }
const projects = ref<Project[]>([])
const selectedProjectId = ref<number | null>(null)
const selectedProject = computed(() => projects.value.find(p => p.id === selectedProjectId.value) || null)

// ── Upload ──
const uploadDest = ref('')
const uploadProjectBase = ref('')
const uploadPickerKey = ref(0)
const showUploadBrowser = ref(false)
const autoShareUploads = ref(false)
const autoWatermarkUploads = ref(false)
const autoTranscodeUploads = ref(true)
const uploadSpecRules = ref<UploadSpecRules | null>(null)
const supportsUploadLimits = ref(false)
const supportsBandwidth = ref(false)
const speeds = ref(bandwidthDraft())
const bandwidth = computed(() => parseBandwidth(speeds.value, opts.uploadEnabled.value, opts.shareEnabled.value))
const limitsDraft = ref(uploadLimitsDraft())
const limits = computed(() => parseUploadLimits(limitsDraft.value))
const uploadSpecInvalid = ref(false)
const autoTranscodeProxyQualities = ref<string[]>([DEFAULT_PROXY_QUALITY])
function toggleAutoTranscodeQuality(quality: string, checked: boolean) {
	const set = new Set(autoTranscodeProxyQualities.value)
	if (checked) set.add(quality)
	else set.delete(quality)
	autoTranscodeProxyQualities.value = Array.from(set)
}

// ── Share ──
const shareFiles = ref<string[]>([])
const configuredRoot = ref('')
const fileBrowserBase = computed(() => selectedProject.value?.root_dir || configuredRoot.value || '')
const showSelected = ref(false)

// ── Video / Watermark ──
const proxyQualities = ref<string[]>([DEFAULT_PROXY_QUALITY])
const watermarkEnabled = ref(false)
const watermarkFile = ref<{ path: string; name: string; size: number; dataUrl?: string | null } | null>(null)
const selectedExistingWatermark = ref('')
const showDefaultWatermarks = ref(false)
const existingWatermarkFiles = ref<string[]>([])
const validDefaultWatermarks = ref<Default45FlowWatermark[]>([])
const existingWatermarkPreviewUrl = ref<string | null>(null)
const watermarkSettings = ref<WatermarkSettings>(createDefaultWatermarkSettings())
// Pro: image or text watermark (never both). Text that names the recipient gives every
// invited person their own watermarked copy (restricted links only).
const watermarkTextLayer = ref<TextWatermarkLayer | null>(null)
const watermarkImageEnabled = ref(true)
let mediaDefaults: GlobalWatermarkFields & LinkProxySettings = {}
function seedMediaDefaults() {
	const proxies = linkProxyDefaults(mediaDefaults)
	proxyQualities.value = proxies.share
	autoTranscodeUploads.value = true
	autoTranscodeProxyQualities.value = proxies.uploads
	const draft = readGlobalWatermark(mediaDefaults, isPremiumActive.value)
	watermarkSettings.value = draft.settings
	watermarkTextLayer.value = draft.text
	watermarkImageEnabled.value = draft.imageEnabled
	if (draft.imageId) {
		selectedExistingWatermark.value = canonicalWatermarkSelection(draft.imageId, validDefaultWatermarks.value)
	}
}
const activeTextLayer = computed(() =>
	isPremiumActive.value && watermarkEnabled.value && isUsableTextLayer(watermarkTextLayer.value)
		? normalizeTextLayer(watermarkTextLayer.value) : null)
const imageWatermarkActive = computed(() =>
	watermarkEnabled.value && !activeTextLayer.value && (!isPremiumActive.value || watermarkImageEnabled.value))
const textUsesRecipient = computed(() => !!activeTextLayer.value && templateUsesRecipientVariables(activeTextLayer.value.template))
const personalCopies = computed(() => textUsesRecipient.value && opts.accessMode.value === 'restricted')
const watermarkPreviewSample = computed(() => {
	const first = opts.accessUsers.value[0]
	return { link: opts.linkTitle.value, recipient: first?.name || first?.username || '', email: first?.user_email || '' }
})

const effectiveWatermarkPreviewUrl = computed<string>(() =>
	watermarkFile.value?.dataUrl || existingWatermarkPreviewUrl.value || ''
)
const effectiveWatermarkName = computed(() => {
	if (watermarkFile.value?.name) return watermarkFile.value.name
	if (selectedExistingWatermark.value) {
		const builtin = validDefaultWatermarks.value.find(w => w.path === selectedExistingWatermark.value)
		if (builtin) return builtin.name
		return selectedExistingWatermark.value.split('/').pop() || ''
	}
	return ''
})
const usingExistingWatermark = computed(() => !watermarkFile.value && !!selectedExistingWatermark.value)

// ── Pre-existing watermark detection (files that already have watermarks applied) ──
const existingFileWatermark = ref<{
	watermarkFile: string
	watermarkSettings: WatermarkSettings | null
} | null>(null)
const existingFileWatermarkMessage = ref('')
const watermarkUnchanged = computed(() => {
	if (!imageWatermarkActive.value || !existingFileWatermark.value) return false
	const origFile = existingFileWatermark.value.watermarkFile
	const origSettings = existingFileWatermark.value.watermarkSettings
	const curFile = watermarkFile.value?.path || selectedExistingWatermark.value || ''
	if (!curFile || curFile !== origFile) return false
	if (!origSettings) return true // same file, no settings to compare
	const cur = watermarkSettings.value
	return (
		cur.scale === origSettings.scale &&
		cur.opacity === origSettings.opacity &&
		cur.rotation === origSettings.rotation &&
		cur.position.x === origSettings.position.x &&
		cur.position.y === origSettings.position.y &&
		cur.position.xUnit === origSettings.position.xUnit &&
		cur.position.yUnit === origSettings.position.yUnit &&
		cur.position.anchor === origSettings.position.anchor
	)
})

const videoExts = new Set([
	'mp4', 'mov', 'm4v', 'mkv', 'webm', 'avi', 'wmv', 'flv',
	'mpg', 'mpeg', 'm2v', '3gp', '3g2', 'mxf', 'ts', 'm2ts', 'mts',
	'ogv', 'vob', 'divx', 'f4v', 'asf', 'rm', 'rmvb', 'm4s',
	'r3d', 'braw', 'ari', 'cine', 'dav', 'crm', 'nraw', 'cdx', 'prores',
	'mod', 'tod', 'mj2', 'qt', 'dv', 'hevc', 'h264', 'h265',
	'vp8', 'vp9', 'av1', 'dnxhd',
])

const imageExts = new Set([
	'jpg', 'jpeg', 'jfif', 'png', 'gif', 'webp', 'bmp', 'tiff', 'tif',
	'avif', 'heic', 'heif', 'jp2', 'jxl', 'svg',
])

const hasVideoSelected = computed(() =>
	shareFiles.value.some(f => {
		const ext = (f.split('.').pop() || '').toLowerCase()
		return videoExts.has(ext)
	})
)

const hasImageSelected = computed(() =>
	shareFiles.value.some(f => {
		const ext = (f.split('.').pop() || '').toLowerCase()
		return imageExts.has(ext)
	})
)

const hasMediaSelected = computed(() => hasVideoSelected.value || hasImageSelected.value)
const sharingMedia = computed(() => opts.shareEnabled.value && hasMediaSelected.value)
const watermarkUploads = computed(() => opts.uploadEnabled.value && autoWatermarkUploads.value)

// ── State ──
const loading = ref(false)
const initializing = ref(true)
const error = ref<string | null>(null)
const resultUrl = ref('')
// Older servers don't return the new link's id; then the email step is hidden.
const createdLinkId = ref<number | null>(null)
// Emailing the link: chosen before it's created, sent by the result panel once it exists.
const emailComposer = ref<InstanceType<typeof LinkEmailComposer> | null>(null)
const emailEnabled = ref(false)
const emailRecipients = ref<string[]>([])
const emailInvalid = ref<string[]>([])
const createdLinkEmails = ref<string[]>([])
const composerPeople = computed<InvitePerson[]>(() => opts.accessMode.value === 'restricted'
	? opts.accessUsers.value.map(u => ({ name: u.name, user_name: u.username, email: u.user_email }))
	: [])

// ── Computed ──
// The share root is a valid upload destination; only the filesystem root ("/") is not.
const uploadDestIsFilesystemRoot = computed(() => {
	const raw = uploadDest.value.trim()
	return !!raw && raw.replace(/\/+$/, '') === ''
})

// Sharing is implied by selecting files; with nothing selected the link is upload-only.
watch(() => shareFiles.value.length, (n) => { opts.shareEnabled.value = n > 0 }, { immediate: true })

const linkKind = computed<'both' | 'share' | 'upload' | null>(() => {
	const share = shareFiles.value.length > 0
	const upload = opts.uploadEnabled.value
	if (share && upload) return 'both'
	if (share) return 'share'
	if (upload) return 'upload'
	return null
})

const canGenerate = computed(() => {
	if (textUsesRecipient.value && (!personalCopies.value || watermarkUploads.value)) return false
	if (!linkKind.value) return false
	if (bandwidth.value.error) return false
	if (opts.passwordRequired.value) return false
	if (!opts.accessSatisfied.value) return false
	if (opts.uploadEnabled.value && !uploadDest.value.trim()) return false
	if (opts.uploadEnabled.value && uploadDestIsFilesystemRoot.value) return false
	if (opts.uploadEnabled.value && limits.value.error) return false
	if (opts.shareEnabled.value && shareFiles.value.length === 0) return false
	if (emailInvalid.value.length) return false
	if (opts.uploadEnabled.value && isPremiumActive.value && uploadSpecInvalid.value) return false
	return true
})

// ── Methods ──
// File requirements are saved after the link exists; a failure leaves the link
// usable without a check, so warn instead of failing the whole create.
async function saveUploadSpec(linkId: number | null) {
	if (!opts.uploadEnabled.value || !isPremiumActive.value || !hasAnySpecRule(uploadSpecRules.value)) return
	try {
		if (!linkId) throw new Error('the server did not return the new link ID')
		await apiFetch(`/api/links/${linkId}/upload-spec`, {
			method: 'PUT', body: JSON.stringify({ rules: uploadSpecRules.value }), retry: 0, exposeServerMessage: true,
		})
	} catch (e: any) {
		pushNotification(new Notification('File requirements not saved',
			`The link was created, but uploads won't be checked: ${e?.message || 'unknown error'}. Set them in Link Details.`,
			'warning', 10000))
	}
}

function onProjectChange() {
	opts.projectId.value = selectedProjectId.value
	const root = selectedProject.value?.root_dir || configuredRoot.value || ''
	uploadProjectBase.value = root
	uploadDest.value = root
	uploadPickerKey.value++
}

function onShareAdd(paths: string[]) {
	const base = fileBrowserBase.value
	paths.forEach(p => {
		let full = p
		if (base && !p.startsWith('/')) {
			full = `/${base.replace(/^\/+/, '')}/${p.replace(/^\/+/, '')}`.replace(/\/+/g, '/')
		} else if (!p.startsWith('/')) {
			full = '/' + p
		}
		if (!shareFiles.value.includes(full)) shareFiles.value.push(full)
	})
}

function onShareRemove(paths: string[]) {
	shareFiles.value = shareFiles.value.filter(f => !paths.includes(f))
}

function onShareExplorerError(message: string) {
	pushNotification(new Notification('Selection Failed', message, 'error', 8000))
}

function removeShareFile(f: string) {
	shareFiles.value = shareFiles.value.filter(x => x !== f)
}

// Groups shareFiles by parent directory so a fully-selected folder shows as one
// unit (folder header + its files) instead of a flat list of unrelated paths.
const groupedShareFiles = computed(() => {
	const groups = new Map<string, string[]>()
	for (const f of shareFiles.value) {
		const idx = f.lastIndexOf('/')
		const dir = idx > 0 ? f.slice(0, idx) : '/'
		if (!groups.has(dir)) groups.set(dir, [])
		groups.get(dir)!.push(f)
	}
	return Array.from(groups.entries())
		.map(([dir, files]) => ({ dir, files }))
		.sort((a, b) => a.dir.localeCompare(b.dir))
})

function removeShareGroup(files: string[]) {
	shareFiles.value = shareFiles.value.filter(f => !files.includes(f))
}

// ── Watermark ──
async function loadExistingWatermarks() {
	try {
		const projectId = selectedProjectId.value
		const { custom: serverWatermarks, defaults } = await loadProjectWatermarks(apiFetch, projectId)
		if (projectId !== selectedProjectId.value) return
		validDefaultWatermarks.value = defaults
		selectedExistingWatermark.value = canonicalWatermarkSelection(selectedExistingWatermark.value, defaults)
		existingWatermarkFiles.value = serverWatermarks
		const allFiles = [...serverWatermarks, ...validDefaultWatermarks.value.map(w => w.path)]
		if (selectedExistingWatermark.value && !allFiles.includes(selectedExistingWatermark.value)) selectedExistingWatermark.value = ''
		if (!selectedExistingWatermark.value && allFiles.length) {
			const last = canonicalWatermarkSelection(localStorage.getItem('45flow-last-watermark') || '', defaults)
			if (last && allFiles.includes(last)) {
				selectedExistingWatermark.value = last
			} else if (allFiles.length) {
				selectedExistingWatermark.value = allFiles[0]
			}
		}
	} catch {
		existingWatermarkFiles.value = []
		validDefaultWatermarks.value = []
	}
}

function pickWatermark() {
	window.electron.pickWatermark().then(f => {
		if (f) {
			watermarkFile.value = f
			selectedExistingWatermark.value = ''
		}
	})
}

function clearWatermark() {
	watermarkFile.value = null
	selectedExistingWatermark.value = ''
	existingWatermarkPreviewUrl.value = null
}

// ── Watermark upload helpers ──
function resolveWatermarkDirRel() {
	const root = selectedProject.value?.root_dir || configuredRoot.value
	return `${root.replace(/^\/+|\/+$/g, '')}/.45flow/watermarks`
}

function resolveWatermarkRelPath() {
	const name = String(watermarkFile.value?.name || '').replace(/\\/g, '/').replace(/^\/+/, '').trim()
	if (!name) return ''
	return `${resolveWatermarkDirRel()}/${name}`
}

function resolveWatermarkPathForApi(idOrPath: string) {
	const canonical = canonicalWatermarkSelection(idOrPath, validDefaultWatermarks.value)
	if (canonical !== idOrPath) return canonical
	const builtin = DEFAULT_45FLOW_WATERMARKS.find(wm => wm.id === idOrPath)
	if (builtin) return builtin.path
	return idOrPath
}

// Resolves the currently-picked watermark (existing server file, built-in, or a
// newly-browsed local file) into the path the API expects, uploading it first if needed.
async function resolveWatermarkFilePathForApi(): Promise<{ ok: boolean; wmFilePath: string; error?: string }> {
	const selectedServerWatermark = String(selectedExistingWatermark.value || '').trim()
	if (selectedServerWatermark) {
		return { ok: true, wmFilePath: resolveWatermarkPathForApi(selectedServerWatermark) }
	}
	if (watermarkFile.value) {
		const up = await uploadWatermarkToServer()
		if (!up.ok) return { ok: false, wmFilePath: '', error: up.error || 'Watermark upload failed' }
		return { ok: true, wmFilePath: up.relPath || resolveWatermarkRelPath() || watermarkFile.value.name }
	}
	return { ok: true, wmFilePath: '' }
}

async function serverFileExists(relPath: string) {
	const clean = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '')
	if (!clean) return false
	const idx = clean.lastIndexOf('/')
	const dir = idx >= 0 ? clean.slice(0, idx) : ''
	const name = idx >= 0 ? clean.slice(idx + 1) : clean
	if (!name) return false
	try {
		const data = await apiFetch(`/api/files?dir=${encodeURIComponent(dir || '.')}`, { method: 'GET' })
		const entries = Array.isArray(data?.entries) ? data.entries : []
		return entries.some((e: any) => !e?.isDir && String(e?.name || '') === name)
	} catch {
		return false
	}
}

async function ensureServerDirExists(dir: string) {
	const clean = String(dir || '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '')
	try {
		await apiFetch(`/api/files?dir=${encodeURIComponent(clean || '.')}&dirsOnly=1&ensure=1`, { method: 'GET' })
		return true
	} catch {
		return false
	}
}

async function uploadWatermarkToServer(): Promise<{ ok: boolean; relPath?: string; error?: string }> {
	if (!watermarkFile.value) return { ok: false, error: 'no watermark file' }

	// Check if watermark already exists on server
	const existingRelPath = resolveWatermarkRelPath()
	if (existingRelPath && await serverFileExists(existingRelPath)) {
		return { ok: true, relPath: existingRelPath }
	}

	// Upload via HTTP
	const destDir = `/${resolveWatermarkDirRel()}`
	const ensured = await ensureServerDirExists(destDir)
	if (!ensured) return { ok: false, error: 'failed to prepare remote watermark directory' }

	const { done } = await window.electron.httpUploadStart({
		src: watermarkFile.value.path,
		apiBase: meta.value.apiBase || '',
		apiToken: meta.value.token || '',
		dest: destDir,
	})
	const res = await done
	if (!res?.ok) return { ok: false, error: uploadErrorMessage(res?.error) }
	return { ok: true, relPath: resolveWatermarkRelPath() }
}

async function fetchWatermarkPreview(relPath: string) {
	try {
		const base = meta.value.apiBase ?? ''
		const token = meta.value.token ?? ''
		const builtin = DEFAULT_45FLOW_WATERMARKS.find(wm => wm.id === relPath || wm.path === relPath)
		const previewPath = builtin ? builtin.path : relPath
		const url = `${base}/api/files/watermark-preview?path=${encodeURIComponent(previewPath)}`
		const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
		if (!res.ok) { existingWatermarkPreviewUrl.value = null; return }
		const blob = await res.blob()
		existingWatermarkPreviewUrl.value = await new Promise<string>((resolve, reject) => {
			const reader = new FileReader()
			reader.onloadend = () => resolve(reader.result as string)
			reader.onerror = reject
			reader.readAsDataURL(blob)
		})
	} catch {
		existingWatermarkPreviewUrl.value = null
	}
}

watch(selectedExistingWatermark, (v) => {
	if (v) fetchWatermarkPreview(v)
	else existingWatermarkPreviewUrl.value = null
})

// ── Detect pre-existing watermarks on selected files ──
async function checkExistingWatermarkInfo() {
	const paths = shareFiles.value
	if (paths.length === 0) {
		existingFileWatermark.value = null
		existingFileWatermarkMessage.value = ''
		return
	}
	try {
		const data = await apiFetch('/api/files/watermark-info', {
			method: 'POST',
			body: JSON.stringify({ filePaths: paths }),
		})
		const files: any[] = data?.files || []
		if (files.length === 0) {
			existingFileWatermark.value = null
			existingFileWatermarkMessage.value = ''
			return
		}
		// Use the first file's watermark info as the reference
		const first = files[0]
		existingFileWatermark.value = {
			watermarkFile: first.watermarkFile || '',
			watermarkSettings: first.watermarkSettings || null,
		}
		// Auto-enable watermark toggle and load existing settings
		if (isPremiumActive.value && first.watermarkText?.text && !first.watermarkFile) {
			watermarkTextLayer.value = normalizeTextLayer({ ...first.watermarkText, template: first.watermarkText.text })
			watermarkImageEnabled.value = false
		} else if (first.watermarkFile) {
			watermarkTextLayer.value = null
			watermarkImageEnabled.value = true
		}
		watermarkEnabled.value = true
		if (first.watermarkFile) {
			selectedExistingWatermark.value = first.watermarkFile
			void fetchWatermarkPreview(first.watermarkFile)
		}
		if (isPremiumActive.value && first.watermarkSettings) {
			watermarkSettings.value = {
				position: {
					x: first.watermarkSettings.position?.x ?? 3,
					y: first.watermarkSettings.position?.y ?? 3,
					xUnit: first.watermarkSettings.position?.xUnit ?? '%',
					yUnit: first.watermarkSettings.position?.yUnit ?? '%',
					anchor: first.watermarkSettings.position?.anchor ?? 'bottom-right',
				},
				scale: first.watermarkSettings.scale ?? 35,
				opacity: first.watermarkSettings.opacity ?? 70,
				rotation: first.watermarkSettings.rotation ?? 0,
			}
		}
		const wmName = (first.watermarkFile || '').split('/').pop() || 'watermark'
		const count = files.length
		existingFileWatermarkMessage.value = count === paths.length
			? `${count === 1 ? 'File already has' : 'All files already have'} watermark: ${wmName}`
			: `${count} of ${paths.length} file${paths.length > 1 ? 's' : ''} already watermarked with: ${wmName}`
	} catch {
		existingFileWatermark.value = null
		existingFileWatermarkMessage.value = ''
	}
}

watch(shareFiles, () => {
	void checkExistingWatermarkInfo()
}, { deep: true })

watch(showDefaultWatermarks, () => {
	void loadExistingWatermarks()
})

// Both destinations use the same editor. Never leave automatic uploads enabled
// with the editor switched off when adding/removing shared files.
watch([watermarkUploads, sharingMedia], ([automatic, sharing], [, wasSharing]) => {
	if (automatic || !sharing) watermarkEnabled.value = automatic
	else if (!wasSharing) watermarkEnabled.value = readGlobalWatermark(mediaDefaults, isPremiumActive.value).enabled
})
watch(watermarkEnabled, enabled => {
	if (!enabled && watermarkUploads.value) autoWatermarkUploads.value = false
})

watch(configuredRoot, () => {
	void loadExistingWatermarks()
})
watch(selectedProjectId, () => { void loadExistingWatermarks() })

// ── Outputs Exist Dialog ──
const showOutputsExistModal = ref(false)
let outputsExistResolver: ((action: 'overwrite' | 'keep' | 'cancel') => void) | null = null

function showOutputsExistPrompt(): Promise<'overwrite' | 'keep' | 'cancel'> {
	showOutputsExistModal.value = true
	return new Promise(resolve => { outputsExistResolver = resolve })
}

function resolveOutputsExist(action: 'overwrite' | 'keep' | 'cancel') {
	if (outputsExistResolver) {
		outputsExistResolver(action)
		outputsExistResolver = null
	}
	showOutputsExistModal.value = false
}

async function fetchProjects() {
	try {
		const data = await apiFetch('/api/projects')
		supportsUploadLimits.value = data.supportsUploadLimits === true
		supportsBandwidth.value = data.supportsBandwidthLimits === true
		projects.value = data.projects || []
	} catch {}
}

async function generateLink() {
	if (bandwidth.value.error) return
	if (opts.uploadEnabled.value && limits.value.error) return
	if (opts.uploadEnabled.value && autoTranscodeUploads.value && autoTranscodeProxyQualities.value.length === 0) {
		error.value = 'Select at least one proxy resolution for auto-transcode.'
		return
	}

	loading.value = true
	error.value = null
	resultUrl.value = ''
	createdLinkId.value = null

	try {
		const optionsBody = opts.buildOptionsBody()
		const body: any = { ...optionsBody }

		body.uploadEnabled = opts.uploadEnabled.value
		body.shareEnabled = opts.shareEnabled.value
		if (supportsBandwidth.value) Object.assign(body, bandwidth.value.body)

		// Seed the default set when comments are on and the user never customised categories.
		if (body.allowComments && !body.commentCategories) {
			body.commentCategories = getDefaultCategories()
		}

		if (opts.uploadEnabled.value && uploadDest.value.trim()) {
			if (supportsUploadLimits.value) Object.assign(body, limits.value.body)
			body.uploadDir = '/' + uploadDest.value.replace(/^\/+/, '')
			body.autoShareUploads = autoShareUploads.value
			body.autoWatermarkUploads = autoWatermarkUploads.value
			body.autoTranscodeUploads = autoTranscodeUploads.value
			if (autoTranscodeUploads.value) {
				body.autoTranscodeProxyQualities = autoTranscodeProxyQualities.value.slice()
			}
		}

		if (opts.shareEnabled.value) {
			const wantsProxy = hasVideoSelected.value && proxyQualities.value.length > 0
			body.generateReviewProxy = wantsProxy
			body.hls = hasVideoSelected.value

			if (wantsProxy) {
				body.proxyQualities = proxyQualities.value.slice()
			}

			if (shareFiles.value.length === 1) body.filePath = shareFiles.value[0]
			else body.filePaths = shareFiles.value.slice()

			// When client-side transcoding is enabled for video, tell the server
			// to client-claim the transcode jobs so the server worker doesn't steal them
			if (clientTranscodeEnabled.value && hasVideoSelected.value) {
				body.clientTranscode = true
			}
		}

		if (watermarkUploads.value || (sharingMedia.value && watermarkEnabled.value)) {
			const textLayer = activeTextLayer.value
			if (watermarkUploads.value && textUsesRecipient.value) {
				error.value = 'Remove recipient variables from the watermark or turn off Watermark uploads.'
				return
			}
			if (textUsesRecipient.value && !personalCopies.value) {
				error.value = 'Limit access to invited people or remove recipient variables.'
				return
			}
			if (textLayer && personalCopies.value) {
				// Each recipient's copy is rendered by the server; the shared (staff) copy stays clean.
				Object.assign(body, buildRecipientLinkFields(buildRecipientPolicy(
					buildSpec({ imageEnabled: false, imageFile: '', imageSettings: watermarkSettings.value, textLayer }), [])))
			} else {
				const image = imageWatermarkActive.value ? await resolveWatermarkFilePathForApi() : null
				if (image && !image.ok) {
					error.value = image.error || 'Watermark upload failed'
					return
				}
				const fields = buildLinkWatermarkFields({
					premium: isPremiumActive.value, imageFile: image?.wmFilePath || '',
					imageSettings: watermarkSettings.value, textLayer,
				})
				if (!fields.watermark) {
					error.value = isPremiumActive.value
						? 'Choose a watermark image or add watermark text, or turn the watermark off.'
						: 'Choose a watermark image or turn the watermark off.'
					return
				}
				Object.assign(body, fields)
				if (sharingMedia.value && fields.watermarkFile && watermarkUnchanged.value) body.useExistingWatermarkOnly = true
			}
		}

		const doRequest = () => apiFetch('/api/magic-link', {
			method: 'POST',
			body: JSON.stringify(body),
			timeoutMs: 5 * 60 * 1000,
		})

		let data: any
		try {
			data = await doRequest()
		} catch (e: any) {
			if (e?.status === 409 && (
				String(e?.message || '').includes('outputs_exist') ||
				String(e?.message || '').includes('hls_exists') ||
				String(e?.message || '').includes('watermark_exists')
			)) {
				const action = await showOutputsExistPrompt()
				if (action === 'overwrite') {
					body.overwrite = true
					data = await doRequest()
				} else if (action === 'keep') {
					body.keepExistingOutputs = true
					body.overwrite = false
					data = await doRequest()
					pushNotification(new Notification('Existing Outputs Kept', 'Link created using existing transcode outputs.', 'info', 6000))
				} else {
					loading.value = false
					return
				}
			} else {
				throw e
			}
		}

		resultUrl.value = data.viewUrl || data.url || ''
		createdLinkId.value = Number.isFinite(Number(data?.linkId)) && Number(data?.linkId) > 0 ? Number(data.linkId) : null
		createdLinkEmails.value = [...emailRecipients.value]
		draftLinkToken = extractLinkToken(data)
		await saveUploadSpec(createdLinkId.value)

		// ── Start transcode tracking in TransferDock ──
		if (hasMediaSelected.value) {
			const token = extractLinkToken(data)
			const fileRecords: any[] = Array.isArray(data?.files) ? data.files : []
			const transcodeRecords: any[] = Array.isArray(data?.transcodes) ? data.transcodes : []
			const groupId = crypto.randomUUID?.() || Math.random().toString(36).slice(2)

			const jobInfo: Record<number, { queuedKinds: string[]; activeKinds: string[] }> = {}
			for (const rec of transcodeRecords) {
				const vId = Number(rec?.assetVersionId)
				if (!Number.isFinite(vId) || vId <= 0) continue
				jobInfo[vId] = {
					queuedKinds: Array.isArray(rec?.jobs?.queuedKinds) ? rec.jobs.queuedKinds : [],
					activeKinds: Array.isArray(rec?.jobs?.activeKinds) ? rec.jobs.activeKinds : [],
				}
			}

			// ── Remote client-side transcoding ──────────────────────────────
			// When client-side transcoding is enabled, claim queued video transcode
			// jobs and run them using local hardware via streaming source input.
			// The client's FFmpeg reads the source file over HTTP (Range requests),
			// transcodes locally using GPU/CPU, then uploads outputs back.
			const useRemoteClientTranscode = clientTranscodeEnabled.value && hasVideoSelected.value
			const remoteTranscodePromises: Promise<any>[] = []
			if (useRemoteClientTranscode) {
				// Download watermark once (shared across all files)
				let localWatermarkPath: string | null = null
				const wmRelPath = body.watermarkFile ? String(body.watermarkFile) : ''
				if (wmRelPath && watermarkEnabled.value) {
					try {
						localWatermarkPath = await window.electron.downloadWatermark({
							apiBase: meta.value.apiBase || '',
							token: meta.value.token || '',
							relPath: wmRelPath,
						})
					} catch (e: any) {
						console.warn('[create-link] watermark download for remote transcode failed:', e?.message)
					}
				}

				for (const rec of fileRecords) {
					const assetVersionId = Number(rec?.assetVersionId ?? 0)
					if (!Number.isFinite(assetVersionId) || assetVersionId <= 0) continue

					const info = jobInfo[assetVersionId]
					const hlsQueued = info?.queuedKinds?.includes('hls') || info?.activeKinds?.includes('hls')
					const proxyQueued = info?.queuedKinds?.includes('proxy_mp4') || info?.activeKinds?.includes('proxy_mp4')
					const isVideo = !!(rec?.mime || '').startsWith('video/')

					if (isVideo && (hlsQueued || proxyQueued)) {
						const displayName = rec?.name || rec?.path || 'File'
						const filePath = rec?.path || rec?.name || 'File'
						const remoteContext = {
							source: 'link' as const,
							groupId,
							file: filePath,
							linkUrl: resultUrl.value,
							linkTitle: opts.linkTitle.value || undefined,
						}

						// Fire-and-forget: remote transcode runs in background, progress
						// tracked via dock polling tasks created inside runRemoteTranscode
						const transcodeP = runRemoteTranscode({
							assetVersionId,
							filename: displayName,
							proxyQualities: proxyQualities.value.slice(),
							generateHls: hlsQueued,
							watermarkPath: localWatermarkPath,
							watermarkSettings: isPremiumActive.value ? JSON.parse(JSON.stringify(watermarkSettings.value)) : undefined,
							watermarkText: body.watermarkText || null,
							watermarkLinkTitle: opts.linkTitle.value || '',
							skipWatermarkCleanup: true, // cleanup after all files done
							apiBase: meta.value.apiBase || '',
							apiToken: meta.value.token || '',
							apiFetch,
							context: remoteContext,
						}).then(result => {
							if (result.ok) {
								console.log(`[create-link] remote client transcode done: ${displayName}`)
							} else if (!result.cancelled) {
								console.warn(`[create-link] remote client transcode failed: ${displayName}`, result.error)
								pushNotification(new Notification(
									'Transcode Failed',
									`${displayName}: ${result.error || 'Unknown client transcode error'}.`,
									'warning', 8000
								))
							}
						}).catch(() => {})
						remoteTranscodePromises.push(transcodeP)

						// Mark these kinds as handled so we don't also create server polling tasks
						if (info) {
							info.queuedKinds = info.queuedKinds.filter(k => k !== 'hls' && k !== 'proxy_mp4')
							info.activeKinds = info.activeKinds.filter(k => k !== 'hls' && k !== 'proxy_mp4')
						}
					}
				}

				// Cleanup watermark temp after ALL remote transcodes finish (not a blind timer)
				if (localWatermarkPath && remoteTranscodePromises.length) {
					Promise.allSettled(remoteTranscodePromises).then(() => {
						window.electron.cleanupWatermarkTemp(localWatermarkPath!).catch(() => {})
					})
				} else if (localWatermarkPath) {
					window.electron.cleanupWatermarkTemp(localWatermarkPath).catch(() => {})
				}
			}

			// ── Server-side transcode tracking (for non-client-transcoded files) ──
			for (const rec of fileRecords) {
				const fileId = Number(rec?.id ?? rec?.fileId ?? rec?.file_id)
				const assetVersionId = Number(rec?.assetVersionId ?? 0)
				if (!Number.isFinite(assetVersionId) || assetVersionId <= 0) continue

				const info = jobInfo[assetVersionId]
				const hlsActive = info?.activeKinds?.includes('hls') || info?.queuedKinds?.includes('hls')
				const proxyActive = info?.activeKinds?.includes('proxy_mp4') || info?.queuedKinds?.includes('proxy_mp4')
				const canUsePlayback = !!token && Number.isFinite(fileId) && fileId > 0
				const playbackPath = canUsePlayback
					? `/api/token/${encodeURIComponent(token)}/files/${encodeURIComponent(String(fileId))}/playback/${encodeURIComponent(String(assetVersionId))}?prefer=auto&audit=0`
					: ''
				const filePath = rec?.path || rec?.name || 'File'
				const displayName = rec?.name || rec?.path || 'File'
				const context = {
					source: 'link' as const,
					groupId,
					file: filePath,
					linkUrl: resultUrl.value,
					linkTitle: opts.linkTitle.value || undefined
				}

				if (hlsActive && canUsePlayback && !transfer.hasActiveTranscode({ assetVersionIds: [assetVersionId], file: filePath, jobKind: 'hls' })) {
					transfer.startPlaybackTranscodeTask({
						title: `Transcoding: ${displayName}`,
						detail: 'HLS stream',
						intervalMs: 1500,
						jobKind: 'hls',
						context,
						assetVersionId,
						fetchSnapshot: async () => {
							const payload = await apiFetch(playbackPath, { suppressAuthRedirect: true })
							const j = payload?.transcodes?.hls || payload?.transcodes?.HLS || null
							return {
								status: j?.status ?? payload?.hlsStatus ?? payload?.status,
								progress: j?.progress ?? payload?.hlsProgress ?? 0,
								etaSeconds: j?.eta_seconds ?? null,
								speedX: j?.speed_x ?? null,
							}
						}
					})
				}

				if (proxyActive && canUsePlayback && !transfer.hasActiveTranscode({ assetVersionIds: [assetVersionId], file: filePath, jobKind: 'proxy_mp4' })) {
					transfer.startPlaybackTranscodeTask({
						title: `Transcoding: ${displayName}`,
						detail: 'Proxy file',
						intervalMs: 1500,
						jobKind: 'proxy_mp4',
						context,
						assetVersionId,
						fetchSnapshot: async () => {
							const payload = await apiFetch(playbackPath, { suppressAuthRedirect: true })
							const j = payload?.transcodes?.proxy_mp4 || payload?.transcodes?.proxy || null
							return {
								status: j?.status ?? payload?.proxyStatus ?? payload?.status,
								progress: j?.progress ?? payload?.proxyProgress ?? 0,
								etaSeconds: j?.eta_seconds ?? null,
								speedX: j?.speed_x ?? null,
								qualityOrder: j?.quality_order ?? j?.qualityOrder,
								activeQuality: j?.active_quality ?? j?.activeQuality,
								perQualityProgress: j?.per_quality_progress ?? j?.perQualityProgress,
							}
						}
					})
				}

				// Track watermark_image jobs for image files
				const wmImgActive = info?.activeKinds?.includes('watermark_image') || info?.queuedKinds?.includes('watermark_image')
				if (wmImgActive && canUsePlayback && !transfer.hasActiveTranscode({ assetVersionIds: [assetVersionId], file: filePath, jobKind: 'watermark_image' })) {
					transfer.startPlaybackTranscodeTask({
						title: `Watermarking: ${displayName}`,
						detail: 'Image watermark',
						intervalMs: 1500,
						jobKind: 'watermark_image',
						context,
						assetVersionId,
						fetchSnapshot: async () => {
							const payload = await apiFetch(playbackPath, { suppressAuthRedirect: true })
							const j = payload?.transcodes?.watermark_image || null
							return {
								status: j?.status ?? 'queued',
								progress: j?.progress ?? 0,
								etaSeconds: j?.eta_seconds ?? null,
								speedX: null,
							}
						}
					})
				}
			}
		}

		signalLinkCreated()
		pushNotification(new Notification('Link Created', 'Your link has been generated successfully.', 'success', 6000))
	} catch (e: any) {
		const notReadyMsg = describeExternalLinkCreateError(e)
		error.value = notReadyMsg || e?.message || 'Failed to generate link'
		pushNotification(new Notification(notReadyMsg ? 'External Address Not Ready' : 'Link Generation Failed', error.value!, 'error', 8000))
	} finally {
		loading.value = false
	}
}

async function copyResult() {
	if (!resultUrl.value) return
	let url = resultUrl.value
	if (opts.usePublicBase.value) {
		const { ready, reason, base } = await checkExternalAddressReady()
		if (!ready) {
			pushNotification(new Notification('External Address Not Ready', describeExternalAddressNotReady(reason), 'error', 8000))
			return
		}
		// Freshen against the CURRENT server-authoritative public address —
		// resultUrl was set once right after creation and can be stale if the
		// configured hostname changed while this result panel stayed open.
		url = resolveCopyUrl(url, base)
	}
	await writeClipboard(url)
	pushNotification(new Notification('Copied!', 'Link copied to clipboard.', 'success', 4000))
}

function extractLinkToken(data: any): string {
	const direct = String(data?.token || '').trim()
	if (direct) return direct
	const u = String(data?.viewUrl || '').trim()
	if (!u) return ''
	const parts = u.split('/').filter(Boolean)
	return parts[parts.length - 1] || ''
}

function openResult() {
	if (resultUrl.value) window.open(resultUrl.value, '_blank')
}

function resetAll() {
	opts.resetOptions()
	emailComposer.value?.reset()
	createdLinkEmails.value = []
	opts.uploadEnabled.value = false
	showUploadBrowser.value = false
	uploadDest.value = ''
	uploadProjectBase.value = ''
	autoShareUploads.value = false
	autoWatermarkUploads.value = false
	uploadSpecRules.value = null
	limitsDraft.value = uploadLimitsDraft()
	speeds.value = bandwidthDraft()
	uploadSpecInvalid.value = false
	shareFiles.value = []
	watermarkEnabled.value = false
	seedMediaDefaults()
	resultUrl.value = ''
	createdLinkId.value = null
	error.value = null
	// Stay in the current project; reset only the link options.
	onProjectChange()
}

function goBack() {
	to('dashboard')
}

// ── Guided Tour ──
const createLinkTourSteps = computed<TourStep[]>(() => [
	{
		title: 'Review, Upload, or Both',
		target: '[data-tour="create-link-capabilities"]',
		message: 'Use one link to share files for review, collect client uploads, or both. Switch projects in the top right if needed.',
	},
	{
		title: 'Files to Share',
		target: '[data-tour="create-link-share-files"]',
		message: 'Select files for your client to review or download. Check a folder to include its contents, or leave this empty for an upload-only link.',
	},
	{
		title: 'Client Uploads',
		target: '[data-tour="create-link-upload-dest"]',
		message: 'To receive files, turn on “Let client upload to” and choose a server folder. 45Flow creates the folder if it doesn’t exist yet.',
	},
	{
		title: 'Expiry, Network & Access',
		target: '[data-tour="create-link-options"]',
		message: 'Set when the link expires, whether it works on your local network or the internet, and who can open it. For invite-only links, add clients or teams before generating.',
	},
	...(opts.shareEnabled.value && hasMediaSelected.value ? [{
		title: 'Media & Watermark Options',
		target: '[data-tour="create-link-media-options"]',
		message: isPremiumActive.value
			? 'Configure downloadable proxy qualities and customize image, text, or per-recipient watermarks for your selected media.'
			: 'Configure downloadable proxy qualities and enable a watermark for your selected media.',
	}] : []),
	...(opts.uploadEnabled.value && isPremiumActive.value ? [{
		title: 'Upload File Requirements',
		target: '[data-tour="create-link-upload-spec"]',
		message: 'Optionally enforce allowed file formats, sizes, or media specs on incoming client uploads.',
	}] : []),
	...(!egress.isOff('smtp') ? [{
		title: 'Email the Link',
		target: '[data-tour="link-email-composer"]',
		message: 'Add email recipients here to send the link straight from 45Flow once it’s created, or leave it off to share the link yourself.',
	}] : []),
	{
		title: 'Generate Your Link',
		target: '[data-tour="create-link-generate-btn"]',
		message: !egress.isOff('smtp')
			? 'Generate the link when ready. Copy it to share yourself, or send it directly if you added email recipients above.'
			: 'Generate the link when ready, then copy it to share with your client.',
		placement: 'top',
	},
])
useContextTour('create-link', 'createLinkTourDone', () => !initializing.value, () => createLinkTourSteps.value, { waitForModals: true })

onMounted(async () => {
	try {
		// Fetch settings first so configuredRoot is set before watermark dir resolution
		await Promise.all([
			apiFetch('/api/settings').then(s => {
				if (s?.projectRoot) configuredRoot.value = String(s.projectRoot).trim()
				mediaDefaults = s || {}
				seedMediaDefaults()
			}).catch(() => {}),
			opts.loadLinkDefaults(),
			fetchProjects(),
		])
		// Client uploads are opt-in on this screen; selecting files alone makes a review link.
		opts.uploadEnabled.value = false
		await loadExistingWatermarks()
		// Auto-select project from query param (passed from Dashboard)
		const qProjectId = Number(route.query.projectId)
		if (qProjectId && projects.value.some(p => p.id === qProjectId)) {
			selectedProjectId.value = qProjectId
			onProjectChange()
		} else if (globalActiveProject.value && projects.value.some(p => p.id === globalActiveProject.value!.id)) {
			// Auto-select from global active project
			selectedProjectId.value = globalActiveProject.value.id
			onProjectChange()
		}
	} finally {
		initializing.value = false
	}

})
</script>
