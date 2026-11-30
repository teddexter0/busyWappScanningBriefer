
const assert = require("node:assert/strict")
const { readFileSync, readdirSync } = require("node:fs")
const { join } = require("node:path")
const { test } = require("node:test")
const root = "build/chrome-mv3-prod"
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"))

test("production manifest restricts permissions, resources and script/connect policies", () => {
  const wa = "https://web.whatsapp.com/*"
  assert.equal(manifest.manifest_version, 3)
  assert.deepEqual([...manifest.permissions].sort(), ["alarms", "storage"])
  assert.deepEqual(manifest.host_permissions, [wa])
  assert.deepEqual(manifest.optional_host_permissions, ["http://127.0.0.1:11434/*"])
  assert.equal(manifest.externally_connectable, undefined)
  assert.equal(manifest.optional_permissions, undefined)
  assert.equal(manifest.content_scripts.length, 1)
  assert.deepEqual(manifest.content_scripts[0].matches, [wa])
  assert.equal(manifest.content_scripts[0].all_frames, false)
  assert.notEqual(manifest.content_scripts[0].world, "MAIN")
  for (const resource of manifest.web_accessible_resources ?? []) {
    assert.deepEqual(resource.matches, [wa])
    assert.equal(resource.extension_ids, undefined)
    assert.ok(resource.resources.every((path) => /^style[.\w-]+\.css$/.test(path)))
  }
  const csp = manifest.content_security_policy.extension_pages
  assert.match(csp, /script-src 'self';/)
  assert.match(csp, /connect-src http:\/\/127\.0\.0\.1:11434;/)
  assert.match(csp, /frame-ancestors 'none'/)
  assert.doesNotMatch(csp, /unsafe|https:/)
  const shippedFiles = readdirSync(root, { recursive: true })
  assert.ok(shippedFiles.every((path) => !/\.map$|\.env$|node_modules/.test(path)))
})
