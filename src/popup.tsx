
import { Clock, Loader2, MessageSquareText, Play, Settings as SettingsIcon, Square } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import "~style.css"

import { ChatSummaryDetails } from "~components/ChatSummaryDetails"
import { describeCoverage, summaryHeading } from "~lib/briefing"
import { clearCachedBriefing, getCachedBriefing, getSettings, saveSettings, watchPrivacyState } from "~lib/extensionUi"
import { narrate, stopNarration } from "~lib/narration"
import { READ_WARNING } from "~lib/protocol"
import { TIME_WINDOWS } from "~lib/settings"
import type { Briefing, BrieferSettings, ScanCoverage, ScanMode, ScanResult } from "~types"

export default function Popup() {
  const [settings, setSettings] = useState<BrieferSettings>()
  const [briefing, setBriefing] = useState<Briefing>()
  const [preview, setPreview] = useState<ScanCoverage>()
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [error, setError] = useState("")
  const [status, setStatus] = useState("")
  const refreshId = useRef(0)

  async function refreshBriefing() {
    const id = ++refreshId.current
    const cached = await getCachedBriefing()
    if (id === refreshId.current) setBriefing(cached)
    return cached
  }

  useEffect(() => {
    const failure = () => setError("BusyWapp could not load its local data.")
    const stop = () => { stopNarration(); setSpeaking(false) }
    const refreshSettings = () => { void getSettings().then(setSettings, failure) }
    const unwatch = watchPrivacyState(() => {
      stop()
      setBriefing(undefined)
      void refreshBriefing().catch(failure)
    }, () => { stop(); refreshSettings() })
    refreshSettings()
    void refreshBriefing().catch(failure)
    window.addEventListener("pagehide", stopNarration)
    return () => {
      unwatch()
      window.removeEventListener("pagehide", stopNarration)
      stopNarration()
    }
  }, [])

  async function scan(mode: ScanMode) {
    if (!settings || busy || (mode === "full" && !confirming)) return
    setConfirming(false)
    setBusy(true)
    setPreview(undefined)
    setError("")
    setStatus("")
    stopNarration()
    setSpeaking(false)
    try {
      const result: ScanResult = await chrome.runtime.sendMessage({
        type: "busyWapp:scan", mode, confirmed: mode === "full", window: settings.timeWindow
      })
      if (!result?.ok) {
        setError(result?.error ?? "The WhatsApp page did not respond.")
      } else if (result.mode === "preview") {
        setPreview(result.coverage)
      } else {
        const latest = await refreshBriefing()
        if (settings.narrationEnabled && latest?.summaries.length) play(latest)
      }
    } catch {
      setError("Refresh WhatsApp Web after installing BusyWapp, then try again.")
    } finally {
      setBusy(false)
    }
  }

  function play(item = briefing) {
    if (!item || !settings) return
    const started = narrate(item.script, settings, () => setSpeaking(false))
    setSpeaking(started)
    if (!started) setError("No offline narration voice is available in this browser.")
  }

  async function clearBriefing() {
    stopNarration()
    setSpeaking(false)
    setBriefing(undefined)
    setPreview(undefined)
    setConfirming(false)
    setError("")
    setStatus("")
    refreshId.current++
    try {
      await clearCachedBriefing()
      setStatus("All briefing data cleared.")
    } catch {
      setError("BusyWapp could not clear its briefing data.")
    }
  }

  const captured = briefing?.summaries.reduce((total, item) => total + item.unreadCount, 0) ?? 0
  const button = "rounded-md border border-line px-3 py-2 text-sm text-ink hover:bg-white/10 disabled:opacity-40"

  return (
    <main className="w-96 bg-panel text-ink">
      <header className="flex items-center justify-between border-b border-line p-4">
        <div>
          <h1 className="text-base font-semibold">BusyWapp</h1>
          <p className="text-xs text-muted">Local unread briefings for WhatsApp Web</p>
        </div>
        <button type="button" aria-label="Open settings" className="rounded-md p-2 text-muted hover:bg-white/10"
          onClick={() => void chrome.runtime.openOptionsPage()}>
          <SettingsIcon className="h-4 w-4" />
        </button>
      </header>

      <div className="space-y-4 p-4">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={!settings || busy} className={button} onClick={() => void scan("preview")}>
            Preview counts
          </button>
          <button type="button" disabled={!settings || busy} onClick={() => setConfirming(true)}
            className="flex items-center justify-center gap-2 rounded-md bg-mint px-3 py-2 text-sm font-semibold text-black hover:bg-mint/90 disabled:opacity-40">
            <MessageSquareText className="h-4 w-4" /> Summarize unreads
          </button>
        </div>
        {confirming && (
          <section aria-label="Read-receipt confirmation" className="space-y-2 rounded-md border border-amber-200/30 p-3 text-sm">
            <p className="text-amber-200">{READ_WARNING}</p>
            <div className="flex gap-2">
              <button type="button" className={button} onClick={() => void scan("full")}>Open chats and scan</button>
              <button type="button" className={button} onClick={() => setConfirming(false)}>Cancel</button>
            </div>
          </section>
        )}
        {busy && <p role="status" className="flex items-center gap-2 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin text-mint" /> Checking the WhatsApp chat list…
        </p>}
        {preview && <section aria-label="Count preview" className="rounded-md border border-line p-3 text-sm">
          <p>{preview.visibleUnreadCount} indicated unread across {preview.visibleUnreadChats} loaded chats.</p>
          <p className="mt-1 text-xs text-muted">Count preview opens no chats and reads no message bodies. It covers loaded rows only and has no time-window filter.</p>
        </section>}

        <label className="block text-xs text-muted">
          <span className="mb-2 flex items-center gap-2 font-medium uppercase tracking-wide"><Clock className="h-3.5 w-3.5" /> Scan time window</span>
          <select value={settings?.timeWindow ?? "all"} disabled={!settings || busy}
            className="w-full rounded-md border border-line bg-panel px-3 py-2 text-ink"
            onChange={(event) => {
              const timeWindow = event.target.value as BrieferSettings["timeWindow"]
              void saveSettings({ timeWindow }).then(setSettings, () => setError("Could not save the time window."))
            }}>
            {TIME_WINDOWS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>

        {error && <p role="alert" className="rounded-md border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-100">{error}</p>}
        {status && <p role="status" className="text-xs text-mint">{status}</p>}

        {briefing && (
          <section aria-label="Last briefing" className="max-h-72 overflow-y-auto pr-1 sb-scrollbar">
            <div className="mb-2 flex justify-between gap-2 text-xs text-muted">
              <span>{new Date(briefing.createdAt).toLocaleString()} · {TIME_WINDOWS.find(({ value }) => value === briefing.window)?.label}</span>
              <span>{briefing.source === "fallback" ? "Extractive" : briefing.source === "ollama" ? "Local Ollama" : "Mixed local"}</span>
            </div>
            <p className="mb-2 text-sm">{captured} messages captured across {briefing.summaries.length} chats in this window.</p>
            {briefing.ollamaFallback && <p className="mb-2 text-xs text-amber-200">Ollama was unavailable or did not pass the local checks. Extractive summaries filled in.</p>}
            {describeCoverage(briefing).map((note) => <p key={note} className="mb-2 text-xs text-muted">{note}</p>)}
            <div className="space-y-2">
              {briefing.summaries.map((item) => (
                <article key={item.chatId} className="rounded-md border border-line bg-white/[0.03] p-3">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <div className="min-w-0 break-words text-sm font-medium">{summaryHeading(item)}</div>
                    <div className="shrink-0 rounded-full bg-mint/15 px-2 py-0.5 text-[11px] text-mint">{item.unreadCount} captured</div>
                  </div>
                  <ChatSummaryDetails item={item} />
                </article>
              ))}
            </div>
          </section>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={button + " flex items-center justify-center gap-2"}
            disabled={!settings?.narrationEnabled || !briefing?.summaries.length || busy}
            onClick={() => {
              if (speaking) { stopNarration(); setSpeaking(false) } else { play() }
            }}>
            {speaking ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {speaking ? "Stop narration" : "Play briefing"}
          </button>
          <button type="button" className={button + " border-red-400/30"} onClick={() => void clearBriefing()}>
            Clear All Briefing Data
          </button>
        </div>
      </div>
    </main>
  )
}
