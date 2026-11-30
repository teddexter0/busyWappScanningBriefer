import { Volume2 } from "lucide-react"
import { useEffect, useState } from "react"

import "~style.css"

import { clearCachedBriefing, getSettings, saveSettings } from "~lib/extensionUi"
import { DEFAULT_SETTINGS, OLLAMA_PERMISSION, TIME_WINDOWS } from "~lib/settings"
import type { BrieferSettings, SummaryLength } from "~types"

const SUMMARY_LENGTHS: Array<{ label: string; value: SummaryLength }> = [
  { label: "Short", value: "short" },
  { label: "Standard", value: "standard" },
  { label: "Detailed", value: "detailed" }
]

export default function OptionsPage() {
  const [settings, setSettings] = useState<BrieferSettings>(DEFAULT_SETTINGS)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [status, setStatus] = useState("")
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void getSettings().then((value) => { setSettings(value); setReady(true) }, () => setStatus("Could not load settings."))

    const loadVoices = () => setVoices(speechSynthesis.getVoices().filter((voice) => voice.localService))
    loadVoices()
    speechSynthesis.onvoiceschanged = loadVoices

    return () => {
      speechSynthesis.onvoiceschanged = null
    }
  }, [])

  async function updateSettings(next: Partial<BrieferSettings>) {
    setSaving(true)
    setStatus("")
    try {
      setSettings(await saveSettings(next))
    } catch {
      setStatus("Could not save settings.")
    } finally {
      setSaving(false)
    }
  }

  async function toggleOllama(enabled: boolean) {
    try {
      if (enabled && !await chrome.permissions.request({ origins: [OLLAMA_PERMISSION] })) {
        setStatus("Loopback access was declined. Extractive mode is still enabled.")
        return
      }
      await updateSettings({ offlineMode: !enabled })
      if (!enabled) await chrome.permissions.remove({ origins: [OLLAMA_PERMISSION] })
    } catch {
      setStatus("Could not change Ollama access.")
    }
  }

  async function clearBriefingData() {
    try {
      await clearCachedBriefing()
      setStatus("All briefing data cleared.")
    } catch {
      setStatus("Could not clear briefing data.")
    }
  }

  return (
    <main className="min-h-screen bg-[#0d1012] px-6 py-8 text-ink">
      <section className="mx-auto max-w-3xl">
        <div className="mb-8">
          <h1 className="text-2xl font-semibold">BusyWapp Settings</h1>
          <p className="mt-2 text-sm text-muted">Configure local unread briefings for WhatsApp Web.</p>
        </div>

        {status && <p role="status" className="mb-3 text-sm text-mint">{status}</p>}
        <fieldset disabled={!ready || saving} className="space-y-5">
          <section className="rounded-lg border border-line bg-panel p-5">
            <h2 className="mb-4 text-sm font-medium">Privacy and retention</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-2 block">Briefing storage</span>
                <select value={settings.retention}
                  onChange={(event) => void updateSettings({ retention: event.target.value as BrieferSettings["retention"] })}
                  className="w-full rounded-md border border-line bg-panel px-3 py-2">
                  <option value="session">Browser session only</option>
                  <option value="persistent">Keep on this device</option>
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-2 block">Delete saved briefings after</span>
                <select value={settings.retentionHours} disabled={settings.retention !== "persistent"}
                  onChange={(event) => void updateSettings({ retentionHours: Number(event.target.value) as BrieferSettings["retentionHours"] })}
                  className="w-full rounded-md border border-line bg-panel px-3 py-2 disabled:opacity-40">
                  <option value="1">1 hour</option>
                  <option value="24">24 hours</option>
                  <option value="168">7 days</option>
                </select>
              </label>
            </div>
            <label className="my-4 flex items-start gap-3 text-sm">
              <input type="checkbox" checked={settings.anonymizeNames} className="mt-1 accent-mint"
                onChange={(event) => void updateSettings({ anonymizeNames: event.target.checked })} />
              <span>Replace detected contact and group names
                <span className="block text-xs text-muted">Aliases cover detected names and matching text. Other identifying details can remain.</span>
              </span>
            </label>
            <p className="mb-3 text-xs text-muted">Changing retention or name privacy deletes the current briefing. Briefings may quote message excerpts.</p>
            <button type="button" onClick={() => void clearBriefingData()}
              className="rounded-md border border-red-400/40 px-3 py-2 text-sm hover:bg-white/10">Clear All Briefing Data</button>
          </section>
          <div className="rounded-lg border border-line bg-panel p-5">
            <h2 className="mb-4 text-sm font-semibold">Briefing</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-2 block text-xs font-medium uppercase tracking-wide text-muted">Time window</span>
                <select
                  value={settings.timeWindow}
                  onChange={(event) => void updateSettings({ timeWindow: event.target.value as BrieferSettings["timeWindow"] })}
                  className="w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm outline-none focus:border-mint"
                >
                  {TIME_WINDOWS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-2 block text-xs font-medium uppercase tracking-wide text-muted">Summary length</span>
                <select
                  value={settings.summaryLength}
                  onChange={(event) => void updateSettings({ summaryLength: event.target.value as SummaryLength })}
                  className="w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm outline-none focus:border-mint"
                >
                  {SUMMARY_LENGTHS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="rounded-lg border border-line bg-panel p-5">
            <h2 className="mb-4 text-sm font-semibold">Local AI</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-2 block text-xs font-medium uppercase tracking-wide text-muted">Ollama model</span>
                <input
                  value={settings.ollamaModel}
                  onChange={(event) => setSettings({ ...settings, ollamaModel: event.target.value })}
                  onBlur={(event) => void updateSettings({ ollamaModel: event.target.value })}
                  className="w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm outline-none focus:border-mint"
                />
              </label>

              <label className="flex items-center justify-between gap-4 rounded-md border border-line bg-white/[0.03] px-3 py-2">
                <span>
                  <span className="block text-sm font-medium">Enable local Ollama</span>
                  <span className="text-xs text-muted">Optional. Start Ollama with OLLAMA_NO_CLOUD=1 and a downloaded GGUF model. BusyWapp checks cloud status and model metadata before sharing message excerpts with the daemon.</span>
                </span>
                <input
                  type="checkbox"
                  checked={!settings.offlineMode}
                  onChange={(event) => void toggleOllama(event.target.checked)}
                  className="h-4 w-4 accent-mint"
                />
              </label>
            </div>
          </div>

          <div className="rounded-lg border border-line bg-panel p-5">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold">
              <Volume2 className="h-4 w-4 text-mint" />
              Narration
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-4 rounded-md border border-line bg-white/[0.03] px-3 py-2">
                <span className="text-sm font-medium">Enable narration</span>
                <input
                  type="checkbox"
                  checked={settings.narrationEnabled}
                  onChange={(event) => void updateSettings({ narrationEnabled: event.target.checked })}
                  className="h-4 w-4 accent-mint"
                />
              </label>

              <label className="block">
                <span className="mb-2 block text-xs font-medium uppercase tracking-wide text-muted">Speed</span>
                <input
                  type="range"
                  min="0.7"
                  max="1.4"
                  step="0.05"
                  value={settings.narrationRate}
                  onChange={(event) => void updateSettings({ narrationRate: Number(event.target.value) })}
                  className="w-full accent-mint"
                />
                <span className="text-xs text-muted">{settings.narrationRate.toFixed(2)}x</span>
              </label>

              <label className="block sm:col-span-2">
                <span className="mb-2 block text-xs font-medium uppercase tracking-wide text-muted">Voice</span>
                <select
                  value={settings.voiceName ?? ""}
                  onChange={(event) => void updateSettings({ voiceName: event.target.value || undefined })}
                  className="w-full rounded-md border border-line bg-white/[0.04] px-3 py-2 text-sm outline-none focus:border-mint"
                >
                  <option value="">Default offline voice</option>
                  {voices.map((voice) => (
                    <option key={voice.name} value={voice.name}>
                      {voice.name} ({voice.lang})
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </fieldset>
      </section>
    </main>
  )
}
