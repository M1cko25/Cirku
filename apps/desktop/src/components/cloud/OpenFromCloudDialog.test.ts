import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { useCloudSyncStore } from '@/stores/cloudSync'
import OpenFromCloudDialog from './OpenFromCloudDialog.vue'

let wrapper: VueWrapper | null = null

async function openDialog(error: string | null): Promise<string> {
  const cloud = useCloudSyncStore()
  cloud.projectsError = error
  cloud.openDialogOpen = true
  wrapper = mount(OpenFromCloudDialog, {
    attachTo: document.body,
    global: { provide: { [PlatformKey as symbol]: createMockPlatform() } },
  })
  await nextTick()
  return document.body.querySelector('[data-testid="open-from-cloud"]')?.textContent ?? ''
}

describe('Open from cloud with nothing to list', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    setActivePinia(createPinia())
  })
  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
  })

  it('says the cloud is empty when the list loaded', async () => {
    expect(await openDialog(null)).toContain('No projects in your cloud yet')
  })

  it('does not say the cloud is empty when the list failed to load', async () => {
    const text = await openDialog('permission denied for table projects')
    expect(text).toContain('permission denied for table projects')
    expect(text).toContain('could not be loaded')
    expect(text).not.toContain('No projects in your cloud yet')
  })
})
