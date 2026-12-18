import {
  TIDY_KINDS,
  tidyKindLabel,
  type OrganizeBatchInfo,
  type OrganizePlanEdits,
  type OrganizePlanEntry,
  type OrganizePlanPair,
  type OrganizePlanView,
  type TidyKind
} from '../../contracts/organize.ts'
import { basename } from 'node:path'
import {
  tidyCleanFolder,
  tidyCustomTitle,
  tidyDefaultFolder,
  tidyExtOf,
  tidyKindOf,
  tidyTitle,
  tidyWhen,
  type TidyBatch,
  type TidyFile
} from './rules.ts'
import {
  tidyKept,
  tidyKindInPlan,
  tidyPairDrop,
  tidyPlanCounts,
  tidyPlanNames,
  tidyTrashed,
  type TidyPlan
} from './rules-plan.ts'

/** 批次卡片的展示数据：类型统计按固定顺序，默认文件夹名没有 AI 时使用。 */
export function organizeBatchInfo(batch: TidyBatch): OrganizeBatchInfo {
  return {
    id: batch.id,
    start: batch.start,
    end: batch.end,
    total: batch.files.length,
    counts: [...batch.counts.entries()].map(([kind, count]) => ({
      kind,
      label: tidyKindLabel(kind),
      count
    })),
    defaultFolder: tidyDefaultFolder(batch)
  }
}

function titleOf(plan: TidyPlan, f: TidyFile): string {
  const custom = plan.titleOverrides[f.path]
  if (custom !== undefined && custom.trim() !== '') return tidyCustomTitle(custom)
  return tidyTitle(basename(f.path))
}

function entryOf(plan: TidyPlan, f: TidyFile, names: Record<string, string>): OrganizePlanEntry {
  return {
    path: f.path,
    name: basename(f.path),
    ext: tidyExtOf(f.path),
    media: f.media,
    kind: tidyKindInPlan(plan, f),
    autoKind: tidyKindOf(f),
    title: titleOf(plan, f),
    autoTitle: tidyTitle(basename(f.path)),
    outputName: names[f.path] ?? '',
    size: f.size,
    width: f.width,
    height: f.height,
    duration: f.duration,
    speech: f.speech,
    camera: f.camera,
    when: tidyWhen(f)
  }
}

/** 方案可改的几处：文件夹名、备注、每份分类与标题、配对留哪个。 */
export function applyPlanEdits(plan: TidyPlan, edits: OrganizePlanEdits | undefined): void {
  if (edits === undefined || typeof edits !== 'object') return
  if (typeof edits.folder === 'string') {
    const cleaned = tidyCleanFolder(edits.folder)
    plan.folder = cleaned === '' ? tidyDefaultFolder(plan.batch) : cleaned
    plan.folderFromAi = false
  }
  if (Array.isArray(edits.notes)) {
    plan.notes = edits.notes
      .filter((note): note is string => typeof note === 'string' && note.trim() !== '')
      .map((note) => note.trim())
      .slice(0, 2)
  }
  const byPath = new Map(plan.batch.files.map((f) => [f.path, f]))
  if (edits.kindFixes !== undefined && typeof edits.kindFixes === 'object') {
    const next: Record<string, TidyKind> = { ...plan.kindFixes }
    for (const [path, kind] of Object.entries(edits.kindFixes)) {
      const file = byPath.get(path)
      if (file === undefined) continue
      if (typeof kind !== 'string' || !TIDY_KINDS.some((option) => option.id === kind)) continue
      if (kind === tidyKindOf(file)) delete next[path]
      else next[path] = kind
    }
    plan.kindFixes = next
  }
  if (edits.titleOverrides !== undefined && typeof edits.titleOverrides === 'object') {
    const next: Record<string, string> = { ...plan.titleOverrides }
    for (const [path, value] of Object.entries(edits.titleOverrides)) {
      if (!byPath.has(path) || typeof value !== 'string') continue
      const cleaned = tidyCustomTitle(value)
      if (cleaned === '') delete next[path]
      else next[path] = cleaned
    }
    plan.titleOverrides = next
  }
  if (edits.pairKeeps !== undefined && typeof edits.pairKeeps === 'object') {
    for (const [key, value] of Object.entries(edits.pairKeeps)) {
      const pair = plan.pairs.find((item) => item.key === key)
      if (pair === undefined) continue
      if (value === null) pair.keepPath = null
      else if (typeof value === 'string' && (value === pair.a.path || value === pair.b.path)) {
        pair.keepPath = value
      }
    }
  }
}

export function planViewOf(planId: string, plan: TidyPlan): OrganizePlanView {
  const names = tidyPlanNames(plan)
  const counts = tidyPlanCounts(plan)
  const pairViews: OrganizePlanPair[] = plan.pairs.map((pair) => ({
    key: pair.key,
    aPath: pair.a.path,
    aName: basename(pair.a.path),
    bPath: pair.b.path,
    bName: basename(pair.b.path),
    distance: pair.distance,
    why: pair.why,
    keepPath: pair.keepPath,
    dropPath: tidyPairDrop(pair)?.path ?? null
  }))
  return {
    planId,
    batchId: plan.batch.id,
    folder: plan.folder,
    defaultFolder: tidyDefaultFolder(plan.batch),
    folderFromAi: plan.folderFromAi,
    notes: [...plan.notes],
    kept: tidyKept(plan).map((f) => entryOf(plan, f, names)),
    trashed: tidyTrashed(plan).map((f) => entryOf(plan, f, names)),
    duplicates: plan.dups.map((dup) => ({
      filePath: dup.file.path,
      fileName: basename(dup.file.path),
      samePath: dup.same.path,
      sameName: basename(dup.same.path)
    })),
    pairs: pairViews,
    counts: TIDY_KINDS.filter((option) => counts.has(option.id)).map((option) => ({
      kind: option.id,
      label: tidyKindLabel(option.id),
      count: counts.get(option.id) ?? 0
    })),
    review: plan.review,
    reviewMessage: plan.reviewMessage
  }
}
