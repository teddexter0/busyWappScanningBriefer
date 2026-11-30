
import { buildBriefing } from "./lib/briefing"
import { clearBriefings, clearLegacyBriefings, EXPIRATION_ALARM, getBriefing, saveBriefing } from "./lib/cache"
import { createOllamaGenerator } from "./lib/ollama"
import { isExtensionPage, isScanData, isWhatsAppFrame, isWhatsAppUrl, scanParameters } from "./lib/protocol"
import { normalizeSettings, OLLAMA_PERMISSION, SETTINGS_KEY } from "./lib/settings"
import { anonymizeChats, summarizeChats } from "./lib/summarizer"
import type { ScanResult } from "./types"

let queue: Promise<unknown> = Promise.all([
  chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }),
  chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
]).then(clearLegacyBriefings)
const storageReady = queue
let active: { abort: AbortController; id: string; tabId?: number } | undefined

function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const task = queue.then(() => storageReady).then(operation)
  queue = task.catch(() => undefined)
  return task
}

async function settings() {
  return normalizeSettings((await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY])
}

function cancelActiveScan() {
  if (!active) return
  const { abort, id, tabId } = active
  abort.abort()
  if (tabId !== undefined) {
    void chrome.tabs.sendMessage(tabId, { type: "busyWapp:cancel", id }, { frameId: 0 }).catch(() => undefined)
  }
}

async function scan(request: ReturnType<typeof scanParameters>): Promise<ScanResult> {
  if (!request) return { ok: false, error: "Confirm the read-receipt warning before opening chats." }
  if (active) return { ok: false, error: "A WhatsApp scan is already running." }
  const run = { abort: new AbortController(), id: crypto.randomUUID(), tabId: undefined as number | undefined }
  active = run
  try {
    const stored = await serialized(settings)
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    if (tab?.id === undefined || !isWhatsAppUrl(tab.url)) return { ok: false, error: "Open WhatsApp Web in the active tab first." }
    run.tabId = tab.id
    run.abort.signal.throwIfAborted()
    const reply = await chrome.tabs.sendMessage(tab.id, { type: "busyWapp:capture", id: run.id, ...request }, { frameId: 0 })
    run.abort.signal.throwIfAborted()
    if (reply?.code === "not-ready") return { ok: false, error: "Wait for the WhatsApp chat list to load, then try again." }
    if (!isScanData(reply, request.mode)) return { ok: false, error: "WhatsApp could not return a verified scan." }
    if (request.mode === "preview") return { ok: true, mode: "preview", coverage: reply.coverage }

    const preferences = { ...stored, timeWindow: request.window }
    const permitted = !preferences.offlineMode && await chrome.permissions.contains({ origins: [OLLAMA_PERMISSION] })
    const generate = permitted ? createOllamaGenerator(preferences.ollamaModel, run.abort.signal) : undefined
    const chats = preferences.anonymizeNames ? anonymizeChats(reply.chats) : reply.chats
    const { summaries, source } = await summarizeChats(chats, preferences, generate)
    await serialized(async () => {
      run.abort.signal.throwIfAborted()
      const briefing = buildBriefing(summaries, preferences, source, reply.coverage)
      briefing.ollamaFallback = !preferences.offlineMode && summaries.length > 0 && source !== "ollama"
      await saveBriefing(briefing, preferences)
    })
    return { ok: true, mode: "full" }
  } catch {
    return {
      ok: false,
      error: run.abort.signal.aborted
        ? "Scan cancelled."
        : "Could not finish the scan. Refresh WhatsApp Web and try again."
    }
  } finally {
    if (active === run) active = undefined
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message || typeof message !== "object") return
  let result: Promise<unknown>
  if (message.type === "busyWapp:open" && isWhatsAppFrame(sender)) {
    result = chrome.action.openPopup().then(() => true)
  } else if (isExtensionPage(sender, ["popup.html", "options.html"])) {
    switch (message.type) {
      case "busyWapp:getSettings":
        result = serialized(settings)
        break
      case "busyWapp:setSettings":
        if (!message.settings || typeof message.settings !== "object" || Array.isArray(message.settings)) return
        result = serialized(async () => {
          const previous = await settings()
          const next = normalizeSettings({ ...previous, ...message.settings, privacyVersion: 1 })
          if (previous.retention !== next.retention || previous.retentionHours !== next.retentionHours ||
            previous.anonymizeNames !== next.anonymizeNames) {
            cancelActiveScan()
            await clearBriefings()
          }
          if (previous.offlineMode !== next.offlineMode || previous.ollamaModel !== next.ollamaModel) cancelActiveScan()
          await chrome.storage.local.set({ [SETTINGS_KEY]: { ...next, privacyVersion: 1 } })
          return next
        })
        break
      case "busyWapp:read":
        result = serialized(async () => ({ briefing: await getBriefing(await settings()) }))
        break
      case "busyWapp:clear":
        cancelActiveScan()
        result = serialized(async () => {
          // Invalidates scans that arrived while the clear was queued.
          cancelActiveScan()
          await clearBriefings()
          return true
        })
        break
      case "busyWapp:scan":
        if (!isExtensionPage(sender, ["popup.html"])) return
        result = scan(scanParameters(message))
        break
      default:
        return
    }
  } else {
    return
  }
  void result.then(respond, () => respond({ error: "BusyWapp could not complete the request." }))
  return true
})

function purgeExpired() {
  void serialized(async () => { await getBriefing(await settings()) }).catch(() => undefined)
}
chrome.runtime.onStartup.addListener(purgeExpired)
chrome.runtime.onInstalled.addListener(purgeExpired)
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === EXPIRATION_ALARM) purgeExpired()
})
