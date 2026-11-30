
# BusyWapp

BusyWapp is a Chrome and Edge extension for briefing unread direct and group conversations in WhatsApp Web. The default is an on-device extractive summary and browser-session storage. Narration uses an installed voice reported as local by the browser.

## Install from source

Use Node 22, pnpm 10 and Chromium 127 or later.

```sh
pnpm install --frozen-lockfile
pnpm build
```

Open the browser’s Extensions page, enable developer mode and load `build/chrome-mv3-prod` as an unpacked extension. Refresh WhatsApp Web after loading or reloading BusyWapp.

## Use

- Click the extension icon or the BusyWapp speaker in the WhatsApp rail when there is room for it. Briefings and audio controls live in the extension popup.
- **Preview counts** shows numeric unread badges in the loaded chat list. It opens no chats and has no time-window filter.
- **Summarize unreads** shows a read-receipt warning. Confirm **Open chats and scan** to start a full scan. Set the time window beforehand. Keep the WhatsApp tab open and avoid switching its chats during capture.
- Coverage lists badge counts, captured messages, skipped chats, missing messages and timestamps that could not be read. The WhatsApp **Unread** filter may help bring additional rows into the loaded list before scanning.
- Change retention, name replacement and voice in Settings. **Clear All Briefing Data** is available in both surfaces.

## Optional Ollama

Download a trusted local GGUF model in Ollama before handling WhatsApp content. Set `OLLAMA_NO_CLOUD=1` in the environment of the **Ollama server**, then fully restart the daemon. Ollama also supports `"disable_ollama_cloud": true` in its server settings. Verify the daemon reports cloud disabled and keep it bound to loopback. For additional assurance, block outbound traffic from the daemon after downloading the model and avoid debug request logging.

Enter the model name in BusyWapp Settings, enable local Ollama and grant optional loopback access. BusyWapp uses a fixed endpoint at `http://127.0.0.1:11434`. The daemon must expose the cloud-status endpoint and confirm a downloaded completion-capable GGUF model. Extractive mode covers failures, unsupported server versions and timeouts. See the [privacy policy](docs/PRIVACY.md) and [threat model](docs/SECURITY.md) for the trust assumptions.

## Verification

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm test:manifest
pnpm test:browser
pnpm audit:deps
```

Set `BROWSER_BIN` if Chrome or Chromium is installed in a different location. The browser test loads the production extension into a temporary profile and intercepts WhatsApp Web with an entirely synthetic fixture. It observes network activity from the fixture, popup and extension worker. The browser test uses Microsoft Edge with a temporary debugging listener on Windows, and the DevTools pipe with `Extensions.loadUnpacked` on other platforms. Dependency vulnerability checks require access to npm’s advisory service.

- [Privacy policy and data flow](docs/PRIVACY.md)
- [Threat model and verification scope](docs/SECURITY.md)
- [Architecture alternatives](docs/ARCHITECTURES.md)
