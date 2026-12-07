import { app, dialog } from 'electron'
import { autoUpdater } from 'electron-updater'
import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

// 自动更新（generic provider + 本地静态文件服务器）：
// 只在打包后的应用内启用，开发环境跳过。
// 更新源可用 RESUME_UPDATE_URL 覆盖，便于同一份包指向不同服务器验证。
const FEED_URL = process.env.RESUME_UPDATE_URL || 'http://127.0.0.1:8964/'
const CHECK_INTERVAL_MS = 10 * 60 * 1000

/**
 * 事件全部写入 userData/updater.log。
 * 升级 / 降级是否生效，以日志和应用实际版本为准，不依赖界面表现。
 */
export function startAutoUpdate(userData: string): void {
  const logFile = join(userData, 'updater.log')
  const log = (message: string): void => {
    const line = `[${new Date().toISOString()}] ${message}\n`
    console.log(`[updater] ${message}`)
    void mkdir(userData, { recursive: true })
      .then(() => appendFile(logFile, line, 'utf8'))
      .catch(() => undefined)
  }

  if (!app.isPackaged) {
    log(`开发环境，跳过自动更新（当前版本 ${app.getVersion()}）`)
    return
  }

  // allowDowngrade：服务器把版本清单指回旧版时允许降级，用于验证“回退”链路。
  autoUpdater.allowDowngrade = true
  autoUpdater.autoDownload = true
  autoUpdater.setFeedURL({ provider: 'generic', url: FEED_URL })
  log(`自动更新已启用：feed=${FEED_URL}，当前版本 ${app.getVersion()}`)

  autoUpdater.on('checking-for-update', () => log('正在检查更新'))
  autoUpdater.on('update-available', (info) => log(`发现新版本 ${info.version}，开始下载`))
  autoUpdater.on('update-not-available', (info) =>
    log(`已是最新版本（服务器版本 ${info.version}）`)
  )
  autoUpdater.on('download-progress', (progress) =>
    log(
      `下载进度 ${progress.percent.toFixed(1)}%（${progress.transferred}/${progress.total} 字节）`
    )
  )
  autoUpdater.on('error', (error) => log(`更新出错：${error.message}`))
  autoUpdater.on('update-downloaded', (info) => {
    log(`新版本 ${info.version} 下载完成`)
    // RESUME_UPDATE_AUTO=1：跳过对话框直接静默安装并重启（自动化验证用）。
    if (process.env.RESUME_UPDATE_AUTO === '1') {
      setTimeout(() => autoUpdater.quitAndInstall(true, true), 1000)
      return
    }
    void dialog
      .showMessageBox({
        type: 'info',
        title: '更新已就绪',
        message: `新版本 ${info.version} 已下载完成`,
        detail: '重启应用以完成安装。当前内容会先保存再退出。',
        buttons: ['重启安装', '稍后'],
        defaultId: 0,
        cancelId: 1
      })
      .then((choice) => {
        if (choice.response === 0) autoUpdater.quitAndInstall(true, true)
        else log('用户选择稍后，退出时自动安装')
      })
  })

  void autoUpdater.checkForUpdates().catch(() => undefined)
  setInterval(
    () => void autoUpdater.checkForUpdates().catch(() => undefined),
    CHECK_INTERVAL_MS
  )
}
