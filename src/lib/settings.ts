
import type { BrieferSettings, TimeWindow } from "../types"

export const SETTINGS_KEY = "scanningBriefer.settings"
export const OLLAMA_PERMISSION = "http://127.0.0.1:11434/*"

export const TIME_WINDOWS: Array<{ label: string; value: TimeWindow; ms: number }> = [
  { label: "All unread", value: "all", ms: Number.POSITIVE_INFINITY },
  { label: "Last 1 hour", value: "1h", ms: 60 * 60 * 1000 },
  { label: "Last 3 hours", value: "3h", ms: 3 * 60 * 60 * 1000 },
  { label: "Last 6 hours", value: "6h", ms: 6 * 60 * 60 * 1000 },
  { label: "Last 24 hours", value: "24h", ms: 24 * 60 * 60 * 1000 },
  { label: "Last 7 days", value: "7d", ms: 7 * 24 * 60 * 60 * 1000 }
]

export const DEFAULT_SETTINGS: BrieferSettings = {
  timeWindow: "all",
  narrationEnabled: true,
  narrationRate: 1,
  summaryLength: "standard",
  offlineMode: true,
  ollamaModel: "llama3.2",
  retention: "session",
  retentionHours: 24,
  anonymizeNames: false
}

export function isTimeWindow(value: unknown): value is TimeWindow {
  return TIME_WINDOWS.some((item) => item.value === value)
}

export function normalizeSettings(value: unknown): BrieferSettings {
  // Older releases used Plasmo Storage, which serialized the settings as JSON.
  if (typeof value === "string") {
    try {
      value = JSON.parse(value)
    } catch {
      return DEFAULT_SETTINGS
    }
  }
  if (!value || typeof value !== "object") return DEFAULT_SETTINGS
  const s = value as Partial<BrieferSettings> & { privacyVersion?: number }
  return {
    timeWindow: isTimeWindow(s.timeWindow) ? s.timeWindow : DEFAULT_SETTINGS.timeWindow,
    narrationEnabled: s.narrationEnabled !== false,
    narrationRate: typeof s.narrationRate === "number" && s.narrationRate >= 0.7 && s.narrationRate <= 1.4
      ? s.narrationRate
      : DEFAULT_SETTINGS.narrationRate,
    voiceName: typeof s.voiceName === "string" ? s.voiceName.slice(0, 160) : undefined,
    summaryLength: s.summaryLength === "short" || s.summaryLength === "detailed" ? s.summaryLength : "standard",
    offlineMode: !(s.privacyVersion === 1 && s.offlineMode === false),
    ollamaModel: typeof s.ollamaModel === "string" ? s.ollamaModel.slice(0, 128) : DEFAULT_SETTINGS.ollamaModel,
    retention: s.privacyVersion === 1 && s.retention === "persistent" ? "persistent" : "session",
    retentionHours: s.retentionHours === 1 || s.retentionHours === 168 ? s.retentionHours : 24,
    anonymizeNames: s.anonymizeNames === true
  }
}

export function getWindowMs(window: TimeWindow): number {
  return TIME_WINDOWS.find((item) => item.value === window)?.ms ?? Number.POSITIVE_INFINITY
}
