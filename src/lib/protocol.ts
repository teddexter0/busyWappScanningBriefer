
import { isTimeWindow } from "./settings"
import type { ScanData, ScanMode, TimeWindow, UnreadChat, UnreadMessage } from "../types"

export const WHATSAPP_ORIGIN = "https://web.whatsapp.com"
export const MAX_CHATS = 30
export const MAX_MESSAGES = 100
export const MAX_MESSAGE_LENGTH = 1600
export const READ_WARNING = "Opening chats may mark them as read and send read receipts. Continue only if you’re okay with that."

export function isWhatsAppUrl(url?: string): boolean {
  try {
    return new URL(url ?? "").origin === WHATSAPP_ORIGIN
  } catch {
    return false
  }
}

export function isExtensionPage(sender: chrome.runtime.MessageSender, paths: string[]): boolean {
  return sender.id === chrome.runtime.id &&
    (sender.frameId === undefined || sender.frameId === 0) &&
    paths.some((path) => sender.url === chrome.runtime.getURL(path))
}

export function isWhatsAppFrame(sender: chrome.runtime.MessageSender): boolean {
  return sender.id === chrome.runtime.id && sender.frameId === 0 &&
    sender.tab?.id !== undefined && isWhatsAppUrl(sender.url) && isWhatsAppUrl(sender.tab.url)
}

export function scanParameters(value: unknown): { mode: ScanMode; confirmed: boolean; window: TimeWindow } | undefined {
  if (!value || typeof value !== "object") return
  const { mode, confirmed, window } = value as Record<string, unknown>
  if (!isTimeWindow(window)) return
  if (mode === "preview" && confirmed === false) return { mode, confirmed, window }
  if (mode === "full" && confirmed === true) return { mode, confirmed, window }
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0
}

function boundedText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length <= limit
}

function isMessage(message: UnreadMessage) {
  return message && boundedText(message.text, MAX_MESSAGE_LENGTH) && message.text.length > 0 &&
    (message.sender === undefined || boundedText(message.sender, 160)) &&
    (message.timestamp === undefined || boundedText(message.timestamp, 100)) &&
    (message.parsedAt === undefined || Number.isFinite(message.parsedAt))
}

function isChat(chat: UnreadChat) {
  return chat && boundedText(chat.id, 80) && boundedText(chat.name, 160) &&
    (chat.kind === "direct" || chat.kind === "group") &&
    Array.isArray(chat.messages) && chat.messages.length > 0 && chat.messages.length <= MAX_MESSAGES &&
    chat.unreadCount === chat.messages.length && chat.messages.every(isMessage) &&
    (chat.lastTimestamp === undefined || boundedText(chat.lastTimestamp, 100))
}

export function isScanData(value: unknown, mode: ScanMode): value is ScanData {
  if (!value || typeof value !== "object") return false
  const { chats, coverage } = value as ScanData
  return Boolean(coverage) && [
    coverage.visibleUnreadChats, coverage.visibleUnreadCount, coverage.skippedChats,
    coverage.uncapturedMessages, coverage.undatedMessages
  ].every(isCount) && Array.isArray(chats) &&
    (mode === "preview" ? chats.length === 0 : chats.length <= MAX_CHATS && chats.every(isChat))
}
