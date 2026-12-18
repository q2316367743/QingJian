import {
  FILTER_SAMPLE_RATE,
  filterHopLength,
  quietestFrame,
  type VoiceSegment
} from './rules.ts'

/**
 * 去口误纯规则：按读音比逐字稿，找出说错重来并剪掉前一遍。
 * 对齐飞剪 `filter.dart` 里的 Retake/findRetakes/joinSpokenWords/dropRetakes，
 * 以及 `asr/script_align.dart` 里的 loosePinyin/spellingSimilarity。
 */

export interface TranscriptWord {
  start: number
  end: number
  text: string
}

export interface TranscriptLine {
  words: TranscriptWord[]
}

export interface Transcript {
  lines: TranscriptLine[]
}

export interface Retake {
  start: number
  end: number
  before: number
  lastDropped: number
  dropped: string
  kept: string
  seconds: number
}

const PAUSE = 0.5
const LONG_RUN = 7
const LOOK_BACK = 70
const SHORTEST = 4
const SLIVER = 0.12

/**
 * 常用汉字读音表（无声调，按音节分组）。飞剪用 lpinyin 全量表；
 * 轻剪不引外部拼音库，这里覆盖口播常用字，未收录的字按原字比较（见 docs/modules/filter.md）。
 */
const PINYIN_GROUPS: Record<string, string> = {
  a: '啊', ai: '爱哎', an: '安按', ba: '把八吧爸巴', bai: '白百', ban: '办半班', bang: '帮',
  bao: '包报', bei: '被北备', ben: '本', bi: '比必笔', bian: '变边便', biao: '表', bie: '别',
  bing: '并病', bo: '波播', bu: '不部步补布', cai: '才菜', can: '参', cao: '草', ce: '策',
  ceng: '层', cha: '差查', chan: '产', chang: '长常场', chao: '超', che: '车', chen: '陈',
  cheng: '成城程', chi: '吃持', chong: '重', chu: '出处初', chuan: '传', chuang: '创', chun: '春',
  ci: '次词此', cong: '从', cu: '粗', cun: '村', da: '大达打', dai: '带代', dan: '但单',
  dang: '当', dao: '到道导', de: '的得德', deng: '等', di: '地第低', dian: '点电店', diao: '掉',
  die: '跌', ding: '定顶', dong: '动东懂', dou: '都', du: '读度独', duan: '段短', dui: '对',
  duo: '多', er: '二而', fa: '发法', fan: '反饭', fang: '方放房', fei: '非飞', fen: '分份',
  feng: '风', fu: '服复父付', gai: '该改', gan: '感干', gang: '刚', gao: '高告', ge: '个各',
  gei: '给', gen: '跟', geng: '更', gong: '工公', gou: '够', gu: '古故', guan: '关观',
  guang: '光', gui: '规贵', guo: '过国果', hai: '还海', han: '汉', hao: '好号', he: '和合',
  hen: '很', heng: '横', hong: '红', hou: '后', hu: '湖户', hua: '话花化', huai: '坏',
  huan: '换', huang: '黄', hui: '会回', hun: '混', huo: '活或', ji: '机几及记', jia: '家加',
  jian: '见间件', jiang: '讲将', jiao: '叫教', jie: '接节', jin: '今进', jing: '经京', jiu: '就九',
  ju: '句', jue: '觉', kai: '开', kan: '看', ke: '可科课', kong: '空', kou: '口', ku: '苦',
  kuai: '快', kuan: '宽', lai: '来', lan: '蓝兰', lao: '老', le: '了乐', lei: '类', leng: '冷',
  li: '里理', lian: '连', liang: '两亮', liao: '料', lie: '列', lin: '林', ling: '另', liu: '六',
  long: '龙', lou: '楼', lu: '路', lv: '绿', lun: '论', ma: '吗妈', mai: '买', man: '慢满',
  mang: '忙', mao: '毛', mei: '没美', men: '们门', mi: '米', mian: '面', miao: '秒', ming: '明名',
  mo: '模', mu: '目', na: '那哪', nai: '奶', nan: '男难南', ne: '呢', nei: '内', neng: '能',
  ni: '你', nian: '年', niao: '鸟', nin: '您', niu: '牛', nong: '农', nv: '女', pai: '拍',
  pao: '跑', pei: '配', pi: '批', pian: '片', pin: '品', ping: '平', po: '破', pu: '普',
  qi: '起期', qian: '前钱', qiang: '强', qie: '切', qing: '请清', qiu: '求', qu: '去取',
  quan: '全', que: '确', ran: '然', rang: '让', ren: '人认', ri: '日', rong: '容', ru: '入',
  san: '三', shang: '上', shao: '少', she: '设', shei: '谁', shen: '什深', sheng: '声生',
  shi: '是时事', shou: '手收', shu: '书数', shui: '水', shuo: '说', si: '四思', song: '送',
  su: '速', suan: '算', sui: '虽', suo: '所', ta: '他她它', tai: '太', tan: '谈', tang: '堂',
  tao: '讨', te: '特', ti: '题体', tian: '天', tiao: '条', ting: '听停', tong: '同', tou: '头',
  tu: '图', tui: '推', wai: '外', wan: '完万', wang: '网望', wei: '为位', wen: '问文', wo: '我',
  wu: '无五', xi: '西系', xia: '下', xian: '现先', xiang: '想相', xiao: '小', xie: '谢些',
  xin: '新心', xing: '行', xu: '需', xue: '学', ya: '呀', yan: '演眼', yang: '样阳', yao: '要',
  ye: '也业', yi: '一已', yin: '音', ying: '应', yong: '用', you: '有又', yu: '与语',
  yuan: '原', yue: '月', zai: '在再', zao: '早', ze: '则', zen: '怎', zeng: '增', zhan: '站',
  zhang: '长张章', zhao: '找', zhe: '这着', zhen: '真', zheng: '正整', zhi: '只知', zhong: '中种',
  zhou: '周', zhu: '主', zi: '字自', zong: '总', zou: '走', zu: '组', zui: '最', zuo: '做作'
}

const PINYIN = new Map<string, string>()
for (const [syllable, chars] of Object.entries(PINYIN_GROUPS)) {
  for (const ch of chars) PINYIN.set(ch, syllable)
}

/** 对齐 loosePinyin：去声调，平翘舌、前后鼻音、n/l 合并。未收录汉字回退为原字。 */
export function loosePinyin(ch: string): string {
  const raw = PINYIN.get(ch) ?? ch
  let py = raw.toLowerCase()
  if (py.startsWith('zh')) py = `z${py.slice(2)}`
  else if (py.startsWith('ch')) py = `c${py.slice(2)}`
  else if (py.startsWith('sh')) py = `s${py.slice(2)}`
  if (py.startsWith('n')) py = `l${py.slice(1)}`
  py = py.replace(/([aei])ng$/, '$1')
  return py
}

const CJK = /^[\u4e00-\u9fff]$/
const LATIN = /^[A-Za-z0-9.%+\-_]+$/

/** 对齐 spellingSimilarity：Levenshtein 相似度 0..1。 */
export function spellingSimilarity(x: string, y: string): number {
  if (x === '' || y === '') return 0
  let prev = Array.from({ length: y.length + 1 }, (_, index) => index)
  for (let i = 1; i <= x.length; i += 1) {
    const cur = new Array<number>(y.length + 1).fill(0)
    cur[0] = i
    for (let j = 1; j <= y.length; j += 1) {
      const cost = x.charCodeAt(i - 1) === y.charCodeAt(j - 1) ? 0 : 1
      cur[j] = Math.min(
        prev[j - 1]! + cost,
        Math.min(prev[j]!, cur[j - 1]! + 1)
      )
    }
    prev = cur
  }
  return 1 - prev[y.length]! / Math.max(x.length, y.length)
}

const keyCache = new Map<string, string>()

function keyOf(word: string): string {
  const cached = keyCache.get(word)
  if (cached !== undefined) return cached
  const key = CJK.test(word) ? `·${loosePinyin(word)}` : word.toLowerCase()
  keyCache.set(word, key)
  return key
}

function sameKey(a: string, b: string): boolean {
  return (
    a === b ||
    (a.length > 2 && b.length > 2 && LATIN.test(a) && LATIN.test(b) && spellingSimilarity(a, b) >= 0.65)
  )
}

function common(keys: readonly string[], a: number, aEnd: number, b: number, bEnd: number): number {
  const m = bEnd - b
  let prev = new Array<number>(m + 1).fill(0)
  for (let i = a; i < aEnd; i += 1) {
    const row = new Array<number>(m + 1).fill(0)
    for (let k = 0; k < m; k += 1) {
      row[k + 1] = sameKey(keys[i]!, keys[b + k]!) ? prev[k]! + 1 : Math.max(prev[k + 1]!, row[k]!)
    }
    prev = row
  }
  return prev[m]!
}

/** 对齐 joinSpokenWords：英文/数字相邻留空格，汉字之间不留。 */
export function joinSpokenWords(words: readonly string[]): string {
  let out = ''
  let last = ''
  for (const word of words) {
    if (word === '') continue
    if (last !== '' && (LATIN.test(word) || LATIN.test(last))) out += ' '
    out += word
    last = word
  }
  return out
}

/** 对齐 findRetakes：停顿处 run≥3，否则 run≥7；按匹配度评分后贪心取不重叠。 */
export function findRetakes(transcript: Transcript): Retake[] {
  const words = transcript.lines.flatMap((line) => line.words)
  const n = words.length
  if (n < 2 * SHORTEST) return []
  const keys = words.map((word) => keyOf(word.text))
  const found: Array<{ from: number; to: number; score: number }> = []

  for (let j = SHORTEST; j < n; j += 1) {
    const paused = words[j]!.start - words[j - 1]!.start >= PAUSE
    let best: { from: number; to: number; score: number } | null = null
    for (let i = Math.max(0, j - LOOK_BACK); i <= j - SHORTEST; i += 1) {
      let run = 0
      while (i + run < j && j + run < n && sameKey(keys[i + run]!, keys[j + run]!)) run += 1
      if (run < (paused ? 3 : LONG_RUN)) continue
      const length = j - i
      const matched = common(keys, i, j, j, Math.min(n, j + length + 3))
      const share = matched / length
      const isRetake = paused
        ? share >= 0.72 || (share >= 0.5 && run >= 4 && length >= 8)
        : share >= 0.8
      if (!isRetake) continue
      const score = matched * share
      if (best === null || score > best.score) best = { from: i, to: j, score }
    }
    if (best !== null) found.push(best)
  }

  found.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.from - b.from))
  const picked: Array<{ from: number; to: number; score: number }> = []
  for (const item of found) {
    if (picked.every((p) => item.to <= p.from || item.from >= p.to)) picked.push(item)
  }
  picked.sort((a, b) => a.from - b.from)

  const text = (from: number, to: number): string =>
    joinSpokenWords(words.slice(from, to).map((word) => word.text))
  return picked.map((item) => {
    const start = words[item.from]!.start
    const end = words[item.to]!.start
    return {
      start,
      end,
      before: item.from === 0 ? 0 : words[item.from - 1]!.start,
      lastDropped: words[item.to - 1]!.start,
      dropped: text(item.from, item.to),
      kept: text(item.to, Math.min(n, item.to + (item.to - item.from))),
      seconds: end - start
    }
  })
}

/** 对齐 dropRetakes：按 RMS 最安静处切缝，剪后残余不足 0.12s 丢弃。 */
export function dropRetakes(
  segments: readonly VoiceSegment[],
  retakes: readonly Retake[],
  options: { rms: readonly number[]; sampleRate: number }
): VoiceSegment[] {
  if (retakes.length === 0 || segments.length === 0) return [...segments]
  const hop = filterHopLength(options.sampleRate) / options.sampleRate
  const seam = (previous: number, start: number): number =>
    quietestFrame(options.rms, hop, Math.max(previous + 0.08, start - 0.25), start + 0.04, start)
  let kept: VoiceSegment[] = [...segments]
  for (const retake of retakes) {
    const from = retake.start <= 0 ? 0 : seam(retake.before, retake.start)
    const to = seam(retake.lastDropped, retake.end)
    if (to <= from) continue
    const next: VoiceSegment[] = []
    for (const [s, e] of kept) {
      if (e <= from || s >= to) next.push([s, e])
      else {
        if (from - s >= SLIVER) next.push([s, from])
        if (e - to >= SLIVER) next.push([to, e])
      }
    }
    kept = next
  }
  return kept
}

export const RETAKES_SAMPLE_RATE = FILTER_SAMPLE_RATE
