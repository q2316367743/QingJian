import type { FfmpegBridge } from '../../ffmpeg'
import { canceledError } from '../../lib/util'
import { parseProbe, type MediaProbe } from './probeParse'

export { parseProbe, type MediaProbe } from './probeParse'

export async function probeMedia(
  bridge: FfmpegBridge,
  input: string,
  signal: AbortSignal
): Promise<MediaProbe | null> {
  const result = await bridge.run(['-hide_banner', '-i', input], signal, {
    timeoutMs: 30_000,
    maxLogBytes: 32 * 1024
  })
  if (signal.aborted) throw canceledError()
  return parseProbe(result.logs)
}
