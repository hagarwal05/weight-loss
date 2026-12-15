import { useSyncExternalStore } from 'react'
import { getDisplayMode, onDisplayModeChange, type DisplayMode } from './displayMode'

export function useDisplayMode(): DisplayMode {
  return useSyncExternalStore(onDisplayModeChange, getDisplayMode, () => 'browser')
}
