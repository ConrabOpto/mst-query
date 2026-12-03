import { h } from 'vue'
import DefaultTheme from 'vitepress/theme'
import PageActions from './PageActions'
import './style.css'

export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'doc-before': () => [
        h(PageActions, { placement: 'toolbar' }),
        h(PageActions, { placement: 'mobile' }),
      ],
      'aside-outline-after': () => h(PageActions, { placement: 'aside' }),
    })
  },
}
