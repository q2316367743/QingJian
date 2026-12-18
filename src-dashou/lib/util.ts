export class CanceledError extends Error {
  constructor() {
    super('已取消')
    this.name = 'CanceledError'
  }
}

export function canceledError(): CanceledError {
  return new CanceledError()
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const CHINESE_PATTERN = /[\u3400-\u9fff]/

/** 界面只展示受控结论：带系统错误码或英文细节的异常不直出，详情由调用方写日志。 */
export function conclusionText(error: unknown, fallback = '处理失败，请重试。'): string {
  if (error instanceof Error) {
    const hasCode = 'code' in error && typeof error.code === 'string' && error.code !== ''
    if (!hasCode && CHINESE_PATTERN.test(error.message)) return error.message
  }
  return fallback
}
