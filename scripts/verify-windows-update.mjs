/* eslint @typescript-eslint/explicit-function-return-type: "off" -- Node.js acceptance script in plain JavaScript. */
// npm run build first. Optional --build-only creates the two Windows installers.
import { createHash, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createReadStream } from 'node:fs'
import { access, copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import builder from 'electron-builder'
import yaml from 'js-yaml'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../', import.meta.url))
const readJSON = async (file) => JSON.parse(await readFile(file, 'utf8'))
const version = (await readJSON(join(root, 'package.json'))).version
const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
if (!parts) throw new Error('Expected an x.y.z baseline version')
const next = parts[1] + '.' + parts[2] + '.' + (Number(parts[3]) + 1)
const buildOnly = process.argv.includes('--build-only')
if (!buildOnly && process.platform !== 'win32')
  throw new Error('Installation verification requires Windows. Use --build-only to cross-build.')
const output = join(root, 'dist', 'windows-local')
await mkdir(output, { recursive: true })
const run = await mkdtemp(join(output, 'run-'))
const name = 'ResumeCraft-WinTest-' + randomUUID().slice(0, 8)
const feed = join(run, 'feed')
await mkdir(feed)
const baseConfig = yaml.load(await readFile(join(root, 'electron-builder.yml'), 'utf8'))

async function pack(v, directory) {
  const installer = 'resumecraft-local-' + v + '-x64.exe'
  const config = {
    ...baseConfig,
    appId: 'local.' + name.toLowerCase(),
    productName: name,
    directories: { ...baseConfig.directories, output: join(run, directory) },
    extraMetadata: { version: v, productName: name, name: name.toLowerCase() },
    win: { ...baseConfig.win, executableName: name },
    nsis: {
      ...baseConfig.nsis,
      shortcutName: name,
      uninstallDisplayName: name,
      createDesktopShortcut: false,
      perMachine: false,
      allowElevation: false,
      runAfterFinish: false,
      artifactName: installer
    },
    publish: { provider: 'generic', url: 'http://127.0.0.1:8964/' }
  }
  await builder.build({
    projectDir: root,
    config,
    publish: 'never',
    targets: builder.Platform.WINDOWS.createTarget('nsis', builder.Arch.x64)
  })
  const file = join(run, directory, installer)
  const manifest = yaml.load(await readFile(join(run, directory, 'latest.yml'), 'utf8'))
  const hash = createHash('sha512')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  assert.equal(manifest.version, v)
  assert.equal(manifest.files[0].url, installer)
  assert.equal(manifest.files[0].sha512, hash.digest('base64'))
  return { file, installer }
}

const baseline = await pack(version, 'baseline')
const updated = await pack(next, 'updated')
for (const file of ['latest.yml', updated.installer, updated.installer + '.blockmap']) {
  await copyFile(join(run, 'updated', file), join(feed, file))
}
await copyFile(baseline.file + '.blockmap', join(feed, baseline.installer + '.blockmap'))
console.log('Verified both installer manifests and SHA-512 hashes:', run)
if (buildOnly) process.exit(0)

async function waitFor(check, description) {
  const deadline = Date.now() + 180_000
  while (Date.now() < deadline) {
    if (await check()) return
    await delay(500)
  }
  throw new Error('Timed out: ' + description)
}
const probe = createServer()
probe.listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = probe.address().port
await new Promise((done) => probe.close(done))
const feedURL = 'http://127.0.0.1:' + port + '/'
const server = spawn(
  process.execPath,
  [join(root, 'scripts/update-server.mjs'), feed, String(port)],
  { stdio: 'inherit' }
)
try {
  await waitFor(async () => {
    if (server.exitCode !== null) throw new Error('Local update server exited')
    try {
      const res = await fetch(feedURL + 'latest.yml')
      return res.ok && yaml.load(await res.text()).version === next
    } catch {
      return false
    }
  }, 'local update feed')

  const installDir = join(await mkdtemp(join(tmpdir(), 'ResumeCraftWinTest-')), 'app')
  const setup = spawn(baseline.file, ['/S', '/D=' + installDir], {
    stdio: 'inherit',
    windowsVerbatimArguments: true
  })
  const [exitCode] = await once(setup, 'exit')
  assert.equal(exitCode, 0, 'Baseline NSIS install failed')
  const exe = join(installDir, name + '.exe')
  await access(exe)

  const profile = join(process.env.APPDATA, name)
  await mkdir(profile, { recursive: true })
  const marker = 'ResumeCraft Windows upgrade ' + randomUUID()
  const draft = {
    version: 1,
    title: marker,
    markdown: '# ' + marker,
    theme: 'classic',
    fontSize: 15,
    lineHeight: 1.5
  }
  await writeFile(join(profile, 'draft.json'), JSON.stringify(draft))
  const logfile = join(profile, 'updater.log')
  const libraryFile = join(profile, 'library.json')
  function launch() {
    const child = spawn(exe, [], {
      stdio: 'ignore',
      detached: true,
      env: { ...process.env, RESUME_UPDATE_URL: feedURL, RESUME_UPDATE_AUTO: '1' }
    })
    child.unref()
    return child
  }

  // First let the installed old app open and persist the fixture without updating.
  await copyFile(join(run, 'baseline', 'latest.yml'), join(feed, 'latest.yml'))
  const oldApp = launch()
  await waitFor(async () => {
    const log = await readFile(logfile, 'utf8').catch(() => '')
    const saved = await readJSON(libraryFile).catch(() => null)
    return (
      log.includes('服务器版本 ' + version) &&
      saved?.entries.some(({ document }) => document.title === marker)
    )
  }, 'baseline startup and draft persistence')
  const baselineLibrary = await readJSON(libraryFile)
  const close = spawn('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    'if (-not (Get-Process -Id ' + oldApp.pid + ').CloseMainWindow()) { exit 1 }'
  ])
  const [closed] = await once(close, 'exit')
  assert.equal(closed, 0, 'Could not request a normal application close')
  await waitFor(async () => oldApp.exitCode !== null, 'normal baseline shutdown')

  await copyFile(join(run, 'updated', 'latest.yml'), join(feed, 'latest.yml'))
  launch()
  await waitFor(async () => {
    const log = await readFile(logfile, 'utf8').catch(() => '')
    return log.includes('当前版本 ' + next) && log.includes('服务器版本 ' + next)
  }, 'updated application launch; inspect ' + logfile)
  assert.deepEqual(
    await readJSON(libraryFile),
    baselineLibrary,
    'Stored resume changed during upgrade'
  )
  const result = {
    baseline: version,
    upgraded: next,
    platform: process.platform,
    installer: baseline.file,
    logfile,
    preservedTestResume: true
  }
  await writeFile(join(run, 'verified.json'), JSON.stringify(result, null, 2))
  console.log('Verified Windows upgrade and stored resume:', result)
} finally {
  server.kill()
}
