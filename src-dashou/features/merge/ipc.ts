import type {
  MergeBootstrap,
  MergeCollectPathsInput,
  MergeRemoveInput,
  MergeReorderInput,
  MergeSetExportInput
} from '../../contracts/merge.ts'
import type { MergeService } from './service.ts'

/** 合并 core API 转调；Center 负责装配服务，合并方法集中在这里，避免撑大 center.ts。 */
export function mergeCenter(merge: MergeService) {
  return {
    mergeBootstrap(): MergeBootstrap {
      return merge.bootstrap()
    },
    mergePick(): Promise<boolean> {
      return merge.pick()
    },
    mergeCollectPaths(input: MergeCollectPathsInput): Promise<void> {
      return merge.collectPaths(input)
    },
    mergeReorder(input: MergeReorderInput): void {
      merge.reorder(input)
    },
    mergeRemove(input: MergeRemoveInput): void {
      merge.remove(input)
    },
    mergeClear(): void {
      merge.clear()
    },
    mergePickExport(): Promise<string | null> {
      return merge.pickExport()
    },
    mergeSetExport(input: MergeSetExportInput): Promise<void> {
      return merge.setExport(input)
    },
    mergeRun(): Promise<void> {
      return merge.run()
    },
    mergeCancelJob(id: string): void {
      merge.cancelJob(id)
    },
    mergeCancelAll(): void {
      merge.cancelAll()
    },
    mergeClearFinished(): void {
      merge.clearFinished()
    },
    mergeRevealPath(path: string): Promise<void> {
      return merge.revealPath(path)
    }
  }
}

export type MergeCenter = ReturnType<typeof mergeCenter>
