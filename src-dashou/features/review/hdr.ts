/**
 * HDR 传输特性与转普通画面的滤镜（移植自飞剪 video_rate.dart）。
 * 保留原 ffmpeg 传输特性名：`arib-std-b67`（HLG）与 PQ（HDR10 等）。
 */

export interface HdrTransfer {
  name: 'hlg' | 'pq'
  ffmpegName: string
  /** 普通白色在这种信号里的位置（0..1） */
  white: number
}

export const HDR_HLG: HdrTransfer = { name: 'hlg', ffmpegName: 'arib-std-b67', white: 0.75 }
export const HDR_PQ: HdrTransfer = { name: 'pq', ffmpegName: 'smpte2084', white: 0.58 }

export function hdrTransferOf(colorTransfer: string | null | undefined): HdrTransfer | null {
  if (colorTransfer === null || colorTransfer === undefined) return null
  if (colorTransfer === HDR_HLG.ffmpegName) return HDR_HLG
  if (colorTransfer === HDR_PQ.ffmpegName) return HDR_PQ
  return null
}

const DROP_HDR_LEVELS =
  'sidedata=mode=delete:type=MASTERING_DISPLAY_METADATA,sidedata=mode=delete:type=CONTENT_LIGHT_LEVEL'

/** 把 HDR 的色彩标记写全（BT.2020 色域和矩阵、对应的传输特性）。 */
export function hdrTagFilter(hdr: HdrTransfer): string {
  return `setparams=color_primaries=bt2020:color_trc=${hdr.ffmpegName}:colorspace=bt2020nc`
}

/** 把 HDR 画面转成普通画面（BT.709、8 位）的滤镜。 */
export function hdrToSdrFilter(hdr: HdrTransfer): string {
  return (
    `crop=trunc(iw/2)*2:trunc(ih/2)*2,${hdrTagFilter(hdr)},` +
    'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:desat=0,' +
    `zscale=t=bt709:m=bt709:r=tv,format=yuv420p,${DROP_HDR_LEVELS}`
  )
}
