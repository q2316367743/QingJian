/** 写入失败时给出用户能看懂的结论，不暴露路径、系统错误码或英文细节。 */
const LINK_FALLBACK_CODES = new Set(['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EINVAL', 'EXDEV', 'EPERM'])

export function shouldFallbackLink(code: string): boolean {
  return LINK_FALLBACK_CODES.has(code)
}

export function fsConclusion(code: string): string {
  if (code === 'EEXIST' || code === 'ENOTEMPTY') return '同名文件已存在，请换一个位置或重试。'
  if (code === 'ENOENT') return '找不到相关文件，请确认文件还在后重试。'
  if (code === 'EACCES' || code === 'EPERM') return '没有写入权限，请检查文件夹权限后重试。'
  if (code === 'EROFS') return '当前位置不能写入，请换一个文件夹。'
  if (code === 'ENOSPC' || code === 'EDQUOT') return '磁盘空间不足，请清理后重试。'
  if (code === 'EIO') return '读写文件失败，请检查磁盘后重试。'
  if (code === 'ENOTSUP' || code === 'EOPNOTSUPP' || code === 'ENOSYS' || code === 'EINVAL' || code === 'EXDEV') {
    return '当前文件夹不支持这样保存，请换一个文件夹。'
  }
  if (code === 'EMFILE' || code === 'ENFILE') return '文件打开太多，请稍后重试。'
  return '写不了文件，请检查磁盘空间或权限。'
}
