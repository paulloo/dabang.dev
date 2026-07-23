import { describe, expect, it } from 'vitest'
import { formatElapsed, friendlyError, stripReasoning, translateLoadStatus } from './display'

describe('display helpers', () => {
  it('formats seconds and minutes', () => {
    expect(formatElapsed(0)).toBe('0 秒')
    expect(formatElapsed(18.4)).toBe('18 秒')
    expect(formatElapsed(75)).toBe('1 分 15 秒')
  })
  it('translates known WebLLM loading stages', () => {
    expect(translateLoadStatus('Fetching param cache[1/4]')).toBe('正在下载模型参数…')
    expect(translateLoadStatus('Loading model from cache')).toBe('正在读取本地模型缓存…')
    expect(translateLoadStatus('Start to fetch params')).toBe('开始下载模型参数…')
  })
  it('keeps internal reasoning out of the visible answer', () => {
    expect(stripReasoning('<think>内部分析</think> 最终回答')).toBe('最终回答')
    expect(stripReasoning('<think>仍在分析')).toBe('')
  })
  it('turns common runtime errors into actionable messages', () => {
    expect(friendlyError(new Error('WebGPU adapter missing'))).toContain('硬件加速')
    expect(friendlyError(new Error('Out of memory'))).toContain('显存或内存不足')
  })
})
