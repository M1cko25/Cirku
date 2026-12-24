<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { PanelLeftClose, Search, X } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { Button } from '@/components/ui/button'
import type { LibraryItem, MarketItem } from '@/services/market/api'
import { marketUrl } from '@/services/market/config'
import type { MarketKind } from '@/services/market/pieces'
import { useAuthStore } from '@/stores/auth'
import { useEditorStore } from '@/stores/editor'
import { useMarketStore } from '@/stores/market'

/** Marketplace tab: Browse and My library (Marketplace v1, section B). */
const platform = usePlatform()
const market = useMarketStore()
const auth = useAuthStore()
const editor = useEditorStore()

const KINDS: { id: MarketKind | null; label: string }[] = [
  { id: null, label: 'All' },
  { id: 'setup', label: 'Whole setups' },
  { id: 'circuit', label: 'Circuits' },
  { id: 'code', label: 'Code' },
  { id: 'world', label: 'Worlds' },
  { id: 'part', label: 'Parts' },
]
const KIND_NAME: Record<MarketKind, string> = {
  setup: 'Whole setup',
  circuit: 'Circuit',
  code: 'Code',
  world: 'World',
  part: 'Part',
}

watch([() => market.kind, () => auth.status], () => void market.refresh(platform), {
  immediate: true,
})
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  () => market.search,
  () => {
    clearTimeout(timer)
    timer = setTimeout(() => void market.refresh(platform), 300)
  },
)
onBeforeUnmount(() => clearTimeout(timer))

const useWord = (kind: MarketKind) =>
  kind === 'setup' ? 'Open' : kind === 'part' ? 'Place' : 'Add'
const outdated = (item: MarketItem | LibraryItem) =>
  'gotVersion' in item && item.gotVersion < item.version && item.status !== 'removed'

function action(item: MarketItem | LibraryItem): string {
  if (market.busyId === item.id) return 'Getting…'
  if (outdated(item)) return 'Update'
  if ('gotVersion' in item) return useWord(item.kind)
  return market.inLibrary.has(item.id) ? 'In library' : 'Get'
}
function run(item: MarketItem | LibraryItem) {
  if (!('gotVersion' in item) && market.inLibrary.has(item.id)) market.tab = 'library'
  else void market.get(platform, item.id)
}
const open = (path = '') => void platform.openExternalUrl(marketUrl(path))
</script>

<template>
  <aside aria-label="Marketplace" class="flex h-full min-h-0 flex-col bg-cirku-panel select-none">
    <div class="flex shrink-0 items-center justify-between px-3 pt-3 pb-2">
      <h2 class="text-[14px] font-semibold text-cirku-text">Marketplace</h2>
      <button
        type="button"
        aria-label="Collapse left panel"
        class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
        @click="editor.setLeftCollapsed(true)"
      >
        <PanelLeftClose class="size-3.5" />
      </button>
    </div>

    <div class="mx-3 mb-2.5 flex shrink-0 rounded-lg bg-cirku-subtle p-0.5">
      <button
        v-for="t in ['browse', 'library'] as const"
        :key="t"
        type="button"
        :aria-pressed="market.tab === t"
        :class="[
          'h-7 flex-1 rounded-md text-xs font-semibold transition-colors',
          market.tab === t ? 'bg-cirku-panel text-cirku-text shadow-sm' : 'text-cirku-muted',
        ]"
        @click="market.tab = t"
      >
        {{ t === 'browse' ? 'Browse' : 'My library' }}
      </button>
    </div>

    <template v-if="market.tab === 'browse'">
      <div class="shrink-0 px-3 pb-2.5">
        <div
          class="flex h-8 items-center gap-1.5 rounded-md border border-transparent bg-cirku-subtle px-2.5 transition-colors focus-within:border-brand focus-within:bg-cirku-panel focus-within:ring-2 focus-within:ring-brand/15"
        >
          <Search class="size-3.5 shrink-0 text-cirku-muted" />
          <input
            v-model="market.search"
            type="text"
            placeholder="Search the marketplace"
            aria-label="Search the marketplace"
            class="min-w-0 flex-1 bg-transparent text-xs text-cirku-text placeholder:text-cirku-muted focus:outline-none"
          />
          <button
            v-if="market.search"
            type="button"
            aria-label="Clear search"
            class="inline-flex size-4 items-center justify-center rounded text-cirku-muted hover:text-cirku-text"
            @click="market.search = ''"
          >
            <X class="size-3" />
          </button>
        </div>
      </div>
      <div class="flex shrink-0 flex-wrap gap-1.5 border-b border-cirku-border px-3 pb-3">
        <button
          v-for="k in KINDS"
          :key="k.label"
          type="button"
          :aria-pressed="market.kind === k.id"
          :class="[
            'rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors',
            market.kind === k.id
              ? 'bg-cirku-inverse text-white'
              : 'border border-cirku-border bg-cirku-panel text-cirku-muted hover:border-cirku-border-strong hover:text-cirku-text',
          ]"
          @click="market.kind = k.id"
        >
          {{ k.label }}
        </button>
      </div>
    </template>

    <div class="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
      <p v-if="market.tab === 'library'" class="pb-1 text-xs text-cirku-muted">
        Everything you got from the marketplace. Sign in on another computer to see the same list.
      </p>
      <p
        v-if="market.error"
        role="alert"
        class="mt-3 rounded-md bg-status-error/10 px-2 py-1.5 text-xs text-status-error"
      >
        {{ market.error }}
        <button type="button" class="font-semibold underline" @click="market.refresh(platform)">
          Try again
        </button>
      </p>
      <Button
        v-if="market.tab === 'library' && !auth.isSignedIn"
        size="sm"
        class="mt-3"
        @click="auth.openSignIn()"
      >
        Sign in
      </Button>

      <ul>
        <li
          v-for="item in market.tab === 'browse' ? market.items : market.library"
          :key="item.id"
          class="mt-3 flex gap-2.5 rounded-lg border border-cirku-border p-2"
          data-testid="market-item"
        >
          <img
            v-if="market.pictureUrl(item.pictures[0])"
            :src="market.pictureUrl(item.pictures[0])!"
            alt=""
            crossorigin="anonymous"
            loading="lazy"
            draggable="false"
            :class="[
              'h-14 w-18 shrink-0 rounded-md bg-cirku-subtle',
              item.kind === 'part' ? 'object-contain' : 'object-cover',
            ]"
          />
          <div class="flex min-w-0 flex-1 flex-col justify-between">
            <button
              type="button"
              class="line-clamp-2 text-left text-xs font-semibold break-words text-cirku-text hover:underline"
              :title="`See ${item.title} on the website`"
              @click="open(`/item?id=${item.id}`)"
            >
              {{ item.title }}
            </button>
            <div class="flex items-center justify-between gap-2">
              <span class="min-w-0 truncate text-[11px] text-cirku-muted">
                {{ KIND_NAME[item.kind] }}
              </span>
              <span v-if="item.status === 'removed'" class="text-[11px] text-cirku-muted">
                Removed
              </span>
              <Button
                v-else
                size="sm"
                class="h-6.5 px-2.5 text-[11px]"
                :variant="
                  outdated(item) || (market.tab === 'browse' && !market.inLibrary.has(item.id))
                    ? 'default'
                    : 'outline'
                "
                :disabled="market.busyId !== null"
                :aria-label="`${action(item)}: ${item.title}`"
                @click="run(item)"
              >
                {{ action(item) }}
              </Button>
            </div>
          </div>
        </li>
      </ul>

      <p
        v-if="market.loading && !market.items.length"
        class="py-8 text-center text-xs text-cirku-muted"
      >
        Loading…
      </p>
      <p
        v-else-if="
          !market.error &&
          (market.tab === 'browse'
            ? !market.items.length
            : auth.isSignedIn && !market.library.length)
        "
        class="py-8 text-center text-xs text-cirku-muted"
      >
        <template v-if="market.tab === 'library'">You have not got anything yet.</template>
        <template v-else-if="market.search || market.kind">Nothing matches.</template>
        <template v-else>Nothing has been shared yet.</template>
      </p>

      <div class="mt-4 flex flex-col items-center gap-2">
        <Button
          v-if="market.tab === 'browse' && market.more"
          size="sm"
          variant="outline"
          :disabled="market.loading"
          @click="market.loadMore(platform)"
        >
          Show more
        </Button>
        <button
          type="button"
          class="text-xs font-semibold text-brand hover:underline"
          @click="open()"
        >
          See everything on the website
        </button>
      </div>
    </div>
  </aside>
</template>
