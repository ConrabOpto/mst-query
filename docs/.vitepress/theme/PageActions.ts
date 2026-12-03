import { Teleport, computed, defineComponent, h, nextTick, onMounted, ref, watch } from 'vue'
import { useData, withBase } from 'vitepress'

export default defineComponent({
  name: 'PageActions',
  props: {
    placement: {
      type: String as () => 'toolbar' | 'aside' | 'mobile',
      default: 'toolbar',
    },
  },
  setup(props) {
    const { page } = useData()
    const status = ref<'idle' | 'copied' | 'error'>('idle')
    const toolbarTarget = ref<Element | null>(null)
    let timer: ReturnType<typeof setTimeout> | undefined

    const markdownUrl = computed(() =>
      page.value.relativePath ? withBase('/' + page.value.relativePath) : '',
    )
    const llmsUrl = withBase('/llms.txt')

    function findToolbar() {
      if (props.placement !== 'toolbar' || typeof document === 'undefined') return
      toolbarTarget.value = document.querySelector('.VPLocalNav .container')
    }

    onMounted(() => {
      findToolbar()
    })

    watch(
      () => page.value.relativePath,
      () => {
        nextTick(findToolbar)
      },
    )

    async function copyMarkdown() {
      if (!markdownUrl.value) return
      try {
        const res = await fetch(markdownUrl.value)
        if (!res.ok) throw new Error(String(res.status))
        const text = await res.text()
        await navigator.clipboard.writeText(text)
        status.value = 'copied'
      } catch {
        status.value = 'error'
      }
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        status.value = 'idle'
      }, 1800)
    }

    function renderActions() {
      const label =
        status.value === 'copied'
          ? 'Copied'
          : status.value === 'error'
            ? 'Copy failed'
            : 'Copy Markdown'

      return h('div', { class: ['page-actions', `page-actions--${props.placement}`] }, [
        h(
          'button',
          {
            type: 'button',
            class: 'page-action',
            onClick: copyMarkdown,
          },
          label,
        ),
        h(
          'a',
          {
            class: 'page-action',
            href: markdownUrl.value,
            target: '_blank',
            rel: 'noopener',
          },
          'View Markdown',
        ),
        h(
          'a',
          {
            class: 'page-action',
            href: llmsUrl,
            target: '_blank',
            rel: 'noopener',
          },
          'llms.txt',
        ),
      ])
    }

    return () => {
      if (!markdownUrl.value) return null
      if (props.placement === 'toolbar') {
        if (!toolbarTarget.value) return null
        return h(Teleport, { to: toolbarTarget.value }, renderActions())
      }
      return renderActions()
    }
  },
})
