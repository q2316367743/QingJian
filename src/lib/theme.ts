import { hasInternals } from '@dashou/api'
import { getCurrentWindow } from '@dashou/api/window'
import type { ThemeMode } from '../../src-dashou/types'

/**
 * 主题：同时写 `theme-mode`（TDesign 暗色 token 开关）、`data-theme`（业务样式）
 * 与 `.dark` 类，并跟随宿主窗口主题。
 *
 * 必须在 `app.mount()` 之前调用一次，避免首屏闪白。
 */

export type ResolvedTheme = 'light' | 'dark'

const THEME_KEY = 'qingjian.theme'

let preference: ThemeMode = 'system'
let hostTheme: ResolvedTheme | null = null
let applied: ResolvedTheme | null = null
let media: MediaQueryList | null = null

export function readStoredTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY)
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw
  } catch {
    // localStorage 不可用时按跟随系统
  }
  return 'system'
}

function systemTheme(): ResolvedTheme {
  media ??= window.matchMedia('(prefers-color-scheme: dark)')
  return media.matches ? 'dark' : 'light'
}

function resolve(): ResolvedTheme {
  if (preference !== 'system') return preference
  return hostTheme ?? systemTheme()
}

export function applyTheme(): void {
  const theme = resolve()
  if (applied === theme) return
  applied = theme
  const html = document.documentElement
  html.setAttribute('theme-mode', theme)
  html.dataset.theme = theme
  html.classList.toggle('dark', theme === 'dark')
  html.style.colorScheme = theme
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#16161a' : '#f0f0f0')
}

export function setThemeMode(mode: ThemeMode): void {
  preference = mode
  try {
    localStorage.setItem(THEME_KEY, mode)
  } catch {
    // 存不进去不影响本次运行
  }
  applyTheme()
}

export function currentTheme(): ResolvedTheme {
  return resolve()
}

export function initTheme(): void {
  preference = readStoredTheme()
  applyTheme()

  media = window.matchMedia('(prefers-color-scheme: dark)')
  media.addEventListener('change', () => {
    if (!hostTheme && preference === 'system') applyTheme()
  })

  if (!hasInternals()) return
  const win = getCurrentWindow()
  void win
    .theme()
    .then((theme) => {
      hostTheme = theme === 'dark' ? 'dark' : 'light'
      applyTheme()
    })
    .catch(() => undefined)
  void win
    .onThemeChanged((theme) => {
      hostTheme = theme === 'dark' ? 'dark' : 'light'
      applyTheme()
    })
    .catch(() => undefined)
}
