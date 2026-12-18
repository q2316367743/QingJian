import {
  TIDY_KINDS,
  TIDY_KIND_LABELS,
  type OrganizePlanEntry,
  type TidyKind
} from '../../../src-dashou/contracts/organize'
import { formatBytes } from '../../lib/format'

export const KIND_OPTIONS = TIDY_KINDS.map((option) => ({
  label: option.label,
  value: option.id
}))

export function kindLabel(kind: TidyKind): string {
  return TIDY_KIND_LABELS[kind]
}

export function isTidyKind(value: unknown): value is TidyKind {
  return typeof value === 'string' && TIDY_KINDS.some((option) => option.id === value)
}

export function durationText(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return ''
  const total = Math.round(seconds)
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return `${minutes}:${String(rest).padStart(2, '0')}`
}

export function entryMeta(entry: OrganizePlanEntry): string {
  const parts = [formatBytes(entry.size)]
  const duration = durationText(entry.duration)
  if (duration !== '') parts.push(duration)
  return `${kindLabel(entry.autoKind)} · ${parts.join(' · ')}`
}

export function safeMessage(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '操作没有成功，请重试。'
}
