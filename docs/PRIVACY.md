
# BusyWapp privacy policy

BusyWapp processes WhatsApp Web unread conversations for the person using this browser profile. It uses the existing WhatsApp Web session. BusyWapp does not collect credentials, pair a new device, send messages, or access WhatsApp’s internal account storage.

## Data and purpose

| Stage | Data used | Location and lifetime |
| --- | --- | --- |
| Count preview | Loaded chat titles and numeric unread badges identify eligible rows. Only aggregate counts are returned. | WhatsApp tab and extension memory. Preview results are discarded on dismissal or clear. |
| Confirmed scan | Loaded incoming text, participant and conversation labels, displayed timestamps, direction and identity hints, and coarse attachment labels. | Raw capture exists temporarily in the WhatsApp content script and extension service worker for the scan. Media contents, linked pages and quoted reply bodies are excluded. |
| Summary | Selected excerpts, labels, times, coverage estimates, a heuristic priority and a spoken script. | The default keeps one briefing in browser extension session storage. It is replaced by the next full briefing and cleared on browser restart or extension reload, update or disable. |
| Optional retention | The same derived briefing, which can contain verbatim excerpts and identifying details. | One record in browser extension local storage when enabled. Expiration is 1 hour, 24 hours or 7 days. Chrome delivers deletion alarms while available, and reads and startup also check expiration. Physical deletion may be delayed while the browser is closed or asleep. |
| Settings | User preferences, including retention, aliasing, narration and the optional model name. | Extension local storage. Preferences remain until changed or the extension is uninstalled. BusyWapp uses no sync storage. |
| Optional Ollama | Selected text and participant labels after optional aliasing. Metadata checks use the model configuration without message text. | The user’s Ollama daemon on local loopback, only after opt-in, permission and cloud/model checks. The daemon is user-managed and may have its own logs and configuration. |
| Narration | The briefing script. | Browser speech synthesis with an explicit `localService` voice. If no local voice is available, narration stops or is unavailable. Spoken audio can be heard by anyone nearby. |

## Data flow

1. A user action in the extension popup asks the service worker to preview or scan the active WhatsApp Web tab. A full scan requires a separate confirmation and may mark messages as read or send read receipts through WhatsApp.
2. The top-frame isolated content script reads rendered chat information. BusyWapp does not use private WhatsApp APIs, account keys, internal app state, or message databases. The page overlay contains a launcher and its styles.
3. The worker checks the response shape and bounds, optionally replaces detected names, then produces a briefing. In default mode this is an extractive operation within the extension. Optional Ollama sends selected text only to the configured local daemon after preflight checks.
4. The extension popup reads the briefing from the worker. Chrome’s extension storage access controls restrict both storage areas to trusted extension contexts. The popup renders text and can read it aloud using an installed local voice.

BusyWapp has no analytics, advertising, extension crash-reporting integration, external inference, or transcript service. The extension does not log conversation content. WhatsApp Web, the browser, the operating system and the locally installed Ollama process each have their own behavior and privacy controls. BusyWapp cannot attest to arbitrary local software, browser-profile backups or operating-system crash dumps.

## Your controls

- **Clear All Briefing Data** deletes extension briefing records in session and local storage, including the legacy briefing key. It cancels any active scan and stops narration when the open popup receives the deletion. It preserves preferences and WhatsApp storage.
- Changing retention or the name-replacement setting clears the current briefing. Older versions’ saved briefings are removed on upgrade. Legacy AI opt-ins reset to the extractive default.
- Name replacement aliases detected chat titles and participant labels and attempts to replace matching text. Phone numbers, nicknames, locations and other details in the conversation can still identify people.
- Disabling Ollama removes its optional network permission. The extension does not pull models or manage the daemon.

The [project issue tracker](https://github.com/teddexter0/busyWappScanningBriefer/issues) is available for privacy questions. Use synthetic examples for reports.
