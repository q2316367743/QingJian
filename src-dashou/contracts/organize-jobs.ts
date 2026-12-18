import type { OrganizeJob, OrganizeJobKind } from './organize.ts'

/** 记录启动前已有的同类型作业 id，后续只认这次新启动的作业。 */
export function jobKeysOf(jobs: readonly OrganizeJob[], kind: OrganizeJobKind): Set<string> {
  return new Set(jobs.filter((job) => job.kind === kind).map((job) => job.id))
}

/** 从事件推送的作业列表里取本次新作业的终态；仍在跑或还没建出来时返回 null。 */
export function terminalJobOf(
  jobs: readonly OrganizeJob[],
  kind: OrganizeJobKind,
  before: ReadonlySet<string>
): OrganizeJob | null {
  const fresh = jobs.filter((job) => job.kind === kind && !before.has(job.id))
  for (let index = fresh.length - 1; index >= 0; index -= 1) {
    const job = fresh[index]
    if (job !== undefined && job.status !== 'pending' && job.status !== 'running') return job
  }
  return null
}
