import type { LocalGenerateRequest } from "~types"

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return

  if (message?.type === "SCANNING_BRIEFER_OPEN_OPTIONS") {
    void chrome.runtime.openOptionsPage().then(() => respond(true), () => respond(false))
    return true
  }

  if (message?.type !== "SCANNING_BRIEFER_GENERATE") return
  if (typeof message.model !== "string" || typeof message.prompt !== "string") return
  if (!message.model || message.model.length > 200 || message.prompt.length > 8500) return

  void generateLocally(message).then((summary) => respond({ summary }))
  return true
})

async function generateLocally({ model, prompt }: LocalGenerateRequest): Promise<string | undefined> {
  try {
    const response = await fetch("http://127.0.0.1:11434/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, prompt, stream: false, options: { temperature: 0.2, num_predict: 80 } }),
      redirect: "error",
      signal: AbortSignal.timeout(25_000)
    })
    if (!response.ok) return
    const data = await response.json()
    if (typeof data.response === "string") return data.response.trim() || undefined
  } catch {
    return undefined
  }
}
