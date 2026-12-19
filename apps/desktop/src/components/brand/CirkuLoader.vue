<script setup lang="ts">
/**
 * The animated Cirku logo used instead of spinners (Phase 7.11, ADR-070). The shape is the app
 * icon (`src-tauri/icons/app-icon.svg`) drawn as a circuit: the ring traces in like a copper
 * track, the hub, spoke and pad light up in turn, then a pulse runs round the ring until the
 * work is done. Pure SVG + CSS; "reduce motion" gets a slow fade instead.
 */
withDefaults(defineProps<{ size?: number; label?: string }>(), { size: 32, label: 'Loading' })
</script>

<template>
  <svg
    class="cirku-loader"
    :width="size"
    :height="size"
    viewBox="112 112 800 800"
    role="img"
    :aria-label="label"
  >
    <g transform="rotate(35 512 512)">
      <!-- the ring: its open arc is 1500 of 1885 long -->
      <circle class="cl-ring" cx="512" cy="512" r="300" />
      <circle class="cl-pulse" cx="512" cy="512" r="300" />
    </g>
    <path class="cl-spoke" pathLength="1" d="M512 512 L760 300" />
    <circle class="cl-hub" cx="512" cy="512" r="70" />
    <circle class="cl-pad" cx="760" cy="300" r="48" />
  </svg>
</template>

<style scoped>
.cirku-loader {
  display: inline-block;
  flex-shrink: 0;
  overflow: visible;
}
.cl-ring,
.cl-pulse {
  fill: none;
  stroke-width: 72;
}
.cl-ring {
  stroke: #1f6feb;
  stroke-dasharray: 1500 385;
  animation: cl-trace 0.8s cubic-bezier(0.4, 0, 0.2, 1) both;
}
.cl-pulse {
  stroke: #ffffff;
  stroke-opacity: 0.85;
  stroke-width: 40;
  stroke-linecap: round;
  stroke-dasharray: 1 1884;
  opacity: 0;
  animation: cl-run 1.4s linear 1.4s infinite;
}
.cl-spoke {
  fill: none;
  stroke: #3fb950;
  stroke-width: 40;
  stroke-linecap: round;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: cl-spoke 0.3s ease-out 0.9s forwards;
}
.cl-hub,
.cl-pad {
  fill: #3fb950;
  transform-box: fill-box;
  transform-origin: center;
  opacity: 0;
}
.cl-hub {
  animation: cl-on 0.25s ease-out 0.8s forwards;
}
.cl-pad {
  animation: cl-on 0.25s ease-out 1.15s forwards;
}
@keyframes cl-trace {
  from {
    stroke-dasharray: 0 1885;
  }
  to {
    stroke-dasharray: 1500 385;
  }
}
@keyframes cl-spoke {
  to {
    stroke-dashoffset: 0;
  }
}
@keyframes cl-on {
  from {
    opacity: 0;
    transform: scale(0.4);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}
@keyframes cl-run {
  0% {
    opacity: 1;
    stroke-dashoffset: 0;
  }
  100% {
    opacity: 1;
    stroke-dashoffset: -1500;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cl-ring,
  .cl-pulse,
  .cl-spoke,
  .cl-hub,
  .cl-pad {
    animation: none;
  }
  .cl-ring {
    stroke-dasharray: 1500 385;
  }
  .cl-spoke {
    stroke-dashoffset: 0;
  }
  .cl-hub,
  .cl-pad {
    opacity: 1;
  }
  .cirku-loader {
    animation: cl-fade 2.4s ease-in-out infinite;
  }
  @keyframes cl-fade {
    0%,
    100% {
      opacity: 0.35;
    }
    50% {
      opacity: 1;
    }
  }
}
</style>
