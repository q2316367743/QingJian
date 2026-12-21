import type {
  QuickBlockIndexInput,
  QuickBootstrap,
  QuickCollectPathsInput,
  QuickCutIndexInput,
  QuickCutInput,
  QuickSetExportInput
} from '../../contracts/quick.ts'
import type { QuickService } from './service.ts'

/** 快剪 core API 转调；方法集中在这里，避免撑大 center.ts。 */
export function quickCenter(service: QuickService) {
  return {
    quickBootstrap(): QuickBootstrap {
      return service.bootstrap()
    },
    quickPick(): Promise<boolean> {
      return service.pick()
    },
    quickCollectPaths(input: QuickCollectPathsInput): void {
      service.collectPaths(input)
    },
    quickAddCut(input: QuickCutInput): void {
      service.addCut(input)
    },
    quickRemoveCut(input: QuickCutIndexInput): void {
      service.removeCut(input)
    },
    quickToggleBlock(input: QuickBlockIndexInput): void {
      service.toggleBlock(input)
    },
    quickClearCuts(): void {
      service.clearCuts()
    },
    quickPickExport(): Promise<string | null> {
      return service.pickExport()
    },
    quickSetExport(input: QuickSetExportInput): Promise<void> {
      return service.setExport(input)
    },
    quickRun(): Promise<void> {
      return service.run()
    },
    quickCancelJob(id: string): void {
      service.cancelJob(id)
    },
    quickCancelAll(): void {
      service.cancelAll()
    },
    quickClearFinished(): void {
      service.clearFinished()
    },
    quickRevealPath(path: string): Promise<void> {
      return service.revealPath(path)
    }
  }
}

export type QuickCenter = ReturnType<typeof quickCenter>
