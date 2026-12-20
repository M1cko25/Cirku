<script setup lang="ts">
import { ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useHardwareStore } from '@/stores/hardware'

/** "Upload X's sketch to the real board on COM5?" (Real Boards USB v1, section B1). */
const hw = useHardwareStore()
const dontAsk = ref(false)

watch(
  () => hw.confirmRequest,
  (req) => {
    if (req) dontAsk.value = false
  },
)
</script>

<template>
  <Dialog
    :open="hw.confirmRequest !== null"
    @update:open="(o: boolean) => !o && hw.answerConfirm(false)"
  >
    <DialogContent
      class="border-cirku-border bg-cirku-panel sm:max-w-md"
      data-testid="upload-confirm"
    >
      <DialogHeader>
        <DialogTitle class="text-[15px] font-semibold text-cirku-text">Upload to board</DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">
          Upload <strong>{{ hw.confirmRequest?.boardName }}</strong>'s sketch to the real board on
          {{ hw.confirmRequest?.port }}? This replaces the program on the board.
        </DialogDescription>
      </DialogHeader>
      <label class="flex items-center gap-2 text-xs text-cirku-text">
        <input v-model="dontAsk" type="checkbox" data-testid="upload-dont-ask" />
        Don't ask again for this project
      </label>
      <DialogFooter>
        <Button variant="outline" size="sm" @click="hw.answerConfirm(false)">Cancel</Button>
        <Button size="sm" data-testid="upload-confirm-ok" @click="hw.answerConfirm(true, dontAsk)">
          Upload
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
