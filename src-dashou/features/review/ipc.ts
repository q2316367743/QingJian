import type {
  ReviewBootstrap,
  ReviewCollectResult,
  ReviewPathsInput,
  ReviewRevealInput,
  ReviewSetOutputInput,
  ReviewToggleInput,
  ReviewWordsInput
} from '../../contracts/review.ts'
import type { ReviewService } from './service.ts'

/** 审片 core API 转调；方法集中在 ipc.ts，避免撑大 center.ts。 */
export function reviewCenter(service: ReviewService) {
  return {
    reviewBootstrap(): ReviewBootstrap {
      return service.bootstrap()
    },
    reviewPick(): Promise<ReviewCollectResult> {
      return service.pick()
    },
    reviewCollectPaths(input: ReviewPathsInput): Promise<ReviewCollectResult> {
      return service.collectPaths(input)
    },
    reviewRun(): Promise<void> {
      return service.run()
    },
    reviewCancel(): void {
      service.cancel()
    },
    reviewClear(): void {
      service.clear()
    },
    reviewToggle(input: ReviewToggleInput): void {
      service.toggle(input)
    },
    reviewSetWords(input: ReviewWordsInput): Promise<void> {
      return service.setWords(input)
    },
    reviewListenAgain(): Promise<void> {
      return service.listenAgain()
    },
    reviewPickOutput(): Promise<string | null> {
      return service.pickOutput()
    },
    reviewSetOutput(input: ReviewSetOutputInput): Promise<void> {
      return service.setOutput(input)
    },
    reviewFix(): Promise<void> {
      return service.fix()
    },
    reviewReveal(input: ReviewRevealInput): Promise<void> {
      return service.reveal(input)
    }
  }
}

export type ReviewCenter = ReturnType<typeof reviewCenter>
