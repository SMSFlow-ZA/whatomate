<script setup lang="ts">
import {ref,computed,useId,watch,nextTick} from 'vue'
import {useMediaQuery} from '@vueuse/core'
import Modal from '@/components/oat/Modal.vue'
import {useInboxPopover} from '@/composables/useInboxPopover'
import {useInboxSheetViewport} from '@/composables/useInboxSheetViewport'
defineProps<{title:string;description?:string;contentClass?:string;preventClose?:boolean}>()
const open=defineModel<boolean>('open',{default:false})
const emit=defineEmits<{close:[event:Event]}>()
const id=useId(), panel=ref<HTMLElement>(),mobile=useMediaQuery('(max-width:639px)')
const supportsPopover=typeof HTMLElement!=='undefined'&&typeof HTMLElement.prototype.showPopover==='function'
const dialog=computed(()=>mobile.value||!supportsPopover)
const sheetStyle=useInboxSheetViewport()
const {onPopoverToggle}=useInboxPopover()
const triggerProps=computed(()=>dialog.value?{'aria-haspopup':'dialog' as const,'aria-expanded':open.value,onClick:()=>{open.value=!open.value}}:{popovertarget:id,'aria-haspopup':'dialog' as const,'aria-expanded':open.value})
watch(mobile,()=>{open.value=false})
watch(open,async value=>{await nextTick();if(dialog.value||!panel.value)return;const showing=panel.value.matches(':popover-open');if(value&&!showing)panel.value.showPopover();else if(!value&&showing)panel.value.hidePopover()},{flush:'post'})
function toggle(event:Event){onPopoverToggle(event);const shown=(event as ToggleEvent).newState==='open';open.value=shown;if(!shown)emit('close',event)}
</script>
<template>
 <template v-if="dialog"><slot name="trigger" :trigger-props="triggerProps"/><Modal :open="open" @update:open="value=>open=value" @close="emit('close',$event)" :prevent-close="preventClose" :title="title" :description="description" :class="['inbox-ui',contentClass]" :style="mobile?sheetStyle:undefined" size="small"><slot/></Modal></template>
 <ot-dropdown v-else><slot name="trigger" :trigger-props="triggerProps"/><div :id="id" ref="panel" popover role="dialog" :aria-label="title" :class="['inbox-ui','inbox-responsive-popover',contentClass]" @toggle="toggle"><h3>{{title}}</h3><p v-if="description" class="inbox-caption">{{description}}</p><slot/></div></ot-dropdown>
</template>
<style scoped>
/* Layout utilities must not override the browser's closed-popover state. */
.inbox-responsive-popover:not(:popover-open) { display: none !important; }
dialog.inbox-variable-picker[open] { max-height: calc(var(--inbox-sheet-height, 100dvh) - 2rem); overflow-y: auto; }
</style>
