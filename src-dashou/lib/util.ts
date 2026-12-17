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
