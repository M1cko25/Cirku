<script setup lang="ts">
import type { ContextMenuItemEmits, ContextMenuItemProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import { reactiveOmit } from '@vueuse/core'
import { cn } from 'cn'
import { ContextMenuItem, useForwardPropsEmits } from 'reka-ui'

const props = defineProps<
  ContextMenuItemProps & { class?: HTMLAttributes['class']; variant?: 'default' | 'destructive' }
>()
const emits = defineEmits<ContextMenuItemEmits>()

const delegatedProps = reactiveOmit(props, 'class', 'variant')
const forwarded = useForwardPropsEmits(delegatedProps, emits)
</script>

<template>
  <ContextMenuItem
    data-slot="context-menu-item"
    v-bind="forwarded"
    :class="
      cn(
        'relative flex cursor-default items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] text-cirku-text outline-none select-none transition-colors data-[highlighted]:bg-cirku-subtle data-[disabled]:pointer-events-none data-[disabled]:opacity-45',
        props.variant === 'destructive' &&
          'text-status-error data-[highlighted]:bg-status-error/10',
        props.class,
      )
    "
  >
    <slot />
  </ContextMenuItem>
</template>
