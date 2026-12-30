import { ref } from 'vue'
import { defineStore } from 'pinia'
import { api } from '@/services/api'
import { brandPalette, hsl, validateBranding } from '@/utils/branding'
export interface Branding {
  display_name: string
  accent_color: string
  logo_url: string
  favicon_url: string
  custom: boolean
  revision?: string
  default_display_name?: string
  default_logo_url?: string
  default_favicon_url?: string
}
const base = ((window as any).__BASE_PATH__ ?? '').replace(/\/$/, '')
const upstreamDefaults: Branding = {
  display_name: 'Whatomate',
  accent_color: '#25D366',
  logo_url: base + '/branding/whatomate-logo.svg',
  favicon_url: base + '/favicon.svg',
  custom: false,
}
const bootstrap = (window as any).__BRANDING_DEFAULTS__ as Branding | undefined
export const defaultBranding: Branding =
  bootstrap &&
  validateBranding(bootstrap.display_name, bootstrap.accent_color) &&
  typeof bootstrap.logo_url === 'string' &&
  typeof bootstrap.favicon_url === 'string'
    ? { ...bootstrap }
    : upstreamDefaults
export const useBrandingStore = defineStore('branding', () => {
  const current = ref<Branding>({ ...defaultBranding })
  const loadError = ref(false)
  const loaded = ref(false)
  let readGeneration = 0,
    mutations = 0
  function apply(value: Branding) {
    if (
      !value ||
      !validateBranding(value.display_name, value.accent_color) ||
      typeof value.logo_url !== 'string' ||
      typeof value.favicon_url !== 'string'
    )
      throw new Error('Branding response is invalid')
    current.value = value
    const p = brandPalette(current.value.accent_color),
      style = document.documentElement.style
    style.setProperty('--primary', hsl(p.accent))
    style.setProperty('--primary-foreground', hsl(p.foreground))
    style.setProperty('--brand-light-ring', hsl(p.lightText))
    style.setProperty('--brand-dark-ring', hsl(p.darkText))
    style.setProperty('--ring', 'var(--brand-ring)')
    style.setProperty('--brand-accent', p.accent)
    style.setProperty('--brand-hover', p.hover)
    style.setProperty('--brand-foreground', p.foreground)
    style.setProperty('--brand-light-text', p.lightText)
    style.setProperty('--brand-dark-text', p.darkText)
    document.title = current.value.display_name
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (icon) {
      icon.href = current.value.favicon_url
      icon.type = current.value.favicon_url.endsWith('.svg')
        ? 'image/svg+xml'
        : 'image/png'
    }
    const description = document.querySelector<HTMLMetaElement>(
      'meta[name="description"]',
    )
    if (description)
      description.content =
        current.value.display_name + ' · WhatsApp Business workspace'
  }
  async function load() {
    const generation = ++readGeneration
    try {
      const r = await api.get('/branding', { timeout: 5000 })
      if (generation !== readGeneration || mutations) return false
      apply(r.data.data)
      loadError.value = false
      loaded.value = true
      return true
    } catch {
      if (generation === readGeneration && !mutations) loadError.value = true
      // Retain the last successful identity. Initial defaults are deployment
      // metadata from the public HTML bootstrap, not another workspace's cache.
      return false
    }
  }
  async function save(form: FormData) {
    ++readGeneration
    ++mutations
    try {
      const r = await api.put('/branding', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      apply(r.data.data)
      loadError.value = false
      loaded.value = true
    } finally {
      --mutations
      ++readGeneration
    }
  }
  async function reset(revision?: string) {
    ++readGeneration
    ++mutations
    try {
      const r = await api.delete('/branding', {
        headers: revision ? { 'If-Match': revision } : {},
      })
      apply(r.data.data)
      loadError.value = false
      loaded.value = true
    } finally {
      --mutations
      ++readGeneration
    }
  }
  apply({ ...defaultBranding })
  return { current, loadError, loaded, load, save, reset, apply }
})
