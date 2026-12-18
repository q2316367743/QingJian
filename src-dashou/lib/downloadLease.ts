/** 模型下载尝试的独占归属：一次尝试对应唯一临时文件，取消只回收自己的尝试。 */
export interface DownloadOwner {
  pack: string
  abort: AbortController
  partPath: string
}

export interface DownloadLease {
  current(): DownloadOwner | null
  acquire(pack: string, abort: AbortController, partPath: string): DownloadOwner | null
  owns(owner: DownloadOwner): boolean
  release(owner: DownloadOwner): boolean
  cancel(pack: string): DownloadOwner | null
}

export function attemptPartPath(targetPath: string, token: string): string {
  return `${targetPath}.part-${token}`
}

export function createDownloadLease(): DownloadLease {
  let owner: DownloadOwner | null = null
  return {
    current: () => owner,
    acquire: (pack, abort, partPath) => {
      if (owner !== null) return null
      owner = { pack, abort, partPath }
      return owner
    },
    owns: (attempt) => owner === attempt,
    release: (attempt) => {
      if (owner !== attempt) return false
      owner = null
      return true
    },
    cancel: (pack) => {
      if (owner === null || owner.pack !== pack) return null
      const active = owner
      owner = null
      return active
    }
  }
}
