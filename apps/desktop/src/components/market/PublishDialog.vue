<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  Box,
  Check,
  CodeXml,
  LayoutDashboard,
  Spline,
  Sun,
  TriangleAlert,
  type LucideIcon,
} from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { PieceChoice } from '@/services/market/pieces'
import { useMarketStore } from '@/stores/market'
import { useProjectStore } from '@/stores/project'

/** "Publish to marketplace" (Marketplace v1, section B). The listing is finished on the website. */
const platform = usePlatform()
const market = useMarketStore()
const project = useProjectStore()

const KIND_TEXT = {
  setup: 'a whole setup',
  circuit: 'a circuit',
  code: 'code',
  world: 'a world',
  part: 'a part',
}
const rows = computed<
  { id: keyof PieceChoice; label: string; icon: LucideIcon; text: string; can: boolean }[]
>(() => {
  const p = market.pieces
  if (!p) return []
  const { can, text } = p
  return [
    { id: 'circuit', label: 'Circuit', icon: Spline, text: text.circuit, can: can.circuit },
    { id: 'code', label: 'Code', icon: CodeXml, text: text.code, can: can.code },
    { id: 'world', label: 'World', icon: Sun, text: text.world || 'Empty room', can: can.world },
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      text: can.dashboard ? 'Your widgets' : 'Empty',
      can: can.dashboard,
    },
  ]
})

const shownLine = ref<string | null>(null)
const picked = ref<string | null>(null)
watch(
  () => market.publishOpen,
  () => {
    shownLine.value = null
    picked.value = null
  },
)
const needsName = computed(() => market.me !== null && !market.me.hasProfile)
const ready = computed(
  () =>
    market.me !== null &&
    market.publishKind !== null &&
    market.toFix === 0 &&
    !market.publishing &&
    (!needsName.value || market.name.trim().length >= 2),
)
const title = computed(() =>
  market.publishPart ? market.partName(market.publishPart) : project.project.name,
)
const people = (n: number) => (n === 1 ? '1 person got it' : `${n} people got it`)
</script>

<template>
  <Dialog :open="market.publishOpen" @update:open="(open: boolean) => (market.publishOpen = open)">
    <!-- 5 of 5 used: take one down first -->
    <DialogContent
      v-if="market.limitReached && market.me"
      class="border-cirku-border bg-cirku-panel sm:max-w-lg"
      data-testid="market-limit"
    >
      <DialogHeader>
        <DialogTitle class="text-[15px] font-semibold text-cirku-text">
          You have {{ market.me.placesUsed }} of {{ market.me.limit }} free listings
        </DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">
          To publish {{ title }}, take one down first.
        </DialogDescription>
      </DialogHeader>
      <div
        v-if="market.live.length"
        class="max-h-72 overflow-y-auto rounded-lg border border-cirku-border"
      >
        <label
          v-for="item in market.live"
          :key="item.id"
          class="flex cursor-pointer items-center gap-3 border-t border-cirku-border px-3 py-2 first:border-t-0"
        >
          <input v-model="picked" type="radio" :value="item.id" class="accent-brand" />
          <img
            v-if="market.pictureUrl(item.pictures[0])"
            :src="market.pictureUrl(item.pictures[0])!"
            alt=""
            crossorigin="anonymous"
            class="h-9 w-12 rounded bg-cirku-subtle object-cover"
          />
          <span class="min-w-0 text-[13px] text-cirku-text">
            <span class="block truncate font-medium">{{ item.title }}</span>
            <span class="block text-xs text-cirku-muted">{{ people(item.gotCount) }}</span>
          </span>
        </label>
      </div>
      <p class="text-xs text-cirku-muted">
        <template v-if="market.live.length">
          People who already got it keep their copy. You can put it back later.
        </template>
        <template v-else>
          Your listings are in review. Cancel one on the website to free its place.
        </template>
      </p>
      <p v-if="market.updatable.length" class="text-xs text-cirku-muted">
        Or
        <button
          type="button"
          class="font-semibold text-brand hover:underline"
          @click="
            market.updateOf =
              (market.updatable.find((i) => i.status === 'live') ?? null)?.id ?? null
          "
        >
          update a live listing
        </button>
        instead, which needs no free place.
      </p>
      <p v-if="market.publishError" class="text-xs text-status-error" role="alert">
        {{ market.publishError }}
      </p>
      <div class="flex justify-end gap-2 border-t border-cirku-border pt-4">
        <Button variant="outline" @click="market.publishOpen = false">Cancel</Button>
        <Button
          :disabled="!picked || market.publishing"
          @click="picked && market.takeDownListing(platform, picked)"
        >
          Take down and continue
        </Button>
      </div>
    </DialogContent>

    <DialogContent
      v-else
      class="max-h-[90vh] overflow-y-auto border-cirku-border bg-cirku-panel sm:max-w-xl"
      data-testid="market-publish"
    >
      <DialogHeader>
        <DialogTitle class="text-[15px] font-semibold text-cirku-text">
          Publish to marketplace
        </DialogTitle>
        <DialogDescription class="truncate text-xs text-cirku-muted">{{ title }}</DialogDescription>
      </DialogHeader>

      <fieldset v-if="!market.publishPart" class="min-w-0">
        <legend class="mb-2 text-[13px] font-semibold text-cirku-text">
          What do you want to share?
        </legend>
        <div class="rounded-lg border border-cirku-border">
          <label
            v-for="row in rows"
            :key="row.id"
            :class="[
              'flex items-center gap-3 border-t border-cirku-border px-3 py-2 text-[13px] first:border-t-0',
              row.can ? 'cursor-pointer text-cirku-text' : 'text-cirku-muted',
            ]"
          >
            <input
              v-model="market.choice[row.id]"
              type="checkbox"
              class="size-4 accent-brand"
              :disabled="!row.can"
              :aria-label="row.label"
            />
            <component :is="row.icon" class="size-4 shrink-0 text-cirku-muted" aria-hidden="true" />
            <span class="w-24 shrink-0 font-semibold">{{ row.label }}</span>
            <span class="min-w-0 text-cirku-muted">{{ row.text }}</span>
          </label>
          <div
            v-if="market.customPartNames.length"
            class="flex items-center gap-3 border-t border-cirku-border px-3 py-2 text-[13px]"
          >
            <Check class="size-4 shrink-0 text-brand" aria-hidden="true" />
            <Box class="size-4 shrink-0 text-cirku-muted" aria-hidden="true" />
            <span class="w-24 shrink-0 font-semibold text-cirku-text">Custom parts</span>
            <span class="min-w-0 break-words text-cirku-muted">
              {{ market.customPartNames.join(', ') }}. They come along so it works.
            </span>
          </div>
        </div>
        <p class="mt-2 text-[13px] text-cirku-text">
          <template v-if="market.publishKind">
            This is published as
            <strong class="font-semibold text-brand">{{ KIND_TEXT[market.publishKind] }}</strong>.
          </template>
          <template v-else>Choose a circuit, code or a world.</template>
        </p>
      </fieldset>

      <section class="flex min-w-0 flex-col gap-2.5">
        <h3 class="text-[13px] font-semibold text-cirku-text">Checks</h3>
        <div
          v-if="market.isTemplate"
          class="flex gap-2.5 rounded-lg border border-status-warn/50 bg-status-warn/10 p-3 text-[13px] text-cirku-text"
        >
          <TriangleAlert class="mt-0.5 size-4 shrink-0 text-status-warn" aria-hidden="true" />
          <span>
            <strong class="font-semibold">This is still the starter template</strong>
            <span class="block text-cirku-muted">
              Everyone has "{{ market.template }}" already. Make it your own first.
            </span>
          </span>
        </div>
        <div
          v-for="s in market.secrets"
          :key="`${s.where}${s.value}`"
          class="rounded-lg border border-status-warn/50 bg-status-warn/10 p-3 text-[13px] text-cirku-text"
        >
          <div class="flex flex-wrap items-center gap-2.5">
            <TriangleAlert class="size-4 shrink-0 text-status-warn" aria-hidden="true" />
            <span class="min-w-0 flex-1 basis-52">
              <strong class="font-semibold">
                {{ s.wifi ? 'A Wi-Fi password' : 'A password or key' }} is in
                {{ s.line ? 'the code' : 'a part' }}
              </strong>
              <span class="block break-words text-cirku-muted">
                {{ s.where }}. Everyone who gets this would see it.
              </span>
            </span>
            <Button
              v-if="s.line"
              size="sm"
              variant="outline"
              @click="shownLine = shownLine === s.where ? null : s.where"
            >
              {{ shownLine === s.where ? 'Hide line' : 'Show line' }}
            </Button>
            <Button size="sm" @click="market.blanked = [...market.blanked, s.value]">
              Blank it out
            </Button>
          </div>
          <pre
            v-if="s.line && shownLine === s.where"
            class="mt-2 overflow-x-auto rounded bg-cirku-panel px-2 py-1.5 font-mono text-xs"
            >{{ s.line }}</pre>
        </div>
        <p v-if="market.blanked.length" class="flex items-start gap-2 text-[13px] text-cirku-text">
          <Check class="mt-0.5 size-4 shrink-0 text-status-run" aria-hidden="true" />
          Blanked out in the shared copy. Your own project keeps it.
        </p>
        <div
          v-for="d in market.toDeclare"
          :key="market.declareKey(d)"
          class="flex flex-wrap items-center gap-3 rounded-lg border border-cirku-border p-3 text-[13px]"
        >
          <span class="min-w-0 flex-1 basis-56 text-cirku-text">
            <strong class="font-semibold break-words">
              Who made the {{ d.type === 'model' ? '3D model' : 'part' }} "{{ d.name }}"?
            </strong>
            <span class="block text-xs text-cirku-muted">
              You can only share work that is yours or that its maker lets you share.
            </span>
          </span>
          <select
            v-model="market.origins[market.declareKey(d)]"
            :aria-label="`Who made ${d.name}`"
            class="h-8 rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text"
          >
            <option :value="undefined" disabled>Choose…</option>
            <option value="own">I made it</option>
            <option value="allowed">Someone else, and I may share it</option>
          </select>
        </div>
        <p v-if="!market.publishPart" class="flex items-center gap-2 text-[13px] text-cirku-text">
          <Check class="size-4 shrink-0 text-status-run" aria-hidden="true" />
          Real network settings are left out
        </p>
      </section>

      <label
        v-if="market.updatable.length"
        class="flex flex-wrap items-center gap-3 text-[13px] font-semibold text-cirku-text"
      >
        Publish as
        <select
          v-model="market.updateOf"
          class="h-8 min-w-0 flex-1 rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs font-normal"
        >
          <option :value="null">A new listing</option>
          <option v-for="i in market.updatable" :key="i.id" :value="i.id">
            An update of {{ i.title || 'an unnamed draft' }}
          </option>
        </select>
      </label>
      <label v-if="needsName" class="flex flex-col gap-1 text-[13px] font-semibold text-cirku-text">
        The name people will see
        <input
          v-model="market.name"
          maxlength="60"
          class="h-8 rounded-md border border-cirku-border bg-cirku-panel px-2.5 text-[13px] font-normal outline-none focus:border-brand"
        />
      </label>

      <p v-if="market.publishError" class="text-xs text-status-error" role="alert">
        {{ market.publishError }}
      </p>
      <div class="flex items-center justify-end gap-2 border-t border-cirku-border pt-4">
        <span v-if="market.toFix" class="flex-1 text-[13px] text-status-warn">
          {{ market.toFix }} {{ market.toFix === 1 ? 'thing' : 'things' }} left before you continue
        </span>
        <Button variant="outline" @click="market.publishOpen = false">Cancel</Button>
        <Button :disabled="!ready" data-testid="market-continue" @click="market.publish(platform)">
          {{ market.publishing ? 'Uploading…' : 'Continue on the website' }}
        </Button>
      </div>
    </DialogContent>
  </Dialog>
</template>
