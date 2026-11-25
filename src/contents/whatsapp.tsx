import type { PlasmoCSConfig } from "plasmo"
import { Loader2, Pause, Play, Settings, Volume2, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import cssUrl from "url:~style.css"

import { ChatSummaryDetails } from "~components/ChatSummaryDetails"
import { buildBriefing, describeCoverage, summaryHeading } from "~lib/briefing"
import { cacheBriefing } from "~lib/cache"
import { DEFAULT_SETTINGS, getSettings, saveSettings, TIME_WINDOWS, watchSettings } from "~lib/settings"
import { summarizeChats } from "~lib/summarizer"
import { watchRailSlot, type RailSlot } from "~lib/whatsappRail"
import { scanUnreadChats } from "~lib/whatsappScraper"
import type { Briefing, BrieferSettings, SummarizeRequest, SummarizeResponse } from "~types"

export const config: PlasmoCSConfig = {
  matches: ["https://web.whatsapp.com/*"],
  all_frames: false
}

export function getStyle() {
  const style = document.createElement("style")

  const cssPath = new URL(cssUrl, chrome.runtime.getURL("/")).pathname
  void fetch(chrome.runtime.getURL(cssPath))
    .then((response) => {
      if (!response.ok) throw new Error(`Stylesheet returned HTTP ${response.status}`)
      return response.text()
    })
    .then((css) => { style.textContent = css })
    .catch((error) => console.warn("[Scanning Briefer] Could not load overlay styles.", error))

  return style
}

export default function WhatsAppBrieferOverlay() {
  const [settings, setSettings] = useState<BrieferSettings>(DEFAULT_SETTINGS)
  const [briefing, setBriefing] = useState<Briefing>()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [speaking, setSpeaking] = useState(false)
  const [railSlot, setRailSlot] = useState<RailSlot>()
  const activeScan = useRef(false)

  useEffect(() => {
    void getSettings().then(setSettings)
    return watchSettings(setSettings)
  }, [])

  useEffect(() => watchRailSlot(setRailSlot), [])

  useEffect(() => {
    const listener: Parameters<typeof chrome.runtime.onMessage.addListener>[0] = (
      message: SummarizeRequest, sender, sendResponse
    ) => {
      if (sender.id !== chrome.runtime.id || message?.type !== "SCANNING_BRIEFER_SUMMARIZE") return false

      void runSummary(message.settings).then(sendResponse)
      return true
    }
    chrome.runtime.onMessage.addListener(listener)
    return () => chrome.runtime.onMessage.removeListener(listener)
  }, [settings])

  const currentWindow = TIME_WINDOWS.find((item) => item.value === (briefing?.window ?? settings.timeWindow))?.label

  async function updateSettings(next: BrieferSettings) {
    setSettings(next)
    await saveSettings(next)
  }

  async function runSummary(nextSettings = settings): Promise<SummarizeResponse> {
    if (activeScan.current) return { ok: false, error: "A scan is already running in this WhatsApp tab." }
    activeScan.current = true
    setBusy(true)
    setOpen(true)
    setError("")
    setBriefing(undefined)
    speechSynthesis.cancel()
    setSpeaking(false)

    try {
      const { chats, coverage } = await scanUnreadChats(nextSettings)
      const { summaries, source } = await summarizeChats(chats, nextSettings)
      const nextBriefing = buildBriefing(summaries, nextSettings, source, coverage)
      setBriefing(nextBriefing)
      await cacheBriefing(nextBriefing)

      if (nextSettings.narrationEnabled && nextBriefing.summaries.length > 0) {
        speak(nextBriefing.script, nextSettings)
      }

      return { ok: true, briefing: nextBriefing }
    } catch (scanError) {
      const message = scanError instanceof Error ? scanError.message : "Unable to scan WhatsApp Web."
      setError(message)
      return { ok: false, error: message }
    } finally {
      activeScan.current = false
      setBusy(false)
    }
  }

  function speak(script: string, activeSettings = settings) {
    speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(script)
    utterance.rate = activeSettings.narrationRate
    const voices = speechSynthesis.getVoices().filter((item) => item.localService)
    const voice = voices.find((item) => item.name === activeSettings.voiceName) ??
      voices.find((item) => item.default) ?? voices[0]
    if (!voice) return
    utterance.voice = voice
    utterance.onend = () => setSpeaking(false)
    utterance.onerror = () => setSpeaking(false)
    setSpeaking(true)
    speechSynthesis.speak(utterance)
  }

  function toggleSpeech() {
    if (!briefing) return
    if (speaking) {
      speechSynthesis.pause()
      setSpeaking(false)
      return
    }

    if (speechSynthesis.paused) {
      speechSynthesis.resume()
      setSpeaking(true)
      return
    }

    speak(briefing.script)
  }

  return (
    <div id="scanning-briefer" className="font-sans text-ink">
      {railSlot && (
        <button
          type="button"
          onClick={() => void runSummary()}
          disabled={busy}
          aria-label="Summarize Unreads"
          aria-controls={open ? "scanning-briefer-panel" : undefined}
          aria-expanded={open}
          title="Summarize Unreads. Opens unread chats and may mark them as read."
          style={{ top: railSlot.top, left: railSlot.left }}
          className="fixed z-[999999] grid h-10 w-10 place-items-center rounded-full border border-mint/30 bg-panel text-mint transition hover:border-mint hover:bg-mint/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-mint disabled:opacity-60"
        >
          {busy ? <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" /> : <Volume2 aria-hidden="true" className="h-5 w-5" />}
        </button>
      )}

      {open && (
        <section
          id="scanning-briefer-panel"
          aria-labelledby="scanning-briefer-heading"
          style={{ left: railSlot?.panelLeft ?? 12 }}
          className="fixed right-3 top-3 z-[999999] flex max-h-[calc(100dvh-7rem)] max-w-[420px] flex-col overflow-hidden rounded-lg border border-line bg-panel shadow-briefer"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <div>
              <h2 id="scanning-briefer-heading" className="text-sm font-semibold">Unread Briefing</h2>
              <div className="text-xs text-muted">{currentWindow}</div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleSpeech}
                disabled={!briefing?.summaries.length}
                className="rounded-md p-2 text-muted transition hover:bg-white/10 hover:text-ink disabled:opacity-40"
                title={speaking ? "Pause narration" : "Play narration"}
              >
                {speaking ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => void chrome.runtime.sendMessage({ type: "SCANNING_BRIEFER_OPEN_OPTIONS" })}
                className="rounded-md p-2 text-muted transition hover:bg-white/10 hover:text-ink"
                title="Settings"
              >
                <Settings className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  speechSynthesis.cancel()
                  setSpeaking(false)
                }}
                className="rounded-md p-2 text-muted transition hover:bg-white/10 hover:text-ink"
                title="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="min-h-0 space-y-3 overflow-y-auto p-4">
            <div className="grid grid-cols-2 gap-2">
              {TIME_WINDOWS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => void updateSettings({ ...settings, timeWindow: item.value })}
                  disabled={busy}
                  className={`rounded-md border px-3 py-2 text-left text-xs transition ${
                    settings.timeWindow === item.value
                      ? "border-mint bg-mint/10 text-ink"
                      : "border-line bg-white/[0.03] text-muted hover:text-ink"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {busy && (
              <div className="flex items-center gap-2 rounded-md border border-line bg-white/[0.03] p-3 text-sm text-muted">
                <Loader2 className="h-4 w-4 animate-spin text-mint" />
                Scanning unread chats and summarizing locally.
              </div>
            )}

            {error && <div className="rounded-md border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-100">{error}</div>}

            {briefing && !busy && (
              <div className="max-h-[48vh] space-y-2 overflow-y-auto pr-1 sb-scrollbar">
                {briefing.summaries.length > 0 && (
                  <div className="text-xs text-muted">
                    Captured {briefing.summaries.reduce((total, item) => total + item.unreadCount, 0)} unread across {briefing.summaries.length} chats
                  </div>
                )}
                {briefing.summaries.length === 0 ? (
                  <div className="rounded-md border border-line bg-white/[0.03] p-3 text-sm text-muted">
                    No unread messages to summarize from the current chat list in this window.
                  </div>
                ) : (
                  briefing.summaries.map((item) => (
                    <div key={item.chatId} className="rounded-md border border-line bg-white/[0.03] p-3">
                      <div className="mb-1 flex items-center justify-between gap-3">
                        <div className="min-w-0 break-words text-sm font-medium">{summaryHeading(item)}</div>
                        <div className="shrink-0 rounded-full bg-mint/15 px-2 py-0.5 text-xs text-mint">
                          {item.unreadCount} unread
                        </div>
                      </div>
                      <ChatSummaryDetails item={item} />
                    </div>
                  ))
                )}
              </div>
            )}

            {briefing && describeCoverage(briefing).map((note) => (
              <p key={note} role="status" className="text-xs text-amber-200">{note}</p>
            ))}
            {!!briefing?.summaries.length && <div className="text-[11px] text-muted">Summary source: {briefing.source}</div>}
          </div>
        </section>
      )}
    </div>
  )
}
