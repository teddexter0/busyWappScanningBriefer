
import type { Briefing, BrieferSettings } from "../types"

export const BRIEFING_KEY = "scanningBriefer.briefing"
const LEGACY_KEY = "scanningBriefer.lastBriefing"
export const EXPIRATION_ALARM = "scanningBriefer.expiration"

type SavedBriefing = { briefing: Briefing; expiresAt?: number }

export async function clearLegacyBriefings() {
  await chrome.storage.local.remove(LEGACY_KEY)
}

export async function clearBriefings() {
  await Promise.all([
    chrome.storage.local.remove([LEGACY_KEY, BRIEFING_KEY]),
    chrome.storage.session.remove([LEGACY_KEY, BRIEFING_KEY]),
    chrome.alarms.clear(EXPIRATION_ALARM)
  ])
}

export async function saveBriefing(briefing: Briefing, settings: BrieferSettings) {
  const persistent = settings.retention === "persistent"
  const expiresAt = persistent ? briefing.createdAt + settings.retentionHours * 3_600_000 : undefined
  const area = persistent ? chrome.storage.local : chrome.storage.session
  const other = persistent ? chrome.storage.session : chrome.storage.local
  await other.remove(BRIEFING_KEY)
  await area.set({ [BRIEFING_KEY]: { briefing, expiresAt } })
  if (expiresAt !== undefined) await chrome.alarms.create(EXPIRATION_ALARM, { when: expiresAt })
}

export async function getBriefing(settings: BrieferSettings): Promise<Briefing | undefined> {
  const persistent = settings.retention === "persistent"
  const area = persistent ? chrome.storage.local : chrome.storage.session
  const stored: SavedBriefing | undefined = (await area.get(BRIEFING_KEY))[BRIEFING_KEY]
  if (!stored) return
  if (persistent) {
    if (!Number.isFinite(stored.expiresAt) || stored.expiresAt! <= Date.now()) {
      await clearBriefings()
      return
    }
    if (!(await chrome.alarms.get(EXPIRATION_ALARM))) {
      await chrome.alarms.create(EXPIRATION_ALARM, { when: stored.expiresAt })
    }
  }
  return stored.briefing
}
