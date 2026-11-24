import type { Briefing, BrieferSettings, ChatSummary, ScanCoverage } from "~types"

export function buildBriefing(
  summaries: ChatSummary[],
  settings: BrieferSettings,
  source: Briefing["source"],
  coverage: ScanCoverage
): Briefing {
  const windowLabel = settings.timeWindow === "1h"
    ? "the last hour"
    : settings.timeWindow === "7d"
      ? "the last 7 days"
      : `the last ${settings.timeWindow.replace("h", " hours")}`
  const scope = settings.timeWindow === "all" ? "" : ` from ${windowLabel}`

  const totalUnread = summaries.reduce((total, item) => total + item.unreadCount, 0)
  const intro = summaries.length === 0
    ? `Hey Ted, I couldn't find unread messages to summarize${scope}.`
    : `Hey Ted, I captured ${totalUnread} unread ${totalUnread === 1 ? "message" : "messages"} across ${summaries.length} ${summaries.length === 1 ? "conversation" : "conversations"}${scope}.`
  const lines = summaries.map((item) =>
    `${item.chatName}${item.kind === "group" ? " group" : ""}. ${item.summary}`
  )
  const script = [intro, ...lines].join("\n")

  return {
    createdAt: Date.now(),
    window: settings.timeWindow,
    summaries,
    script,
    source,
    coverage
  }
}

export function describeCoverage(briefing: Briefing): string[] {
  const coverage = briefing.coverage
  if (!coverage) return []

  const notes = []
  if (coverage.skippedChats) notes.push(`Chats that couldn't be opened or verified: ${coverage.skippedChats}.`)
  if (coverage.uncapturedMessages) notes.push(`Unread messages that couldn't be captured: ${coverage.uncapturedMessages}.`)
  if (coverage.undatedMessages) notes.push(`Messages left out because their timestamps couldn't be read: ${coverage.undatedMessages}.`)
  return notes
}
