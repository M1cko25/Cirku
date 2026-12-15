<script setup lang="ts">
import type { DropdownMenuItemEmits, DropdownMenuItemProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import { reactiveOmit } from '@vueuse/core'
import { cn } from 'cn'
import { DropdownMenuItem, useForwardPropsEmits } from 'reka-ui'

const props = defineProps<DropdownMenuItemProps & { class?: HTMLAttributes['class'] }>()
const emits = defineEmits<DropdownMenuItemEmits>()

const delegatedProps = reactiveOmit(props, 'class')
const forwarded = useForwardPropsEmits(delegatedProps, emits)
</script>

<template>
  <DropdownMenuItem
    data-slot="dropdown-menu-item"
    v-bind="forwarded"
    :class="
      cn(
        'relative flex cursor-default items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] text-cirku-text outline-none select-none transition-colors data-[highlighted]:bg-cirku-subtle data-[highlighted]:text-cirku-text data-[disabled]:pointer-events-none data-[disabled]:opacity-45',
        props.class,
      )
    "
  >
    <slot />
  </DropdownMenuItem>
</template>
