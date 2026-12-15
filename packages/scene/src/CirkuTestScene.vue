<script setup lang="ts">
import { shallowRef } from 'vue'
import { TresCanvas } from '@tresjs/core'
import { OrbitControls } from '@tresjs/cientos'
import type { Mesh } from 'three'
import { SCENE_DEFAULTS } from './defaults'

// Phase 0 check scene: proves TresJS + WebGL run in the Tauri webview (step 0.9 extends this).
const cube = shallowRef<Mesh | null>(null)

function onLoop({ delta }: { delta: number }) {
  if (cube.value) cube.value.rotation.y += delta * 0.8
}
</script>

<template>
  <TresCanvas :clear-color="SCENE_DEFAULTS.background" window-size @loop="onLoop">
    <TresPerspectiveCamera :position="SCENE_DEFAULTS.cameraPosition" :fov="45" :near="0.01" />
    <OrbitControls :target="SCENE_DEFAULTS.cameraTarget" />
    <TresAmbientLight :intensity="0.6" />
    <TresDirectionalLight :position="[1, 2, 1]" :intensity="1.4" />
    <TresGridHelper :args="[SCENE_DEFAULTS.gridSizeM, SCENE_DEFAULTS.gridDivisions]" />
    <TresMesh ref="cube" :position="[0, 0.04, 0]">
      <TresBoxGeometry :args="[0.068, 0.008, 0.053]" />
      <TresMeshStandardMaterial color="#1f6feb" />
    </TresMesh>
  </TresCanvas>
</template>
