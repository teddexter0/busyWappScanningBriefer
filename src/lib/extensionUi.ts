
import { BRIEFING_KEY } from "./cache"
import { SETTINGS_KEY } from "./settings"
import type { Briefing, BrieferSettings } from "../types"

async function request<T>(message: object): Promise<T> {
  const result = await chrome.runtime.sendMessage(message)
  if (result === undefined || result?.error) throw new Error("BusyWapp could not complete the request.")
  return result as T
}

export function getSettings() {
  return request<BrieferSettings>({ type: "busyWapp:getSettings" })
}

export function saveSettings(settings: Partial<BrieferSettings>) {
  return request<BrieferSettings>({ type: "busyWapp:setSettings", settings })
}

export async function getCachedBriefing() {
  const { briefing } = await request<{ briefing?: Briefing }>({ type: "busyWapp:read" })
  return briefing
}

export function clearCachedBriefing() {
  return request<true>({ type: "busyWapp:clear" })
}

export function watchPrivacyState(onBriefingChange: () => void, onSettingsChange: () => void) {
  const listener: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
    if ((area === "local" || area === "session") && BRIEFING_KEY in changes) onBriefingChange()
    if (area === "local" && SETTINGS_KEY in changes) onSettingsChange()
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}
