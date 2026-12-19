import type { PluginContext } from '@dashou/core'
import { SidecarTool, type ToolOutcome, type ToolRunOptions } from './lib/sidecarTool.ts'

export const SIDECAR_PROGRAM = 'binaries/qingjian-separate'
export const SIDECAR_UNAVAILABLE = '音频组件不可用，请重新安装轻剪。'

export type SidecarOutcome = ToolOutcome

export interface SidecarRunOptions {
  signal: AbortSignal
  onProgress: (value: number) => void
  onLog?: (line: string) => void
  onSpawn?: (pid: number) => void
}

/** 随包 qingjian-separate（人声分离 / 降噪共用）的具名包装。 */
export class SidecarRunner {
  private readonly tool: SidecarTool

  constructor(ctx: PluginContext) {
    this.tool = new SidecarTool(ctx)
  }

  run(args: string[], options: SidecarRunOptions): Promise<SidecarOutcome> {
    return this.tool.run(SIDECAR_PROGRAM, args, {
      ...options,
      unavailableMessage: SIDECAR_UNAVAILABLE
    } satisfies ToolRunOptions)
  }

  killAll(): Promise<void> {
    return this.tool.killAll()
  }
}
