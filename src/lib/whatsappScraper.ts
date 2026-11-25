import { getWindowMs } from "~lib/settings"
import type { BrieferSettings, ScanCoverage, UnreadChat, UnreadMessage } from "~types"

type CandidateChat = {
  element: HTMLElement
  title: HTMLElement
  name: string
  unreadCount: number
}

const CHAT_ROWS = '[role="row"], [role="listitem"], [data-testid="cell-frame-container"]'
const MESSAGE_NODES = ".message-in, .message-out, [data-pre-plain-text], [data-testid='msg-container']"
const CONVERSATION = "#main, [data-testid='conversation-panel-wrapper']"
const CONVERSATION_HEADER = "header, [role='banner'], [data-testid='conversation-header'], [data-testid='conversation-panel-header']"
const REPLY_PREVIEW = "[data-testid='quoted-message'], [data-testid='quoted-message-container'], [data-testid='reply-preview']"
const UNREAD_BADGE = '[aria-label*="unread" i], [data-icon="unread-count"], [data-testid="icon-unread-count"], [data-testid="unread-count"]'
const CHAT_LOAD_TIMEOUT_MS = 5000

export async function scanUnreadChats(settings: BrieferSettings): Promise<{ chats: UnreadChat[]; coverage: ScanCoverage }> {
  const sidebar = document.querySelector<HTMLElement>("#pane-side, [aria-label='Chat list']")
  if (!sidebar) {
    throw new Error("WhatsApp’s Chats list isn’t ready. If WhatsApp is stuck loading, refresh the tab and wait until chats are visible before scanning.")
  }

  const candidates = findUnreadChatCandidates(sidebar)
  const chats: UnreadChat[] = []
  const coverage: ScanCoverage = { skippedChats: 0, uncapturedMessages: 0, undatedMessages: 0 }
  const minTime = Date.now() - getWindowMs(settings.timeWindow)

  for (const [index, original] of candidates.entries()) {
    let candidate = original
    if (!original.element.isConnected || !original.element.contains(original.title) ||
      getChatTitle(original.element)?.name !== original.name) {
      const matches = findUnreadChatCandidates(sidebar).filter(({ name }) => name === original.name)
      if (matches.length === 1 && candidates.filter(({ name }) => name === original.name).length === 1) {
        candidate = { ...matches[0], unreadCount: original.unreadCount }
      }
    }
    if (!candidate.element.isConnected || !candidate.element.contains(candidate.title) ||
      getChatTitle(candidate.element)?.name !== candidate.name) {
      coverage.skippedChats++
      continue
    }

    const conversation = await openConversation(candidate)
    if (!conversation) {
      coverage.skippedChats++
      continue
    }

    const incoming = getMessageRoots(conversation).filter((node) => !node.closest(".message-out"))
    const unreadNodes = incoming.slice(-candidate.unreadCount)
    const unread = unreadNodes.map(parseMessageNode).filter(isMessage)
    coverage.uncapturedMessages += candidate.unreadCount - unread.length

    const messages = unread.filter((message) => {
      if (settings.timeWindow === "all") return true
      if (message.parsedAt !== undefined) return message.parsedAt >= minTime
      coverage.undatedMessages++
      return false
    })
    if (!messages.length) continue

    chats.push({
      id: `${index}:${candidate.name}`,
      name: candidate.name,
      kind: detectChatKind(conversation, unreadNodes, unread),
      unreadCount: messages.length,
      lastTimestamp: messages.at(-1)?.timestamp,
      messages
    })
  }

  if (candidates.length > 0 && coverage.skippedChats === candidates.length) {
    const noun = candidates.length === 1 ? "chat" : "chats"
    throw new Error(`Found ${candidates.length} unread ${noun}, but WhatsApp didn’t load or confirm any of them. Keep WhatsApp Web in view and let the scan switch chats.`)
  }
  return { chats, coverage }
}

function findUnreadChatCandidates(sidebar: HTMLElement): CandidateChat[] {
  return [...sidebar.querySelectorAll<HTMLElement>(CHAT_ROWS)].flatMap((element) => {
    if (element.parentElement?.closest(CHAT_ROWS)?.closest("#pane-side, [aria-label='Chat list']") === sidebar) return []

    const title = getChatTitle(element)
    const badge = element.querySelector<HTMLElement>(UNREAD_BADGE)
    if (!title || !badge) return []

    const countText = badge.getAttribute("aria-label") ?? badge.textContent ?? ""
    const unreadCount = Number(countText.match(/[0-9]+/)?.[0] ?? 0)
    return Number.isSafeInteger(unreadCount) && unreadCount > 0
      ? [{ element, title: title.node, name: title.name, unreadCount }]
      : []
  })
}

function getChatTitle(row: HTMLElement): { node: HTMLElement; name: string } | undefined {
  const node = row.querySelector<HTMLElement>('[data-testid="cell-frame-title"] [title], [data-testid="cell-frame-title"][title]') ??
    row.querySelector<HTMLElement>('span[title], [dir="auto"][title]')
  const name = normalizeTitle(node?.getAttribute("title"))
  if (node && name) return { node, name }
}

function normalizeTitle(value: string | null | undefined): string {
  return (value ?? "").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim()
}

function conversationName(conversation: HTMLElement): string | undefined {
  const title = conversation.querySelector("[data-testid='conversation-info-header-chat-title'], [data-testid='conversation-title']") ??
    conversation.querySelector(CONVERSATION_HEADER)?.querySelector("span[title], [dir='auto']")
  return normalizeTitle(title?.getAttribute("title") || title?.textContent) || undefined
}

function isSelectedChat(candidate: CandidateChat): boolean {
  const selected = '[aria-selected="true"], [aria-current="true"]'
  return candidate.element.matches(selected) || Boolean(candidate.element.querySelector(selected))
}

async function openConversation(candidate: CandidateChat): Promise<HTMLElement | undefined> {
  const before = document.querySelector<HTMLElement>(CONVERSATION)
  const previousMessages = new Map((before ? getMessageRoots(before) : []).map((node) => [node, messageId(node)]))
  const previousIds = new Set(previousMessages.values())
  const previousName = before && conversationName(before)
  if (before && previousName === candidate.name && isSelectedChat(candidate) && previousMessages.size) return before

  // WhatsApp chat rows can listen on mouse down as well as click.
  for (const type of ["mousedown", "mouseup"]) {
    candidate.title.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0 }))
  }
  candidate.title.click()
  const deadline = Date.now() + CHAT_LOAD_TIMEOUT_MS
  let lastMessage: HTMLElement | undefined
  let lastMessageId: string | undefined
  let lastCount = 0
  let stableSince = Date.now()

  while (Date.now() < deadline) {
    const conversation = document.querySelector<HTMLElement>(CONVERSATION)
    const name = conversation && conversationName(conversation)
    if (conversation && (name === candidate.name || (!name && isSelectedChat(candidate)))) {
      const messages = getMessageRoots(conversation)
      const last = messages.at(-1)
      const lastId = last && messageId(last)
      if (last !== lastMessage || lastId !== lastMessageId || messages.length !== lastCount) {
        lastMessage = last
        lastMessageId = lastId
        lastCount = messages.length
        stableSince = Date.now()
      }
      const hasStaleMessages = messages.some((node) => {
        const id = messageId(node)
        return id ? previousIds.has(id) : previousMessages.has(node)
      })
      if (last && !hasStaleMessages && Date.now() - stableSince >= 250) {
        return conversation
      }
    }
    await new Promise((resolve) => window.setTimeout(resolve, 100))
  }
}

function messageId(node: HTMLElement): string | undefined {
  return node.closest("[data-id]")?.getAttribute("data-id") ?? undefined
}

function getMessageRoots(conversation: HTMLElement): HTMLElement[] {
  const roots = [...conversation.querySelectorAll<HTMLElement>(MESSAGE_NODES)].map((node) =>
    node.closest<HTMLElement>(".message-in, .message-out") ??
    node.closest<HTMLElement>("[data-testid='msg-container']") ??
    node.closest<HTMLElement>("[data-id]") ??
    node
  )
  return [...new Set(roots)].filter((node) => conversation.contains(node))
}

function parseMessageNode(node: HTMLElement): UnreadMessage | undefined {
  const metadata = node.closest("[data-pre-plain-text]") ??
    [...node.querySelectorAll("[data-pre-plain-text]")].find((element) => !element.closest(REPLY_PREVIEW))
  const raw = metadata?.getAttribute("data-pre-plain-text") ?? ""
  const match = raw.match(/^\[([^\]]+)]\s*(.+):\s*$/)
  const textScope = metadata ?? node
  const body = [...textScope.querySelectorAll<HTMLElement>(".selectable-text, [data-testid='msg-text']")]
    .find((element) => !element.closest(REPLY_PREVIEW))
  const text = (body?.innerText || body?.textContent || "").replace(/\s+/g, " ").trim()
  const content = text || getAttachmentLabel(node)
  if (!content) return

  return {
    sender: normalizeTitle(match?.[2]) || undefined,
    text: content,
    timestamp: match?.[1],
    parsedAt: match ? parseWhatsAppDate(match[1]) : undefined
  }
}

function getAttachmentLabel(node: HTMLElement): string | undefined {
  if (node.querySelector("[data-icon*='ptt'], [data-testid*='audio']")) return "Voice message"
  if (node.querySelector("[data-icon*='document'], [data-testid*='document']")) return "Document attachment"
  if (node.querySelector("video, [data-testid*='video']")) return "Video attachment"
  if (node.querySelector("[data-testid*='sticker'], img[src^='blob:'], [data-testid*='image']")) return "Image or sticker attachment"
}

function isMessage(message: UnreadMessage | undefined): message is UnreadMessage {
  return message !== undefined
}

function parseWhatsAppDate(timestamp: string): number | undefined {
  const time = timestamp.match(/(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/i)
  const date = timestamp.match(/(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})/)
  if (!time || !date) return undefined

  const [, first, middle, last] = date
  const locale = document.documentElement.lang || navigator.language
  const monthFirst = new Intl.DateTimeFormat(locale).formatToParts(new Date(2000, 10, 22))
    .find((part) => part.type === "month" || part.type === "day")?.type === "month"
  const yearFirst = first.length === 4
  const useMonthFirst = Number(first) <= 12 && (Number(middle) > 12 || monthFirst)
  const month = Number(yearFirst || !useMonthFirst ? middle : first)
  const day = Number(yearFirst ? last : useMonthFirst ? middle : first)
  const year = Number(yearFirst ? first : last) + (!yearFirst && last.length === 2 ? 2000 : 0)
  const meridiem = time[3]?.toUpperCase()
  const hour = meridiem ? Number(time[1]) % 12 + (meridiem === "PM" ? 12 : 0) : Number(time[1])
  const minute = Number(time[2])
  const parsed = new Date(year, month - 1, day, hour, minute)
  if (parsed.getMonth() === month - 1 && parsed.getDate() === day && hour < 24 && minute < 60 &&
    (!meridiem || (Number(time[1]) >= 1 && Number(time[1]) <= 12))) {
    return parsed.getTime()
  }
}

function detectChatKind(conversation: HTMLElement, nodes: HTMLElement[], messages: UnreadMessage[]): UnreadChat["kind"] {
  if (nodes.some((node) => /@g\.us(?:_|$)/i.test(messageId(node) ?? ""))) return "group"
  const senders = new Set(messages.map(({ sender }) => sender?.trim().toLowerCase()).filter(Boolean))
  const participants = conversation.querySelector("header [data-testid='group-participants'], header [title*=', ']")
  const participantTitle = participants?.getAttribute("title")
  const groupHeader = participants && (!participantTitle || participantTitle !== conversationName(conversation))
  return senders.size > 1 || groupHeader ? "group" : "direct"
}
