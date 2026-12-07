# ResumeCraft 源码学习路线

> 2026-10-22；配套口述答案见《面经-ResumeCraft.md》。这是前端/Electron 项目的学习导航，不代表每个模块已经由使用者独立掌握。

## 1. 前置知识（面试高频）

| 知识点 | 为何需要 | 在本项目中的位置 | 高频度 |
| --- | --- | --- | --- |
| React 受控组件、不可变更新、effect 清理 | 输入同步、异步更新失效处理 | App、EditableResume、PDFPages | 高 |
| TypeScript 与运行时校验区别 | 磁盘与 IPC 不可信数据 | shared/resume、shared/library | 高 |
| Electron 多进程、隔离桥接 | 文件与打印能力边界 | main、preload | 高 |
| Promise、异步队列、防抖 | 防止写入交错和高频 IO | library-storage、App | 高 |
| CSS 打印媒体、A4、像素密度 | 换页一致与高清预览 | ResumePreview 样式、PDFPages | 高 |
| 构建内联与运行依赖 | 理解重复打包 | package、electron-vite、builder | 高 |
| Markdown 与 PDF 文字提取 | 理解结构转换限制 | format-text、pdf-text、recognize-resume | 中 |

## 2. 重点亮点与学习顺序（先看这个）

| 亮点标题 | 为什么重要 | 通用技术关键词 | 先看哪些文件 | 建议顺序 |
| --- | --- | --- | --- | --- |
| 状态一致性 | 多入口不能各存一份草稿 | 单一数据来源、不可变更新 | src/renderer/src/store/resume.ts | 1 |
| 本地可靠性 | 用户资料必须可恢复 | 防抖、顺序、替换、异常保护 | src/main/library-storage.ts、src/renderer/src/App.tsx | 2 |
| 能力隔离 | 页面不直接读写系统 | IPC、沙箱、来源校验 | src/preload/index.ts、src/main/index.ts | 3 |
| 文档一致性 | 连续 DOM 不是分页 PDF | 打印媒体、实际结果预览 | src/main/index.ts、src/renderer/src/components/PDFPages.tsx | 4 |
| 交付优化 | 找真实体积来源 | 构建内联、依赖收集、产物验证 | package.json、electron-builder.yml | 5 |

## 3. 必备知识点

- [ ] 能画出表单输入到磁盘保存的完整链路。
- [ ] 能解释防抖和队列各解决什么问题。
- [ ] 能说明临时替换为什么不能保证断电绝不丢数据。
- [ ] 能说明表单模式与自由 Markdown 的数据来源。
- [ ] 能解释安全桥接与运行时校验为何缺一不可。
- [ ] 能区分打印 PDF、Canvas 预览和原位输入。
- [ ] 能说明 PDF 字体与画布分辨率是不同问题。
- [ ] 能对照最终 require/import 解释依赖分类。
- [ ] 能如实说明 AI 协作及自己能复现的工作。

## 4. 推荐阅读（结合仓库）

| 主题 | 通用技术点 | 建议阅读位置 | 预计时间 | 读完能回答什么 |
| --- | --- | --- | --- | --- |
| 文档结构 | 校验、格式版本 | src/shared/resume.ts → src/shared/sections.ts | 30 分钟 | 字段隐藏如何保留值？ |
| 当前文档 | 引用、集中状态 | src/renderer/src/store/resume.ts → tests/templates.test.mjs | 25 分钟 | 复制为何不影响原件？ |
| 自动保存 | effect、队列、失败 | src/renderer/src/App.tsx → src/preload/index.ts → src/main/library-storage.ts | 45 分钟 | 多次保存如何排序？ |
| 历史恢复 | 完整快照、有限列表 | src/shared/library.ts → src/renderer/src/components/Versions.tsx → tests/library.test.mjs | 30 分钟 | 为什么恢复前要备份？ |
| 打印与预览 | 媒体规则、PDF 队列 | src/main/index.ts → src/renderer/src/components/ResumePreview.module.scss → src/renderer/src/App.module.scss → src/renderer/src/components/PDFPages.tsx | 45 分钟 | 灰边和模糊分别怎么解决？ |
| PDF 导入 | 文件限制、坐标分行、规则识别 | src/main/index.ts → src/renderer/src/utils/import-pdf.ts → src/shared/pdf-text.ts → src/shared/recognize-resume.ts | 45 分钟 | 为什么不能无损还原？ |
| 文字格式 | 选区、状态、Markdown | src/shared/format-text.ts → src/renderer/src/components/EditableResume.tsx → tests/format-text.test.mjs | 25 分钟 | 为什么不直接改 DOM？ |
| 打包与验收 | 依赖边界、实际产物 | package.json → package-lock.json → electron.vite.config.ts → electron-builder.yml → tests/electron-smoke.cjs | 40 分钟 | 怎样证明没有删错依赖？ |
| 构建流水线 | 矩阵、产物上传 | .github/workflows/build.yml | 15 分钟 | 配置和发布结果有什么区别？ |

预计时间是学习建议，不是性能指标。

## 5. 自学提醒

若某文件或原理看不懂，请继续追问 AI；本技能负责给学习路径与题目，不提供逐行讲解。

先自己画流程，再打开源码核对；每学完一个模块，尝试改一个小行为并解释影响。不要先把整份面经背下来，再猜代码为什么这样写。

## 6. 项目技术定位

前端与桌面工程交叉项目：React 负责交互，Electron/Node.js 负责系统能力，重点是状态一致性、文件可靠性、文档渲染和交付，没有独立远程后端服务。

## 7. 核心原理解析

1. 多个编辑入口容易产生两份草稿 → 单一文档来源并显式区分编辑模式 → store、文档校验和表单转 Markdown。
2. 高频输入和异步 IO 是两类问题 → 输入防抖降低频率、主进程队列保证顺序 → App 与存储服务；不保证强制退出无损。
3. 直接覆盖可能留下半成品 → 同目录临时文件写完后替换、异常时保留原件 → 存储服务；未做强制刷盘。
4. 连续网页与打印分页不同 → 预览展示同一 Chromium 链路的真实 PDF → PDFPages；图像预览与编辑模式分开。
5. 固定画布倍率在高密屏幕上模糊 → PDF 单位换算乘设备像素比 → renderScale；不是修改 PDF 字体质量。
6. 构建器与安装器可能重复携带依赖 → 检查最终外部引用、调整依赖分类并测实际安装产物 → package 与桌面回归。

## 8. 关键设计决策

| 备选 | 当前取舍 | 风险 | 验证 |
| --- | --- | --- | --- |
| JSON / SQLite | 小规模有上限的 JSON 文档库 | 不适合多进程并发和复杂查询 | 迁移、失败、数量与大小限制测试 |
| 全自动双向转换 / 显式识别 | 保留原文与副本，人工确认 | 规则漏识别、双栏顺序 | recognition、PDF 导入回归 |
| DOM 估算分页 / 实际 PDF 预览 | 选实际结果一致性 | 延迟、内存、不能直接选图中文字 | 页数、白底像素、屏幕截图 |
| 完整富文本 / Markdown 格式工具栏 | 低复杂度文本源、有限格式 | 任意嵌套不完整 | 选区单元测试、快捷键桌面回归 |
| 删除 PDF 资源 / 裁剪重复依赖 | 保留中文与离线资源 | 错分主进程依赖会导致运行失败 | 直接加载 app.asar 中代码做回归 |

## 9. 量化与验证（含待测建议）

已有记录：Mac ARM64 DMG 约 149→128 MB，安装体积约 390→326 MB；Frameworks 约 317 MB；24 项 Node 测试及真实桌面回归。体积均为取整近似值，与压缩格式和架构有关。

建议补测：固定同一设备、同一文档与同一构建版本，记录输入到预览完成的耗时、打印耗时、长文档内存与多页清晰度。当前这些性能数值待测，不能写“稳定 60fps”或“低于 16ms”。Windows 的实机、签名、公证与 CI 成功执行证据也待补。

常用验证命令：

```bash
npm run lint
npm test
npm run test:electron
npm run build:mac
```

精简包验证使用测试入口环境变量指向 `dist/mac-arm64/ResumeCraft.app/Contents/Resources/app.asar/out/main/index.js`，然后运行 Electron 桌面测试。具体方法见 `docs/包体积优化与文字格式.md`。命令在项目根目录执行，不要对真实用户文件进行故障注入。
