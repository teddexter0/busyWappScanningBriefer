
export type TimeWindow = "all" | "1h" | "3h" | "6h" | "24h" | "7d"
export type SummaryLength = "short" | "standard" | "detailed"

export type BrieferSettings = {
  timeWindow: TimeWindow
  narrationEnabled: boolean
  narrationRate: number
  voiceName?: string
  summaryLength: SummaryLength
  offlineMode: boolean
  ollamaModel: string
  retention: "session" | "persistent"
  retentionHours: 1 | 24 | 168
  anonymizeNames: boolean
}

export type UnreadMessage = {
  sender?: string
  text: string
  timestamp?: string
  parsedAt?: number
}

export type UnreadChat = {
  id: string
  name: string
  kind: "direct" | "group"
  unreadCount: number
  lastTimestamp?: string
  messages: UnreadMessage[]
}

export type ChatSummary = {
  chatId: string
  chatName: string
  kind: "direct" | "group"
  unreadCount: number
  lastTimestamp?: string
  summary: string
  details?: {
    speakers: string[]
    timeLabel?: string
    priority: "Urgent" | "Follow up" | "Can wait" | "Casual"
    recommendation: string
  }
}

export type ScanCoverage = {
  visibleUnreadChats: number
  visibleUnreadCount: number
  skippedChats: number
  uncapturedMessages: number
  undatedMessages: number
}

export type Briefing = {
  createdAt: number
  window: TimeWindow
  summaries: ChatSummary[]
  script: string
  source: "ollama" | "fallback" | "mixed"
  coverage: ScanCoverage
  ollamaFallback?: boolean
}

export type ScanMode = "preview" | "full"
export type ScanData = { chats: UnreadChat[]; coverage: ScanCoverage }
export type ScanResult =
  | { ok: false; error: string }
  | { ok: true; mode: "preview"; coverage: ScanCoverage }
  | { ok: true; mode: "full" }
