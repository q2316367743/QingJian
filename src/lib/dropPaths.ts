import { getPathForFile } from '@dashou/api'

/** 取拖入文件在磁盘上的真实路径；Electron 32 起 File.path 已移除，改用宿主 webUtils。 */
export function dropFilePaths(event: DragEvent): string[] {
  const paths: string[] = []
  for (const file of Array.from(event.dataTransfer?.files ?? [])) {
    let path = ''
    try {
      path = getPathForFile(file)
    } catch {
      // 浏览器 mock 没有宿主桥，退回旧字段与提示
      path = ''
    }
    if (path.trim() === '') {
      const legacy: unknown = Reflect.get(file, 'path')
      if (typeof legacy === 'string') path = legacy
    }
    if (path.trim() !== '') paths.push(path)
  }
  return paths
}
