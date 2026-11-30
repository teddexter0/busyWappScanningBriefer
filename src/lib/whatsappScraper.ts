import { MAX_CHATS, MAX_MESSAGES, MAX_MESSAGE_LENGTH } from "./protocol"
import { getWindowMs } from "./settings"
import type { ScanCoverage, ScanData, ScanMode, TimeWindow, UnreadChat, UnreadMessage } from "../types"

type CandidateChat = {
  element: HTMLElement
  title: HTMLElement
  name: string
  unreadCount: number
  chatKey?: string
  ambiguous: boolean
}

const CHAT_ROWS = '[role="row"], [role="listitem"], [data-testid="cell-frame-container"]'
const MESSAGE_NODES = ".message-in, .message-out, [data-pre-plain-text], [data-testid='msg-container']"
const CONVERSATION = "#main, [data-testid='conversation-panel-wrapper']"
const CONVERSATION_HEADER = "header, [role='banner'], [data-testid='conversation-header'], [data-testid='conversation-panel-header']"
const REPLY_PREVIEW = "[data-testid='quoted-message'], [data-testid='quoted-message-container'], [data-testid='reply-preview']"
const UNREAD_BADGE = '[aria-label*="unread" i], [data-icon="unread-count"], [data-testid="icon-unread-count"], [data-testid="unread-count"]'
const CHAT_LOAD_TIMEOUT_MS = 5000

export async function scanUnreadChats(window: TimeWindow, mode: ScanMode, signal: AbortSignal): Promise<ScanData | { code: "not-ready" }> {
  const sidebar = document.querySelector<HTMLElement>("#pane-side, [aria-label='Chat list']")
  if (!sidebar) return { code: "not-ready" }
  const candidates = findUnreadChatCandidates(sidebar)
  const chats: UnreadChat[] = []
  const coverage: ScanCoverage = {
    visibleUnreadChats: candidates.length,
    visibleUnreadCount: candidates.reduce((total, candidate) => total + candidate.unreadCount, 0),
    skippedChats: 0, uncapturedMessages: 0, undatedMessages: 0
  }
  if (mode === "preview") return { chats, coverage }

  const now = Date.now()
  const minTime = now - getWindowMs(window)
  const deadline = now + 25_000
  for (const [index, candidate] of candidates.entries()) {
    signal.throwIfAborted()
    if (index >= MAX_CHATS || Date.now() >= deadline || !candidate.element.isConnected ||
      !candidate.element.contains(candidate.title) || getChatTitle(candidate.element)?.node !== candidate.title ||
      getChatTitle(candidate.element)?.name !== candidate.name || rowChatKey(candidate.element) !== candidate.chatKey ||
      getUnreadCount(candidate.element) !== candidate.unreadCount ||
      (candidate.ambiguous && !candidate.chatKey)) {
      coverage.skippedChats++
      coverage.uncapturedMessages += candidate.unreadCount
      continue
    }

    const conversation = await openConversation(candidate, signal, deadline)
    if (!conversation) {
      coverage.skippedChats++
      coverage.uncapturedMessages += candidate.unreadCount
      continue
    }

    const incoming = getMessageRoots(conversation).filter((node) =>
      !node.closest(".message-out") && (node.matches(".message-in") || messageId(node)?.startsWith("false_")))
    const unreadNodes = incoming.slice(-Math.min(candidate.unreadCount, MAX_MESSAGES))
    const unread = unreadNodes.map(parseMessageNode).filter(isMessage)
    coverage.uncapturedMessages += candidate.unreadCount - unread.length

    const messages = unread.filter((message) => {
      if (window === "all") return true
      if (message.parsedAt !== undefined) return message.parsedAt >= minTime && message.parsedAt <= now + 60_000
      coverage.undatedMessages++
      return false
    })
    if (!messages.length) continue

    chats.push({
      id: "chat-" + (index + 1),
      name: candidate.name,
      kind: detectChatKind(conversation, unreadNodes, unread),
      unreadCount: messages.length,
      lastTimestamp: messages.at(-1)?.timestamp,
      messages
    })
  }
  return { chats, coverage }
}

function findUnreadChatCandidates(sidebar: HTMLElement): CandidateChat[] {
  const rows = [...sidebar.querySelectorAll<HTMLElement>(CHAT_ROWS)].filter((row) =>
    !row.parentElement?.closest(CHAT_ROWS)?.closest("#pane-side, [aria-label='Chat list']") &&
    row.getClientRects().length > 0 && getComputedStyle(row).visibility === "visible")
  const titles = rows.map((element) => ({ element, title: getChatTitle(element) }))
  const frequencies = new Map<string, number>()
  for (const { title } of titles) {
    if (title) frequencies.set(title.name, (frequencies.get(title.name) ?? 0) + 1)
  }
  return titles.flatMap(({ element, title }) => {
    const unreadCount = getUnreadCount(element)
    return title && unreadCount ? [{
      element, title: title.node, name: title.name, unreadCount,
      chatKey: rowChatKey(element), ambiguous: (frequencies.get(title.name) ?? 0) > 1
    }] : []
  })
}

function getUnreadCount(row: HTMLElement): number {
  const badge = row.querySelector<HTMLElement>(UNREAD_BADGE)
  const label = badge?.getAttribute("aria-label") ?? ""
  const count = Number(label.match(/^\s*([0-9]+)\s+unread\b/i)?.[1] ??
    badge?.textContent?.trim().match(/^[0-9]+$/)?.[0])
  return Number.isSafeInteger(count) && count > 0 && count <= 100_000 ? count : 0
}

function rowChatKey(row: HTMLElement): string | undefined {
  const key = row.getAttribute("data-id") ?? row.getAttribute("data-chat-id")
  return key?.match(/^[\w.-]+@(?:c\.us|s\.whatsapp\.net|lid|g\.us)$/i)?.[0]
}

function getChatTitle(row: HTMLElement): { node: HTMLElement; name: string } | undefined {
  const node = row.querySelector<HTMLElement>('[data-testid="cell-frame-title"] [title], [data-testid="cell-frame-title"][title]') ??
    row.querySelector<HTMLElement>('span[title], [dir="auto"][title]')
  const name = normalizeTitle(node?.getAttribute("title"))
  if (node && name && !node.closest("a[href], button, [contenteditable]")) return { node, name }
}

function normalizeTitle(value: string | null | undefined): string {
  return (value ?? "").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim().slice(0, 160)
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

function matchesIdentity(candidate: CandidateChat, messages: HTMLElement[]): boolean {
  if (!candidate.chatKey) return !candidate.ambiguous
  const keys = messages.map((node) => messageId(node)?.match(/^(?:true|false)_([^_]+)_/)?.[1]).filter(Boolean)
  if (!keys.length) return !candidate.ambiguous
  return keys.every((key) => key === candidate.chatKey)
}

async function openConversation(candidate: CandidateChat, signal: AbortSignal, scanDeadline: number): Promise<HTMLElement | undefined> {
  const before = document.querySelector<HTMLElement>(CONVERSATION)
  const previousMessages = new Map((before ? getMessageRoots(before) : []).map((node) => [node, messageId(node)]))
  const previousIds = new Set(previousMessages.values())
  const previousName = before && conversationName(before)
  if (before && previousName === candidate.name && isSelectedChat(candidate) && previousMessages.size &&
    matchesIdentity(candidate, [...previousMessages.keys()])) return before

  // WhatsApp chat rows can listen on mouse down as well as click.
  for (const type of ["mousedown", "mouseup"]) {
    candidate.title.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0 }))
  }
  candidate.title.click()
  const deadline = Math.min(scanDeadline, Date.now() + CHAT_LOAD_TIMEOUT_MS)
  let lastMessage: HTMLElement | undefined
  let lastMessageId: string | undefined
  let lastCount = 0
  let stableSince = Date.now()

  while (Date.now() < deadline) {
    signal.throwIfAborted()
    const conversation = document.querySelector<HTMLElement>(CONVERSATION)
    const name = conversation && conversationName(conversation)
    if (conversation && name === candidate.name) {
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
      if (last && !hasStaleMessages && matchesIdentity(candidate, messages) && Date.now() - stableSince >= 250) {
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
  const text = body ? messageText(body) : ""
  const content = text || getAttachmentLabel(node)
  if (!content) return

  return {
    sender: normalizeTitle(match?.[2]) || undefined,
    text: content,
    timestamp: match?.[1].slice(0, 100),
    parsedAt: match ? parseWhatsAppDate(match[1]) : undefined
  }
}

function messageText(body: HTMLElement): string {
  // Walk text only. Ignore markup with side effects and quoted reply bodies.
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => node.parentElement?.closest(
      REPLY_PREVIEW + ", script, style, template, iframe, object, svg, [hidden], [aria-hidden='true']"
    ) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  })
  let content = ""
  while (walker.nextNode() && content.length < MAX_MESSAGE_LENGTH) {
    content += (walker.currentNode.textContent ?? "").slice(0, MAX_MESSAGE_LENGTH - content.length)
  }
  return content.replace(/\s+/g, " ").trim()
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
  let format: Intl.DateTimeFormat
  try {
    format = new Intl.DateTimeFormat(locale)
  } catch {
    return undefined
  }
  const monthFirst = format.formatToParts(new Date(2000, 10, 22))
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
