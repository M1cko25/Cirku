<script setup lang="ts">
import { ref } from 'vue'
import AppLogo from './AppLogo.vue'
import { DOWNLOAD_URL, type DetectedOs } from './share'

const props = defineProps<{
  title: string
  owner: string
  updated: string
  deepLink: string
  phone: boolean
  os: DetectedOs
}>()

const copied = ref(false)
const menuOpen = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

async function copyLink() {
  try {
    await navigator.clipboard.writeText(location.href)
    copied.value = true
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => (copied.value = false), 2000)
  } catch {
    // Clipboard blocked (http, old browser): the address bar still has the link.
  }
  menuOpen.value = false
}

const osNames = { windows: 'Windows', macos: 'macOS', linux: 'Linux' } as const
const downloadTitle = props.os ? `Download Cirku for ${osNames[props.os]}` : 'Download Cirku'
</script>

<template>
  <header class="topbar">
    <AppLogo />
    <div class="title-block">
      <h1 class="title" :title="title">{{ title }}</h1>
      <p class="byline">by {{ owner }} · updated {{ updated }}</p>
    </div>
    <div v-if="!phone" class="actions">
      <button type="button" class="button" @click="copyLink">
        {{ copied ? 'Link copied' : 'Copy link' }}
      </button>
      <a class="button primary" :href="deepLink">Open in Cirku</a>
      <a class="button" :href="DOWNLOAD_URL" :title="downloadTitle">Download Cirku</a>
    </div>
    <div v-else class="actions">
      <button
        type="button"
        class="button icon"
        aria-label="More"
        aria-haspopup="menu"
        :aria-expanded="menuOpen"
        @click="menuOpen = !menuOpen"
      >
        ⋯
      </button>
      <div v-if="menuOpen" class="menu" role="menu">
        <button type="button" role="menuitem" @click="copyLink">
          {{ copied ? 'Link copied' : 'Copy link' }}
        </button>
        <a role="menuitem" :href="DOWNLOAD_URL" @click="menuOpen = false">Download Cirku</a>
      </div>
    </div>
  </header>
</template>
