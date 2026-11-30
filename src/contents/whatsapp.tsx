
import type { PlasmoCSConfig } from "plasmo"
import { Volume2 } from "lucide-react"
import { useEffect, useState } from "react"

import cssUrl from "url:~style.css"
import { isExtensionPage, scanParameters } from "~lib/protocol"
import { watchRailSlot, type RailSlot } from "~lib/whatsappRail"
import { scanUnreadChats } from "~lib/whatsappScraper"

export const config: PlasmoCSConfig = { matches: ["https://web.whatsapp.com/*"], all_frames: false }

export function getShadowHostId() {
  return "scanning-briefer"
}

export function getStyle() {
  const style = document.createElement("style")
  const cssPath = new URL(cssUrl, chrome.runtime.getURL("/")).pathname
  void fetch(chrome.runtime.getURL(cssPath))
    .then((response) => response.ok ? response.text() : "")
    .then((css) => { style.textContent = css })
    .catch(() => undefined)
  return style
}

// Registered independently of the React mount and rail detection.
let capture: { id: string; abort: AbortController } | undefined
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const background = chrome.runtime.getManifest().background
  const worker = background && "service_worker" in background ? background.service_worker : undefined
  if (!worker || !isExtensionPage(sender, [worker]) || typeof message?.id !== "string" ||
    !/^[0-9a-f-]{36}$/.test(message.id)) return
  if (message.type === "busyWapp:cancel" && capture && capture.id === message.id) {
    capture.abort.abort()
    return
  }
  if (message.type !== "busyWapp:capture" || capture) return
  const parameters = scanParameters(message)
  if (!parameters) return

  const scan = { id: message.id, abort: new AbortController() }
  capture = scan
  void scanUnreadChats(parameters.window, parameters.mode, scan.abort.signal)
    .then(respond, () => respond({ code: scan.abort.signal.aborted ? "cancelled" : "capture-failed" }))
    .finally(() => { capture = undefined })
  return true
})

export default function WhatsAppBrieferOverlay() {
  const [railSlot, setRailSlot] = useState<RailSlot>()
  useEffect(() => watchRailSlot(setRailSlot), [])
  if (!railSlot) return null
  return (
    <button
      type="button"
      onClick={(event) => {
        if (event.nativeEvent.isTrusted) {
          void chrome.runtime.sendMessage({ type: "busyWapp:open" }).catch(() => undefined)
        }
      }}
      aria-label="Open BusyWapp"
      title="Open BusyWapp"
      style={{ top: railSlot.top, left: railSlot.left }}
      className="fixed z-[999999] grid h-10 w-10 place-items-center rounded-full border border-mint/30 bg-panel text-mint transition hover:border-mint hover:bg-mint/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-mint"
    >
      <Volume2 aria-hidden="true" className="h-5 w-5" />
    </button>
  )
}
