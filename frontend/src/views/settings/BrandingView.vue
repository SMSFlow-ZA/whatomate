<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { Info, RefreshCw, AlertTriangle, Loader2 } from 'lucide-vue-next'
import { useAuthStore } from '@/stores/auth'
import { defaultBranding, useBrandingStore } from '@/stores/branding'
import { validateBranding } from '@/utils/branding'
import { useInboxDraftGuard } from '@/composables/useInboxDraftGuard'
import UnsavedChangesDialog from '@/components/shared/UnsavedChangesDialog.vue'
import BrandingPreview from '@/components/settings/BrandingPreview.vue'
import BrandingAssetInput from '@/components/settings/BrandingAssetInput.vue'
import { PageHeader } from '@/components/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog'

type Asset = 'logo' | 'favicon'
const auth = useAuthStore(),
  branding = useBrandingStore()
const name = ref(branding.current.display_name),
  accent = ref(branding.current.accent_color)
const logo = ref<File>(),
  favicon = ref<File>(),
  logoPreview = ref(''),
  faviconPreview = ref('')
const logoControl = ref<InstanceType<typeof BrandingAssetInput>>(),
  faviconControl = ref<InstanceType<typeof BrandingAssetInput>>()
const removeLogo = ref(false),
  removeFavicon = ref(false),
  resetOpen = ref(false)
const loading = ref(true),
  operation = ref<'' | 'save' | 'reset'>(''),
  checking = ref<Asset[]>([])
const errors = ref<Partial<Record<Asset | 'name' | 'accent', string>>>({})
const failure = ref(''),
  success = ref(''),
  mustReload = ref(false),
  accessDenied = ref(false)
const revision = ref(''),
  baseline = ref({ name: name.value, accent: accent.value })
let alive = true
const imageGeneration = { logo: 0, favicon: 0 }
const feedbackTop = ref<HTMLElement>()
async function revealFeedback() {
  await nextTick()
  if (alive && !resetOpen.value)
    feedbackTop.value?.scrollIntoView?.({ block: 'start' })
}
const pendingImages: Partial<Record<Asset, () => void>> = {}
const resetButton = ref<InstanceType<typeof Button>>()
function restoreResetFocus(event: Event) {
  event.preventDefault()
  resetButton.value?.$el?.focus()
}
const permitted = computed(
  () => auth.hasPermission('settings.branding', 'write') && !accessDenied.value,
)
const ready = computed(
  () =>
    !loading.value &&
    !branding.loadError &&
    /^[a-f0-9]{64}$/.test(revision.value),
)
const busy = computed(() => !!operation.value || checking.value.length > 0)
const canEdit = computed(
  () => ready.value && permitted.value && !operation.value,
)
const dirty = computed(
  () =>
    name.value !== baseline.value.name ||
    accent.value !== baseline.value.accent ||
    !!logo.value ||
    !!favicon.value ||
    removeLogo.value ||
    removeFavicon.value ||
    checking.value.length > 0,
)
const { discardOpen, confirmDiscard, cancelDiscard, requestDiscard } =
  useInboxDraftGuard(() => dirty.value || !!operation.value)
const defaultName = computed(
  () => branding.current.default_display_name || defaultBranding.display_name,
)
const defaultLogo = computed(
  () => branding.current.default_logo_url || defaultBranding.logo_url,
)
const defaultIcon = computed(
  () => branding.current.default_favicon_url || defaultBranding.favicon_url,
)
const previewLogo = computed(() =>
  removeLogo.value
    ? defaultLogo.value
    : logoPreview.value || branding.current.logo_url,
)
const previewIcon = computed(() =>
  removeFavicon.value
    ? defaultIcon.value
    : faviconPreview.value || branding.current.favicon_url,
)
const previewAccent = computed(() =>
  /^#[0-9a-fA-F]{6}$/.test(accent.value)
    ? accent.value
    : branding.current.accent_color,
)
const count = computed(() => Array.from(name.value.trim()).length)
function clearAsset(kind: Asset) {
  ++imageGeneration[kind]
  pendingImages[kind]?.()
  checking.value = checking.value.filter((x) => x !== kind)
  const url = kind === 'logo' ? logoPreview.value : faviconPreview.value
  if (url) URL.revokeObjectURL(url)
  if (kind === 'logo') {
    logo.value = undefined
    logoPreview.value = ''
    logoControl.value?.clear()
  } else {
    favicon.value = undefined
    faviconPreview.value = ''
    faviconControl.value?.clear()
  }
  delete errors.value[kind]
}
function setDefault(kind: Asset, value: boolean) {
  if (value) clearAsset(kind)
  if (kind === 'logo') removeLogo.value = value
  else removeFavicon.value = value
}
function adoptPublished() {
  clearAsset('logo')
  clearAsset('favicon')
  removeLogo.value = false
  removeFavicon.value = false
  name.value = branding.current.display_name
  accent.value = branding.current.accent_color
  baseline.value = { name: name.value, accent: accent.value }
  revision.value = branding.current.revision || ''
  errors.value = {}
  mustReload.value = false
  accessDenied.value = false
  failure.value = ''
}
async function load() {
  if (operation.value) return
  loading.value = true
  success.value = ''
  const ok = await branding.load()
  if (!alive) return
  if (ok) {
    adoptPublished()
    if (!revision.value)
      failure.value =
        'Branding could not be verified. Reload this page or contact your administrator.'
  } else
    failure.value =
      'Published branding could not be loaded. Your current edits and the last known branding are retained. Reload before editing or saving.'
  loading.value = false
}
function reloadPublished() {
  if (!busy.value)
    requestDiscard(() => {
      void load()
    })
}
function discard() {
  requestDiscard(() => {
    if (mustReload.value) void load()
    else {
      adoptPublished()
      success.value =
        'Unsaved changes discarded. Published branding is unchanged.'
    }
  })
}
function validate() {
  delete errors.value.name
  delete errors.value.accent
  if (count.value < 1 || count.value > 80 || /\p{Cc}/u.test(name.value))
    errors.value.name =
      'Enter a display name of 1–80 characters, without control characters.'
  if (!/^#[0-9a-fA-F]{6}$/.test(accent.value))
    errors.value.accent = 'Enter a six-digit colour, for example #00AEEF.'
  return (
    validateBranding(name.value, accent.value) &&
    !Object.values(errors.value).some(Boolean)
  )
}
async function selectImage(file: File | undefined, kind: Asset) {
  const generation = ++imageGeneration[kind]
  pendingImages[kind]?.()
  checking.value = checking.value.filter((x) => x !== kind)
  errors.value[kind] = ''
  success.value = ''
  if (!file) return
  const limit = kind === 'logo' ? 2 * 1024 * 1024 : 512 * 1024
  const clearInput = () =>
    (kind === 'logo' ? logoControl.value : faviconControl.value)?.clear()
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > limit) {
    errors.value[kind] =
      `Choose a PNG or JPEG up to ${kind === 'logo' ? '2 MiB' : '512 KiB'}.`
    clearInput()
    return
  }
  const url = URL.createObjectURL(file)
  checking.value = [...checking.value, kind]
  try {
    await new Promise<void>((resolve, reject) => {
      const image = new Image()
      let settled = false
      const finish = (error?: Error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        image.onload = image.onerror = null
        if (pendingImages[kind] === cancel) delete pendingImages[kind]
        error ? reject(error) : resolve()
      }
      const cancel = () => {
        finish(new Error('Image selection replaced.'))
        image.src = ''
      }
      const timer = setTimeout(
        () =>
          finish(
            new Error('Image validation timed out. Choose the image again.'),
          ),
        10000,
      )
      pendingImages[kind] = cancel
      image.onload = () =>
        image.naturalWidth >= 1 &&
        image.naturalHeight >= 1 &&
        image.naturalWidth <= 2048 &&
        image.naturalHeight <= 2048
          ? finish()
          : finish(
              new Error('Choose an image no larger than 2048 × 2048 pixels.'),
            )
      image.onerror = () =>
        finish(
          new Error(
            'This image could not be read. Choose a valid PNG or JPEG.',
          ),
        )
      image.src = url
    })
    if (!alive || generation !== imageGeneration[kind]) {
      URL.revokeObjectURL(url)
      return
    }
    const prior = kind === 'logo' ? logoPreview.value : faviconPreview.value
    if (prior) URL.revokeObjectURL(prior)
    if (kind === 'logo') {
      logo.value = file
      logoPreview.value = url
      removeLogo.value = false
    } else {
      favicon.value = file
      faviconPreview.value = url
      removeFavicon.value = false
    }
  } catch (error) {
    URL.revokeObjectURL(url)
    if (alive && generation === imageGeneration[kind]) {
      errors.value[kind] =
        error instanceof Error ? error.message : 'Choose a valid image.'
      clearInput()
    }
  } finally {
    if (alive && generation === imageGeneration[kind])
      checking.value = checking.value.filter((x) => x !== kind)
  }
}
function explain(error: unknown) {
  const response = (
    error as {
      response?: {
        status?: number
        data?: { message?: string; data?: { code?: string }; code?: string }
      }
    }
  )?.response
  const code = response?.data?.data?.code || response?.data?.code
  success.value = ''
  if (code === 'branding_conflict') {
    mustReload.value = true
    failure.value =
      'Branding changed in another session. Your edits are still here. Reload the published branding before saving or resetting.'
  } else if (code === 'plan_limit_reached')
    failure.value =
      'Storage allowance reached. Your previous branding is still published. Free some media space or choose a smaller image, then try again.'
  else if (response?.status === 401 || response?.status === 403) {
    accessDenied.value = true
    failure.value =
      'Your permission to change branding could not be confirmed. Your previous branding is unchanged. Ask an administrator for access.'
  } else if (response?.status === 400)
    failure.value =
      response.data?.message ||
      'Check the display name, colour and image requirements, then try again.'
  else {
    mustReload.value = true
    failure.value =
      'The branding change could not be confirmed. Your edits are still here. Reload the published branding to check the outcome before trying again.'
  }
}
async function save() {
  if (!canEdit.value || busy.value || mustReload.value) return
  if (!validate()) {
    await nextTick()
    document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
    return
  }
  operation.value = 'save'
  failure.value = ''
  success.value = ''
  const form = new FormData()
  form.set('display_name', name.value.trim())
  form.set('accent_color', accent.value)
  form.set('expected_revision', revision.value)
  if (removeLogo.value) form.set('remove_logo', 'true')
  else if (logo.value) form.set('logo', logo.value)
  if (removeFavicon.value) form.set('remove_favicon', 'true')
  else if (favicon.value) form.set('favicon', favicon.value)
  try {
    await branding.save(form)
    if (alive) {
      adoptPublished()
      success.value =
        'Branding published. Other sessions receive it on their next page load.'
    }
  } catch (error) {
    if (alive) explain(error)
  } finally {
    if (alive) operation.value = ''
  }
  await revealFeedback()
}
async function reset() {
  if (!canEdit.value || busy.value || mustReload.value) return
  operation.value = 'reset'
  failure.value = ''
  success.value = ''
  try {
    await branding.reset(revision.value)
    if (alive) {
      adoptPublished()
      resetOpen.value = false
      success.value = `Default ${defaultName.value} branding restored.`
    }
  } catch (error) {
    if (alive) explain(error)
  } finally {
    if (alive) operation.value = ''
  }
}
onMounted(load)
onUnmounted(() => {
  alive = false
  clearAsset('logo')
  clearAsset('favicon')
})
</script>

<template>
  <div class="brand-editor flex h-full min-h-0 flex-col pb-[28px]">
    <PageHeader
      title="Branding"
      description="Make this workspace feel like your business. Included on every plan and trial."
    />
    <div class="min-h-0 flex-1 overflow-y-auto p-4 pb-14 sm:p-6 sm:pb-14">
      <div ref="feedbackTop" class="mx-auto max-w-6xl space-y-5">
        <p
          v-if="loading"
          class="flex items-center gap-2 text-sm text-muted-foreground"
          role="status"
        >
          <Loader2 class="size-4 animate-spin" aria-hidden="true" />Loading
          published branding…
        </p>
        <aside
          v-if="failure"
          class="brand-warning flex items-start gap-3 rounded-lg border p-4"
          role="alert"
        >
          <AlertTriangle class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div class="min-w-0 space-y-3">
            <p>{{ failure }}</p>
            <Button
              v-if="!busy"
              variant="outline"
              size="sm"
              class="min-h-[44px]"
              @click="reloadPublished"
              ><RefreshCw class="size-4" aria-hidden="true" />Reload published
              branding</Button
            >
          </div>
        </aside>
        <p
          v-if="success"
          class="rounded-lg border border-border bg-card p-4 text-sm text-foreground"
          role="status"
        >
          {{ success }}
        </p>
        <p v-if="!loading && !permitted" class="text-sm text-muted-foreground">
          You can view the published branding. An administrator with branding
          permission can save or reset it.
        </p>
        <div class="grid items-start gap-6 lg:grid-cols-2">
          <form
            class="min-w-0 space-y-6 rounded-xl border border-border bg-card p-4 sm:p-5"
            novalidate
            :aria-busy="busy"
            @submit.prevent="save"
          >
            <section
              class="space-y-5"
              aria-labelledby="branding-identity-title"
            >
              <h2
                id="branding-identity-title"
                class="text-base font-semibold text-foreground"
              >
                Workspace identity
              </h2>
              <div class="space-y-2">
                <Label for="brand-name">Display name</Label
                ><Input
                  id="brand-name"
                  v-model="name"
                  :disabled="!canEdit"
                  :aria-invalid="!!errors.name"
                  :aria-describedby="`brand-name-help${errors.name ? ' brand-name-error' : ''}`"
                  class="h-[44px] text-[16px] sm:text-sm"
                />
                <p id="brand-name-help" class="text-sm text-muted-foreground">
                  {{ count }}/80 characters. This does not rename your
                  organization or WhatsApp business profile.
                </p>
                <p
                  v-if="errors.name"
                  id="brand-name-error"
                  class="brand-field-error text-sm"
                >
                  {{ errors.name }}
                </p>
              </div>
              <div class="space-y-2">
                <Label for="brand-colour-hex">Primary accent colour</Label>
                <div class="flex min-w-0 gap-3">
                  <input
                    id="brand-colour"
                    v-model="accent"
                    type="color"
                    aria-label="Choose accent colour"
                    :disabled="!canEdit"
                    class="h-[44px] w-14 shrink-0 cursor-pointer rounded-lg border border-border bg-background p-1"
                  /><Input
                    id="brand-colour-hex"
                    v-model="accent"
                    :disabled="!canEdit"
                    :aria-invalid="!!errors.accent"
                    :aria-describedby="`brand-colour-help${errors.accent ? ' brand-colour-error' : ''}`"
                    class="h-[44px] min-w-0 text-[16px] sm:text-sm"
                    spellcheck="false"
                  />
                </div>
                <p id="brand-colour-help" class="text-sm text-muted-foreground">
                  Text adjusts for readable contrast. Status colours keep their
                  meaning.
                </p>
                <p
                  v-if="errors.accent"
                  id="brand-colour-error"
                  class="brand-field-error text-sm"
                >
                  {{ errors.accent }}
                </p>
              </div>
            </section>
            <section
              class="space-y-5 border-t border-border pt-6"
              aria-labelledby="branding-assets-title"
            >
              <h2
                id="branding-assets-title"
                class="text-base font-semibold text-foreground"
              >
                Brand assets
              </h2>
              <BrandingAssetInput
                ref="logoControl"
                kind="logo"
                :disabled="!canEdit"
                :file="logo"
                :remove="removeLogo"
                :error="errors.logo"
                :checking="checking.includes('logo')"
                @select="(file) => selectImage(file, 'logo')"
                @default="(value) => setDefault('logo', value)"
              />
              <BrandingAssetInput
                ref="faviconControl"
                kind="favicon"
                :disabled="!canEdit"
                :file="favicon"
                :remove="removeFavicon"
                :error="errors.favicon"
                :checking="checking.includes('favicon')"
                @select="(file) => selectImage(file, 'favicon')"
                @default="(value) => setDefault('favicon', value)"
              />
            </section>
            <aside
              class="brand-info flex items-start gap-3 rounded-lg border p-4 text-sm"
            >
              <Info class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>
                Images use your storage allowance. The purchase portal and
                invoices stay SMSFlow branded.
              </p>
            </aside>
            <div v-if="permitted" class="space-y-3 border-t border-border pt-5">
              <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <Button
                  type="submit"
                  class="min-h-[44px] w-full sm:w-auto"
                  :disabled="!ready || busy || mustReload"
                  >{{
                    operation === 'save'
                      ? 'Publishing branding…'
                      : 'Save branding'
                  }}</Button
                ><Button
                  v-if="dirty"
                  type="button"
                  variant="ghost"
                  class="min-h-[44px] w-full sm:w-auto"
                  :disabled="busy"
                  @click="discard"
                  >Discard changes</Button
                >
              </div>
              <Button
                ref="resetButton"
                type="button"
                variant="outline"
                class="min-h-[44px] w-full whitespace-normal sm:w-auto"
                :disabled="!ready || busy || mustReload"
                @click="resetOpen = true"
                >Reset to {{ defaultName }} defaults</Button
              >
            </div>
          </form>
          <BrandingPreview
            :name="name"
            :accent="previewAccent"
            :logo="previewLogo"
            :favicon="previewIcon"
          />
        </div>
      </div>
    </div>
    <AlertDialog
      :open="resetOpen"
      @update:open="
        (value) => {
          if (!operation) resetOpen = value
        }
      "
      ><AlertDialogContent
        @close-auto-focus="restoreResetFocus"
        class="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl"
        ><AlertDialogHeader
          ><AlertDialogTitle
            >Reset branding to {{ defaultName }} defaults?</AlertDialogTitle
          ><AlertDialogDescription
            >Restore the default display name, accent colour, logo and browser
            icon. Uploaded branding images will be removed, and unsaved branding
            edits will be discarded. Organization, WhatsApp, sign-in, theme and
            billing settings stay the same.</AlertDialogDescription
          ></AlertDialogHeader
        >
        <p v-if="failure" class="brand-field-error text-sm" role="alert">
          {{ failure }}
        </p>
        <AlertDialogFooter
          ><AlertDialogCancel
            class="min-h-[44px]"
            :disabled="!!operation"
            @click="resetOpen = false"
            >Keep my branding</AlertDialogCancel
          ><Button
            :disabled="busy || mustReload"
            :aria-busy="operation === 'reset'"
            class="min-h-[44px]"
            @click="reset"
            >{{
              operation === 'reset' ? 'Resetting branding…' : 'Reset branding'
            }}</Button
          ></AlertDialogFooter
        ></AlertDialogContent
      ></AlertDialog
    >
    <UnsavedChangesDialog
      :open="discardOpen"
      :description="
        operation
          ? 'A branding change is in progress. Wait for it to finish before leaving.'
          : 'You have unsaved branding changes. Discard them to continue? Your published branding will stay the same.'
      "
      confirm-label="Discard changes"
      :disable-leave="!!operation"
      @stay="cancelDiscard"
      @leave="confirmDiscard"
    />
  </div>
</template>
<style scoped>
:global(.brand-field-error) {
  color: #fca5a5;
}
:global(.light .brand-field-error) {
  color: #b91c1c;
}
.brand-info {
  border-color: #334e75;
  background: #15243c;
  color: #bfdbfe;
}
.brand-warning {
  border-color: #795317;
  background: #34250e;
  color: #fde68a;
  font-size: 0.875rem;
  line-height: 1.5;
}
:global(.light .brand-info) {
  border-color: #bfdbfe;
  background: #eff6ff;
  color: #1e40af;
}
:global(.light .brand-warning) {
  border-color: #f5cf83;
  background: #fffbeb;
  color: #854d0e;
}
.brand-editor :deep(input:focus-visible) {
  box-shadow: none;
  border-color: var(--brand-text);
  outline: 2px solid var(--brand-text);
  outline-offset: 3px;
}
.brand-editor :deep(label) {
  line-height: 1.5;
}
</style>
