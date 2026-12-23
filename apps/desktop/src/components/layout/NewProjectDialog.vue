<script setup lang="ts">
import { FilePlus2 } from '@lucide/vue'
import { getPartThumbnail } from '@cirku/parts'
import { usePlatform } from '@cirku/ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { templateMetas } from '@/services/templates'
import { useProjectFilesStore } from '@/stores/projectFiles'

/** New project (Phase 7 UI v1, section F): blank, or "Start from a template" with three cards. */
const platform = usePlatform()
const filesStore = useProjectFilesStore()

async function blank() {
  if (await filesStore.newProject(platform)) filesStore.closeNewProjectDialog()
}
</script>

<template>
  <Dialog
    :open="filesStore.newProjectOpen"
    @update:open="(open: boolean) => !open && filesStore.closeNewProjectDialog()"
  >
    <DialogContent
      class="flex max-h-[85vh] flex-col border-cirku-border bg-cirku-panel sm:max-w-2xl"
      data-testid="new-project-dialog"
    >
      <DialogHeader>
        <DialogTitle class="text-[15px] font-semibold text-cirku-text">New project</DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">
          Start empty, or begin from a working example you can run and change.
        </DialogDescription>
      </DialogHeader>

      <button
        type="button"
        data-testid="new-project-blank"
        class="flex shrink-0 items-center gap-3 rounded-md border border-cirku-border px-3 py-2.5 text-left transition-colors hover:bg-cirku-subtle"
        @click="void blank()"
      >
        <FilePlus2 class="size-5 shrink-0 text-brand" aria-hidden="true" />
        <span>
          <span class="block text-[13px] font-medium text-cirku-text">Blank project</span>
          <span class="block text-[11px] text-cirku-muted">An empty room.</span>
        </span>
      </button>

      <section aria-labelledby="new-project-templates" class="flex min-h-0 flex-col">
        <h3
          id="new-project-templates"
          class="mb-2 text-[11px] font-semibold tracking-wide text-cirku-muted uppercase"
        >
          Start from a template
        </h3>
        <!-- Only the templates scroll; the padding keeps the focus ring from being cut off. -->
        <div class="-mx-1 min-h-0 overflow-y-auto p-1" data-testid="new-project-templates-list">
          <div class="grid grid-cols-3 gap-3">
            <button
              v-for="t in templateMetas"
              :key="t.id"
              type="button"
              :data-testid="`template-${t.id}`"
              class="flex flex-col overflow-hidden rounded-md border border-cirku-border text-left transition-colors hover:border-brand hover:bg-cirku-subtle focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none"
              @click="void filesStore.newProjectFromTemplate(platform, t.id)"
            >
              <span class="flex h-24 items-center justify-center gap-2 bg-cirku-viewport">
                <img
                  v-for="partId in t.pictureParts"
                  :key="partId"
                  :src="getPartThumbnail(partId)"
                  :alt="partId"
                  class="h-16 w-16 object-contain"
                />
              </span>
              <span class="space-y-1 p-2.5">
                <span class="block text-[13px] font-medium text-cirku-text">{{ t.name }}</span>
                <span class="block text-[11px] leading-snug text-cirku-muted">{{
                  t.description
                }}</span>
                <span class="flex flex-wrap gap-1 pt-0.5">
                  <span
                    v-for="board in t.boards"
                    :key="board"
                    class="rounded bg-cirku-subtle px-1.5 py-0.5 text-[10px] text-cirku-muted"
                  >
                    {{ board }}
                  </span>
                </span>
              </span>
            </button>
          </div>
        </div>
      </section>
    </DialogContent>
  </Dialog>
</template>
