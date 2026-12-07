// 本地更新源：零依赖静态文件服务器，支持 Range 请求（差分更新需要）。
// 用法：node scripts/update-server.mjs [目录] [端口]
// 默认目录 update-feed/，默认端口 8964。
import { createReadStream, statSync, existsSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { createServer } from 'node:http'

const root = resolve(process.argv[2] || 'update-feed')
const port = Number(process.argv[3]) || 8964

const TYPES = {
  '.yml': 'text/plain; charset=utf-8',
  '.yaml': 'text/plain; charset=utf-8',
  '.zip': 'application/octet-stream',
  '.blockmap': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8'
}

createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  // 防目录穿越：拼接后必须仍落在 root 内。
  const filePath = normalize(join(root, urlPath))
  if (!filePath.startsWith(root) || !existsSync(filePath) || !statSync(filePath).isFile()) {
    res.writeHead(404).end('not found')
    console.log(`${req.method} ${urlPath} -> 404`)
    return
  }
  const size = statSync(filePath).size
  const range = req.headers.range
  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range)
    const start = match && match[1] ? Number(match[1]) : 0
    const end = match && match[2] ? Number(match[2]) : size - 1
    if (start >= size || start > end) {
      res.writeHead(416, { 'content-range': `bytes */${size}` }).end()
      return
    }
    res.writeHead(206, {
      'content-type': TYPES[extname(filePath)] || 'application/octet-stream',
      'content-range': `bytes ${start}-${end}/${size}`,
      'accept-ranges': 'bytes',
      'content-length': end - start + 1
    })
    createReadStream(filePath, { start, end }).pipe(res)
    console.log(`${req.method} ${urlPath} -> 206 ${start}-${end}`)
  } else {
    res.writeHead(200, {
      'content-type': TYPES[extname(filePath)] || 'application/octet-stream',
      'content-length': size,
      'accept-ranges': 'bytes'
    })
    createReadStream(filePath).pipe(res)
    console.log(`${req.method} ${urlPath} -> 200 ${size}B`)
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`更新源已启动: http://127.0.0.1:${port}/ （目录 ${root}）`)
})
