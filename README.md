# Scanning Briefer

Scanning Briefer is a Chrome and Edge extension for WhatsApp Web. It reads unread messages from the current chat list and builds a short briefing on your computer.

## Features

- **Summarize Unreads** launcher in WhatsApp Web's left navigation rail
- Defaults to all unread messages, with optional 1 hour, 3 hour, 6 hour, 24 hour, and 7 day windows
- Sender names, key points in conversation order, and message times when available
- An estimated priority and suggested next step for each unread conversation
- Spoken roll-up with offline browser voices and speed control
- The most recent briefing is saved on this device and can be cleared from the popup
- Optional local model through Ollama at `http://127.0.0.1:11434`
- Extractive fallback when Ollama is unavailable
- Coverage notes for chats or messages that couldn't be read

## Install and run

```bash
pnpm install --frozen-lockfile
pnpm build
```

1. Open `chrome://extensions` or `edge://extensions` and turn on Developer mode.
2. Select **Load unpacked** and choose `build/chrome-mv3-prod`. If you already have the extension installed from that folder, select **Reload** on its card.
3. Open or refresh [WhatsApp Web](https://web.whatsapp.com/) and wait for the Chats list to load. Select **Unread** in WhatsApp to bring more unread conversations into the rendered list.
4. Click the speaker icon in WhatsApp's left rail or **Summarize Unreads** in the browser extension popup. The popup also works when the WhatsApp layout has no room for the rail button. To set a time window before scanning, select it in the popup first. The popup shows the last saved briefing.

Use `pnpm typecheck` to check TypeScript and `pnpm dev` for a development build.

## Optional Ollama setup

Briefings use the built-in fallback by default. For generated summaries, install [Ollama](https://ollama.com/download), run `ollama pull llama3.2`, and keep the local server running. Use a downloaded local model. Set `OLLAMA_NO_CLOUD=1` in Ollama to disable cloud features, then turn off **Offline fallback only** in extension settings. If Ollama returns 403, add `chrome-extension://<extension-id>` to its `OLLAMA_ORIGINS` and restart it. Get the extension ID from its card on the browser's extensions page. See the [Ollama configuration guide](https://docs.ollama.com/faq).

**Offline fallback only** in extension settings skips Ollama. Narration requires an offline voice available to the browser.

## Scan coverage

The extension scans the chat rows WhatsApp Web has rendered and opens those with unread counts. Opening a chat may mark its messages as read, even when they're outside the chosen time window. Time filters omit messages whose dates cannot be read. Attachment types can be shown in the summary, while attachment contents and voice-note transcripts require separate processing. If WhatsApp changes its page structure, the scanner may need updated selectors.
