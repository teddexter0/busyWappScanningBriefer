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
  const lines = summaries.map((item) => {
    const heading = summaryHeading(item)
    if (!item.details) return `${heading}. ${item.summary}`

    const { timeLabel, priority, recommendation } = item.details
    const introduction = item.kind === "direct"
      ? `${heading} messaged you`
      : `From ${item.chatName}`
    return [
      `${introduction}. ${item.summary}`,
      timeLabel ? `${timeLabel}.` : "",
      NARRATED_PRIORITIES[priority],
      `I'd suggest you ${recommendation.charAt(0).toLowerCase()}${recommendation.slice(1)}`
    ].filter(Boolean).join(" ")
  })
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

const NARRATED_PRIORITIES: Record<NonNullable<ChatSummary["details"]>["priority"], string> = {
  Urgent: "This looks urgent.",
  "Follow up": "This looks worth a follow-up.",
  "Can wait": "This looks like it can wait.",
  Casual: "This looks casual."
}

export function summaryHeading(item: ChatSummary): string {
  const speakers = item.details?.speakers
  if (item.kind !== "group" || !speakers?.length) return item.chatName

  const [first, second, ...others] = speakers
  const names = second ? `${first} and ${second}` : first
  return others.length
    ? `${names} and ${others.length} more from ${item.chatName}`
    : `${names} from ${item.chatName}`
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
