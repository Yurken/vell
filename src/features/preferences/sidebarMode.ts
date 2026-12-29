export type SidebarMode = 'compact' | 'hidden' | 'full'

const key = 'vell-sidebar-startup'

export function initialSidebar(): SidebarMode {
  try {
    const mode = localStorage.getItem(key)
    if (mode === 'full' || mode === 'hidden') return mode
  } catch {
    // The sidebar still works when local storage is unavailable.
  }
  return 'compact'
}

export function saveInitialSidebar(mode: SidebarMode) {
  localStorage.setItem(key, mode)
}
