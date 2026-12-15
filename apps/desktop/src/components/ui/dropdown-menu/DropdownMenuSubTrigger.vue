<script setup lang="ts">
import type { DropdownMenuSubTriggerProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import { ChevronRight } from '@lucide/vue'
import { reactiveOmit } from '@vueuse/core'
import { cn } from 'cn'
import { DropdownMenuSubTrigger, useForwardProps } from 'reka-ui'

const props = defineProps<DropdownMenuSubTriggerProps & { class?: HTMLAttributes['class'] }>()
const delegatedProps = reactiveOmit(props, 'class')
const forwarded = useForwardProps(delegatedProps)
</script>

<template>
  <DropdownMenuSubTrigger
    data-slot="dropdown-menu-sub-trigger"
    v-bind="forwarded"
    :class="
      cn(
        'flex cursor-default items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] text-cirku-text outline-none select-none transition-colors data-[highlighted]:bg-cirku-subtle data-[state=open]:bg-cirku-subtle data-[disabled]:pointer-events-none data-[disabled]:opacity-45',
        props.class,
      )
    "
  >
    <slot />
    <ChevronRight class="ml-auto size-3.5 text-cirku-muted" />
  </DropdownMenuSubTrigger>
</template>
