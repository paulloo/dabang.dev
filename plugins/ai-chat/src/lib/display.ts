export function formatElapsed(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 秒'
  if (seconds < 60) return `${Math.round(seconds)} 秒`
  const minutes = Math.floor(seconds / 60)
  return `${minutes} 分 ${Math.round(seconds % 60)} 秒`
}

export function translateLoadStatus(text: string): string {
  const normalized = text.trim()
  if (!normalized) return '正在加载模型资源…'
  if (/fetching param cache/i.test(normalized)) return '正在下载模型参数…'
  if (/start to fetch params/i.test(normalized)) return '开始下载模型参数…'
  if (/loading model from cache/i.test(normalized)) return '正在读取本地模型缓存…'
  if (/loading wasm/i.test(normalized)) return '正在加载推理引擎…'
  if (/loading gpu shader/i.test(normalized)) return '正在编译 GPU 程序…'
  if (/initialize|initializing/i.test(normalized)) return '正在初始化本地模型…'
  if (/finish|ready/i.test(normalized)) return '模型初始化完成'
  return normalized
}

export function stripReasoning(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>\s*/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trimStart()
}

export function friendlyError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  if (/webgpu|gpu adapter|navigator\.gpu/i.test(raw)) return '无法使用 WebGPU。请确认浏览器已开启硬件加速，并使用最新版 Chrome 或 Edge。'
  if (/out of memory|memory|allocation/i.test(raw)) return '显存或内存不足，无法加载当前模型。请关闭占用显卡的程序后重试。'
  if (/fetch|network|failed to load/i.test(raw)) return '模型文件下载失败。请检查网络连接和站点访问权限后重试。'
  return raw || '发生未知错误，请重新加载页面后再试。'
}
