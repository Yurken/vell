import { invoke, isTauri } from '@tauri-apps/api/core'
const errors = {
  unsupported: '当前系统不支持应用锁。',
  notConfigured: '请先在系统中设置登录验证。',
  disabled: '系统策略已停用身份验证。',
  busy: '系统正在验证，请稍后重试。',
  unavailable: '系统身份验证不可用，请稍后重试。',
}
export async function available() {
  if (!isTauri()) return '应用锁仅适用于桌面版。'
  try {
    const status = await invoke<'available' | keyof typeof errors>('presence_status')
    return status === 'available' ? '' : errors[status] || errors.unavailable
  } catch {
    return errors.unavailable
  }
}
export async function verify(purpose: 'enable' | 'disable' | 'unlock') {
  if (!isTauri()) throw Error('请使用桌面版进行系统身份验证。')
  if ((await invoke<boolean>('verify_presence', { purpose })) !== true) throw Error('未通过系统验证。')
}
export const errorText = (e: unknown) =>
  typeof e === 'string' ? e : e instanceof Error ? e.message : errors.unavailable
