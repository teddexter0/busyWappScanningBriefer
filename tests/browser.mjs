
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"

const executable = [
  process.env.BROWSER_BIN,
  ...(process.platform === "win32" ? ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"] : []),
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
].find((path) => path && existsSync(path))
if (!executable) throw new Error("Set BROWSER_BIN to Chrome or Chromium (version 127+).")
const extension = resolve("build/chrome-mv3-prod")
const viaEdge = process.platform === "win32" && /msedge\.exe$/i.test(executable)
let socket
const fixture = readFileSync(new URL("whatsapp-fixture.html", import.meta.url))
const profile = mkdtempSync(resolve(tmpdir(), "busywapp-test-"))
const browser = spawn(executable, [
  "--headless=new",
  ...(viaEdge ? ["--remote-debugging-port=0", "--load-extension=" + extension,
    "--enable-features=NetworkServiceInProcess"] :
    ["--remote-debugging-pipe", "--enable-unsafe-extension-debugging"]),
  "--user-data-dir=" + profile, "--no-first-run", "--disable-background-networking",
  "--disable-component-update", "--disable-default-apps", "--no-proxy-server",
  "--disable-crash-reporter", "--disable-gpu",
  "--host-resolver-rules=MAP * ~NOTFOUND", "about:blank"
], { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], windowsHide: true })
let stderr = ""
browser.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-3000) })
let browserFailure
browser.on("error", (error) => { browserFailure = error })
browser.stdio[3].on("error", (error) => { browserFailure = error })
const pending = new Map()
const events = []
let id = 0
let buffer = ""

function cdp(method, params = {}, sessionId) {
  if (browserFailure) return Promise.reject(browserFailure)
  const message = { id: ++id, method, params, sessionId }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(message.id)
      reject(new Error("CDP timed out: " + method + (params.url ? " " + params.url : "") + "\n" +
        events.slice(-8).map(({ method }) => method).join(", ") + "\n" + stderr))
    }, 15_000)
    pending.set(message.id, (reply) => {
      clearTimeout(timer)
      if (reply.error) reject(new Error(method + ": " + reply.error.message))
      else resolve(reply.result)
    })
    if (socket) socket.send(JSON.stringify(message))
    else browser.stdio[3].write(JSON.stringify(message) + "\0")
  })
}

const requests = []
const intercepts = []
const origin = "https://web.whatsapp.com/"
function receive(chunk) {
  buffer += chunk
  for (let end = buffer.indexOf("\0"); end !== -1; end = buffer.indexOf("\0")) {
    const message = JSON.parse(buffer.slice(0, end))
    buffer = buffer.slice(end + 1)
    if (message.id) {
      pending.get(message.id)?.(message)
      pending.delete(message.id)
      continue
    }
    events.push(message)
    if (message.method === "Network.requestWillBeSent") requests.push(message.params.request)
    if (message.method === "Fetch.requestPaused") {
      const { requestId, request, resourceType } = message.params
      if (request.url === origin && resourceType === "Document") {
        intercepts.push(cdp("Fetch.fulfillRequest", {
          requestId, responseCode: 200, body: fixture.toString("base64"),
          responseHeaders: [{ name: "Content-Type", value: "text/html; charset=utf-8" }]
        }, message.sessionId))
      } else if (/^https?:/.test(request.url)) {
        intercepts.push(cdp("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }, message.sessionId))
      } else {
        intercepts.push(cdp("Fetch.continueRequest", { requestId }, message.sessionId))
      }
    }
  }
}
browser.stdio[4].setEncoding("utf8").on("data", receive)

async function attach(targetId) {
  return (await cdp("Target.attachToTarget", { targetId, flatten: true })).sessionId
}

async function evaluate(session, expression, contextId) {
  const { result, exceptionDetails } = await cdp("Runtime.evaluate", {
    expression, contextId, returnByValue: true, awaitPromise: true
  }, session)
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
  return result.value
}

async function until(check, description) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await check()
    if (result) return result
    await delay(100)
  }
  throw new Error("Timed out waiting for " + description)
}

async function click(session, label) {
  assert.equal(await evaluate(session, '(() => { const button = [...document.querySelectorAll("button")].find((item) => item.textContent.trim() === ' +
    JSON.stringify(label) + '); if (!button || button.disabled) return false; button.click(); return true })()'), true, label)
}

try {
  if (viaEdge) {
    const portFile = resolve(profile, "DevToolsActivePort")
    await until(() => existsSync(portFile), "Edge DevTools listener")
    const [port, path] = readFileSync(portFile, "utf8").trim().split(/\r?\n/)
    socket = new WebSocket("ws://127.0.0.1:" + port + path)
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true })
      socket.addEventListener("error", reject, { once: true })
    })
    socket.addEventListener("message", (event) => receive(event.data + "\0"))
  }
  const { product } = await cdp("Browser.getVersion")
  let extensionId
  if (viaEdge) {
    const { targetId } = await cdp("Target.createTarget", { url: "chrome://extensions/" })
    const manager = await attach(targetId)
    extensionId = await until(() => evaluate(manager, `new Promise(resolve => {
      if (!globalThis.chrome?.developerPrivate) return resolve()
      chrome.developerPrivate.getExtensionsInfo({}, entries => resolve(entries.find(e => e.name === "BusyWapp")?.id))
    })`), "unpacked BusyWapp")
    await cdp("Target.closeTarget", { targetId })
  } else {
    extensionId = (await cdp("Extensions.loadUnpacked", { path: extension })).id
  }
  const base = "chrome-extension://" + extensionId + "/"

  const waTarget = (await cdp("Target.createTarget", { url: "about:blank" })).targetId
  const wa = await attach(waTarget)
  await cdp("Network.enable", {}, wa)
  await cdp("Runtime.enable", {}, wa)
  await cdp("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] }, wa)
  await cdp("Page.navigate", { url: origin }, wa)
  await until(() => evaluate(wa, "window.fixtureClicks === 0"), "synthetic WhatsApp fixture")

  const popupTarget = (await cdp("Target.createTarget", { url: "about:blank", background: true })).targetId
  const popup = await attach(popupTarget)
  await cdp("Network.enable", {}, popup)
  await cdp("Target.activateTarget", { targetId: waTarget })
  await cdp("Page.navigate", { url: base + "popup.html" }, popup)
  await until(() => evaluate(popup, '[...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Preview counts" && !b.disabled)'), "popup settings")

  const workerTarget = await until(async () => (await cdp("Target.getTargets")).targetInfos
    .find((target) => target.type === "service_worker" && target.url.startsWith(base)), "extension service worker")
  const worker = await attach(workerTarget.targetId)
  await cdp("Network.enable", {}, worker)

  const isolated = await until(() => events.find((event) => event.sessionId === wa &&
    event.method === "Runtime.executionContextCreated" && event.params.context.origin === base.slice(0, -1))?.params.context.id, "extension isolated world")
  assert.equal(await evaluate(wa, 'chrome.runtime.sendMessage({type:"busyWapp:read"}).then(value => value === undefined, () => true)', isolated), true)
  assert.equal(await evaluate(wa, 'chrome.storage.local.get(null).then(() => "allowed", () => "denied")', isolated), "denied")

  await click(popup, "Preview counts")
  await until(() => evaluate(popup, 'document.body.innerText.includes("9 indicated unread across 5 loaded chats")'), "count preview")
  assert.equal(await evaluate(wa, "window.fixtureClicks"), 0)

  await click(popup, "Summarize unreads")
  assert.match(await evaluate(popup, "document.body.innerText"), /may mark them as read and send read receipts/)
  assert.equal(await evaluate(wa, "window.fixtureClicks"), 0)
  await click(popup, "Cancel")
  const refused = await evaluate(popup, 'chrome.runtime.sendMessage({type:"busyWapp:scan", mode:"full", confirmed:false, window:"all"})')
  assert.equal(refused.ok, false)
  assert.equal(await evaluate(wa, "window.fixtureClicks"), 0)

  await evaluate(popup, 'chrome.runtime.sendMessage({type:"busyWapp:setSettings", settings:{timeWindow:"1h", narrationEnabled:false}})')
  await until(() => evaluate(popup, 'document.querySelector("select").value === "1h"'), "1-hour selection")
  await click(popup, "Summarize unreads")
  await click(popup, "Open chats and scan")
  await until(() => evaluate(popup, '!!document.querySelector("[aria-label=\'Last briefing\']")'), "confirmed briefing")
  const rendered = await evaluate(popup, "document.body.innerText")
  assert.match(rendered, /4 messages captured across 3 chats/)
  assert.match(rendered, /First synthetic direct/)
  assert.match(rendered, /Second synthetic direct/)
  assert.match(rendered, /Synthetic Ada and Synthetic Lin/)
  assert.match(rendered, /Chats skipped or unable to verify: 2/)
  assert.match(rendered, /Unread messages that couldn't be captured: 3/)
  assert.match(rendered, /timestamps couldn't be read: 1/)
  assert.doesNotMatch(rendered, /OLD_MESSAGE|UNDATED_MESSAGE|QUOTED_MESSAGE|SCRIPT_CANARY/)
  assert.equal(await evaluate(wa, "window.fixtureClicks"), 3)
  assert.equal(await evaluate(wa, "window.outboundMessages"), 0)
  assert.equal(await evaluate(popup, '!!document.querySelector("[src*=\\"untrusted.invalid\\"]")'), false)
  assert.equal(await evaluate(wa, 'document.querySelector("#scanning-briefer")?.shadowRoot?.textContent.includes("First synthetic direct") ?? false'), false)

  const snapshot = await evaluate(worker, 'Promise.all([chrome.storage.local.get(null), chrome.storage.session.get(null)])')
  assert.equal(snapshot[0]["scanningBriefer.briefing"], undefined)
  assert.equal(snapshot[1]["scanningBriefer.briefing"].briefing.summaries.length, 3)
  assert.doesNotMatch(JSON.stringify(snapshot), /OLD_MESSAGE|UNDATED_MESSAGE|QUOTED_MESSAGE|SCRIPT_CANARY|"messages":/)
  await click(popup, "Clear All Briefing Data")
  await until(() => evaluate(popup, 'document.body.innerText.includes("All briefing data cleared")'), "clear confirmation")
  const cleared = await evaluate(worker, 'Promise.all([chrome.storage.local.get(null), chrome.storage.session.get(null)])')
  assert.equal(cleared[0]["scanningBriefer.briefing"], undefined)
  assert.equal(cleared[1]["scanningBriefer.briefing"], undefined)
  assert.equal(await evaluate(wa, 'localStorage.getItem("fixture-whatsapp-storage")'), "untouched")

  await Promise.all(intercepts)
  const external = requests.filter(({ url }) => /^https?:/.test(url) && url !== origin)
  assert.deepEqual(external.map(({ url }) => url), [], "No HTTP requests from fixture, popup or worker after fixture navigation")
  assert.ok(requests.some(({ url }) => url === origin), "Fixture navigation was observed")
  console.log(product + ": preview, consent, group/direct identity, coverage, untrusted text, storage, and zero external or Ollama requests passed.")
} finally {
  if (browser.exitCode === null && !browserFailure) {
    await Promise.race([cdp("Browser.close").catch(() => undefined), delay(1000)])
  }
  socket?.close()
  browser.kill()
  await delay(500)
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 })
}
