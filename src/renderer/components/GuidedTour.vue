<template>
  <teleport to="body">
    <!-- Overlay + spotlight: only visible once positioned -->
    <div v-if="active && positioned" data-flow-overlay data-flow-tour class="fixed inset-0 z-tour pointer-events-none">
      <!-- Dark overlay with cutout — blocks accidental clicks behind the tour while passing scroll through -->
      <svg class="absolute inset-0 w-full h-full pointer-events-auto tour-overlay"
        @wheel.prevent="onOverlayWheel">
        <defs>
          <mask :id="maskId">
            <rect width="100%" height="100%" fill="white" />
            <rect
              :x="spotlightRect.x - spotlightPadding"
              :y="spotlightRect.y - spotlightPadding"
              :width="spotlightRect.width + spotlightPadding * 2"
              :height="spotlightRect.height + spotlightPadding * 2"
              :rx="spotlightRadius"
              fill="black"
            />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(0,0,0,0.62)" :mask="`url(#${maskId})`" />
      </svg>

      <!-- Spotlight border ring -->
      <div class="absolute pointer-events-none rounded-lg ring-2 ring-primary/90 shadow-lg transition-all duration-300"
        :style="{
          top: `${spotlightRect.y - spotlightPadding}px`,
          left: `${spotlightRect.x - spotlightPadding}px`,
          width: `${spotlightRect.width + spotlightPadding * 2}px`,
          height: `${spotlightRect.height + spotlightPadding * 2}px`,
        }"
      />
    </div>

    <!-- Popup: always in DOM when active (needed for popupRef), but invisible until positioned -->
    <div v-if="active" ref="popupRef" data-flow-tour
      role="dialog" aria-modal="true"
      :aria-label="currentStep?.title ? `Guided tour: ${currentStep.title}` : 'Guided tour'"
      tabindex="-1"
      class="fixed pointer-events-auto z-tour w-max max-w-[calc(100vw-24px)] outline-none"
      :style="{ top: popupPos.top, left: popupPos.left, visibility: positioned ? 'visible' : 'hidden' }"
      @keydown.tab="trapTab">
      <div class="relative flex items-start text-left bg-slate-900/95 text-slate-100 border border-white/15 p-5 min-h-[80px] rounded-xl shadow-2xl max-w-[460px]"
        @click.stop>
        <!-- Directional arrow -->
        <div v-if="popupPlacement === 'bottom' || popupPlacement === 'top'"
          aria-hidden="true"
          class="absolute w-0 h-0 border-l-[9px] border-r-[9px] border-transparent"
          :class="{
            'border-b-[9px] border-b-slate-900/95 -top-[9px]': popupPlacement === 'bottom',
            'border-t-[9px] border-t-slate-900/95 -bottom-[9px]': popupPlacement === 'top',
          }"
          :style="{ left: `${arrowOffset}px`, transform: 'translateX(-50%)' }"
        />
        <div v-else
          aria-hidden="true"
          class="absolute w-0 h-0 border-t-[9px] border-b-[9px] border-transparent"
          :class="{
            'border-r-[9px] border-r-slate-900/95 -left-[9px]': popupPlacement === 'right',
            'border-l-[9px] border-l-slate-900/95 -right-[9px]': popupPlacement === 'left',
          }"
          :style="{ top: `${arrowOffset}px`, transform: 'translateY(-50%)' }"
        />

        <img :src="houstonImg" alt="" aria-hidden="true"
          class="w-12 h-12 mr-3.5 rounded-lg object-cover flex-shrink-0 ring-1 ring-white/15" />
        <div class="flex flex-col flex-1 min-w-0">
          <div class="flex items-center justify-between gap-2 mb-1">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Houston Guide</span>
            <span class="text-xs text-slate-300 tabular-nums" aria-label="Tour progress">
              {{ displayStepNumber }} / {{ totalSteps }}
            </span>
          </div>
          <h3 v-if="currentStep?.title" class="text-sm font-semibold text-white mb-1 leading-snug">
            {{ currentStep.title }}
          </h3>
          <p aria-live="polite" class="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
            {{ currentStep?.message }}
          </p>

          <!-- Navigation -->
          <div class="flex flex-wrap items-center justify-between gap-2 mt-4 pt-3 border-t border-white/15">
            <div class="flex items-center gap-3">
              <button type="button"
                class="text-xs text-slate-300 hover:text-white underline underline-offset-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-white rounded"
                @click="skip">Skip tour</button>
              <button type="button"
                class="text-xs text-slate-300 hover:text-white underline underline-offset-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-white rounded"
                @click="disableTours">Don't show tours</button>
            </div>
            <div class="flex items-center gap-2">
              <button v-if="hasPrevious" type="button"
                class="px-3 py-1.5 text-xs font-medium rounded-md bg-white/10 text-white hover:bg-white/20 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                @click="prev">Back</button>
              <button ref="nextButton" type="button"
                class="px-3.5 py-1.5 text-xs font-medium rounded-md bg-primary text-white hover:opacity-90 transition-opacity focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                @click="next">
                {{ currentIndex === steps.length - 1 ? 'Finish' : 'Next' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </teleport>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount, useId } from 'vue'
import { autoUpdate, computePosition, offset, flip, shift } from '@floating-ui/dom'
import type { TourPlacement, TourStep } from '../composables/useTourManager'
import houstonImg from '../assets/houston.png'

const props = defineProps<{
  steps: TourStep[]
  active: boolean
}>()

const emit = defineEmits<{
  done: []
  skip: []
  disable: []
  unavailable: []
}>()

const maskId = `tour-mask-${useId()}`
const currentIndex = ref(0)
const popupRef = ref<HTMLElement | null>(null)
const nextButton = ref<HTMLButtonElement | null>(null)
const positioned = ref(false)
const spotlightPadding = 8
const spotlightRadius = 8

const currentStep = computed(() => props.steps[currentIndex.value])
const visited = new Set<number>()
const skippedCount = ref(0)
const skippedIndices = new Set<number>()
const hasPrevious = ref(false)

const totalSteps = computed(() => Math.max(1, props.steps.length - skippedCount.value))
const displayStepNumber = computed(() => {
  let priorSkipped = 0
  for (const idx of skippedIndices) {
    if (idx < currentIndex.value) priorSkipped++
  }
  return Math.min(totalSteps.value, Math.max(1, currentIndex.value - priorSkipped + 1))
})

const spotlightRect = ref({ x: 0, y: 0, width: 0, height: 0 })
const popupPos = ref({ top: '0px', left: '0px' })
const popupPlacement = ref<TourPlacement>('bottom')
const arrowOffset = ref(0)

let frame = 0
let generation = 0
let enteredStep: TourStep | undefined
let stopPositioning: (() => void) | undefined
let previousFocus: HTMLElement | null = null
let running = false

function getTargetEl(step = currentStep.value): HTMLElement | undefined {
  if (!step) return
  return Array.from(document.querySelectorAll<HTMLElement>(step.target)).find(el => {
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility === 'visible'
  })
}

function leaveStep() {
  generation++
  cancelAnimationFrame(frame)
  stopPositioning?.()
  stopPositioning = undefined
  positioned.value = false
  const step = enteredStep
  enteredStep = undefined
  step?.cleanup?.()
}

function endTour(result?: 'done' | 'skip' | 'disable' | 'unavailable') {
  running = false
  leaveStep()
  if (previousFocus?.isConnected && popupRef.value?.contains(document.activeElement)) {
    previousFocus.focus({ preventScroll: true })
  }
  previousFocus = null
  if (result === 'done') emit('done')
  if (result === 'skip') emit('skip')
  if (result === 'disable') emit('disable')
  if (result === 'unavailable') emit('unavailable')
}

function markSkipped(index: number) {
  if (!skippedIndices.has(index)) {
    skippedIndices.add(index)
    skippedCount.value = skippedIndices.size
  }
}

function fallbackPlacementsFor(preferred: TourPlacement): TourPlacement[] {
  const order: Record<TourPlacement, TourPlacement[]> = {
    bottom: ['top', 'right', 'left'],
    top: ['bottom', 'right', 'left'],
    left: ['right', 'bottom', 'top'],
    right: ['left', 'bottom', 'top'],
  }
  return order[preferred]
}

function showStep(index: number, direction: 1 | -1 = 1, backFrom?: number) {
  leaveStep()
  if (direction === -1) {
    while (index >= 0 && !visited.has(index)) index--
    if (index < 0 && backFrom !== undefined) return showStep(backFrom)
  }
  const step = props.steps[index]
  if (!step) return endTour(visited.size ? 'done' : 'unavailable')

  currentIndex.value = index
  enteredStep = step
  const run = generation
  const preferred: TourPlacement = step.placement ?? 'bottom'

  const startPolling = () => {
    if (run !== generation) return
    const deadline = performance.now() + 2000
    const tryTarget = () => {
      if (run !== generation) return
      const el = getTargetEl(step)
      const popup = popupRef.value
      if (!el || !popup) {
        if (performance.now() >= deadline) {
          markSkipped(index)
          showStep(index + direction, direction, backFrom)
        } else {
          frame = requestAnimationFrame(tryTarget)
        }
        return
      }

      el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' })
      stopPositioning = autoUpdate(el, popup, async () => {
        const { x, y, placement } = await computePosition(el, popup, {
          strategy: 'fixed',
          placement: preferred,
          middleware: [
            offset(16),
            flip({ fallbackPlacements: fallbackPlacementsFor(preferred) }),
            shift({ padding: 12, crossAxis: true }),
          ],
        })
        if (run !== generation) return
        const { x: left, y: top, width, height } = el.getBoundingClientRect()
        spotlightRect.value = { x: left, y: top, width, height }
        const side = (placement.split('-')[0] as TourPlacement) || 'bottom'
        popupPlacement.value = side
        popupPos.value = { top: `${y}px`, left: `${x}px` }
        if (side === 'top' || side === 'bottom') {
          arrowOffset.value = Math.max(20, Math.min(left + width / 2 - x, popup.offsetWidth - 20))
        } else {
          arrowOffset.value = Math.max(20, Math.min(top + height / 2 - y, popup.offsetHeight - 20))
        }
        if (!positioned.value) {
          visited.add(index)
          hasPrevious.value = [...visited].some(i => i < index)
          positioned.value = true
          await nextTick()
          if (run === generation) nextButton.value?.focus({ preventScroll: true })
        }
      })
    }
    void nextTick(tryTarget)
  }

  try {
    const prep = step.beforeShow?.()
    if (prep && typeof (prep as Promise<void>).then === 'function') {
      void (prep as Promise<void>).then(startPolling, (error) => {
        if (run !== generation) return
        console.warn('Could not prepare guided tour step:', step.target, error)
        markSkipped(index)
        showStep(index + direction, direction, backFrom)
      })
      return
    }
  } catch (error) {
    console.warn('Could not prepare guided tour step:', step.target, error)
    markSkipped(index)
    showStep(index + direction, direction, backFrom)
    return
  }
  startPolling()
}

function next() {
  if (positioned.value) showStep(currentIndex.value + 1)
}

function prev() {
  if (positioned.value && hasPrevious.value) showStep(currentIndex.value - 1, -1, currentIndex.value)
}

function skip() {
  if (running) endTour('skip')
}

function disableTours() {
  if (running) endTour('disable')
}

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'

function trapTab(event: KeyboardEvent) {
  if (!popupRef.value) return
  const items = Array.from(popupRef.value.querySelectorAll<HTMLElement>(FOCUSABLE))
  if (!items.length) {
    event.preventDefault()
    popupRef.value.focus()
    return
  }
  const first = items[0]!
  const last = items[items.length - 1]!
  const activeEl = document.activeElement
  if (event.shiftKey && (activeEl === first || activeEl === popupRef.value)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && activeEl === last) {
    event.preventDefault()
    first.focus()
  }
}

function onKeydown(event: KeyboardEvent) {
  if (!running) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopImmediatePropagation()
    skip()
    return
  }
  if (!positioned.value) return
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    event.stopImmediatePropagation()
    next()
  } else if (event.key === 'ArrowLeft' && hasPrevious.value) {
    event.preventDefault()
    event.stopImmediatePropagation()
    prev()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown, true)
  watch([() => props.active, () => props.steps], ([active]) => {
    endTour()
    visited.clear()
    skippedIndices.clear()
    skippedCount.value = 0
    hasPrevious.value = false
    if (!active) return
    running = true
    previousFocus = document.activeElement as HTMLElement | null
    showStep(0)
  }, { immediate: true, flush: 'post' })
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true)
  endTour()
})

/** Forward wheel events from the overlay to the scrollable element beneath it */
function onOverlayWheel(e: WheelEvent) {
  const el = getTargetEl()
  const scrollable = el ? findScrollParent(el) : document.documentElement
  scrollable?.scrollBy({ top: e.deltaY, left: e.deltaX })
}

function findScrollParent(el: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = el
  while (node) {
    const style = getComputedStyle(node)
    if (/(auto|scroll)/.test(style.overflow + style.overflowY) && node.scrollHeight > node.clientHeight) {
      return node
    }
    node = node.parentElement
  }
  return document.documentElement
}
</script>
