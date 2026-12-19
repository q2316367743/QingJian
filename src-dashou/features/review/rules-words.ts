import {
  REVIEW_WORD_KINDS,
  REVIEW_WORD_LABELS,
  type ReviewWordHit,
  type ReviewWordKind
} from '../../contracts/review.ts'

export { REVIEW_WORD_KINDS, REVIEW_WORD_LABELS }

/**
 * 口播敏感说法词表（移植自飞剪 review.dart，5.36.0 版本）。
 * 宁可少报：大多数来自广告法极限用语和平台常见限流说法。
 */
export const REVIEW_WORDS: Record<ReviewWordKind, readonly string[]> = {
  extreme: [
    '最好', '最佳', '最强', '最高级', '最便宜', '最优', '最先进', '最牛', '最火',
    '第一', '唯一', '顶级', '顶尖', '国家级', '世界级', '全球首', '史上', '全网最',
    '万能', '永久', '绝对', '百分百', '100%', '首个', '首选', '独家', '王牌', '无敌', '销量冠军'
  ],
  promise: [
    '稳赚', '躺赚', '保赚', '月入', '日入', '年入', '包过', '包赚', '根治', '治愈',
    '零风险', '无副作用', '立竿见影', '一夜暴富', '保证有效'
  ],
  traffic: [
    // eslint-disable-next-line prettier/prettier
    '微信', '加v', '加微', 'vx', 'v信', '威信', '薇信', '私信我', '扫码', '淘宝', '拼多多', '闲鱼'
  ],
  swear: ['他妈', '妈的', '卧槽', '我操', '我靠', '草泥马', '牛逼', '傻逼', '尼玛', 'tmd', '特么'],
  bait: ['不转不是', '扣1', '扣个1', '点赞过万', '求关注']
}

/** 词表里的词出现在这些说法里时不算（“第一步”不是极限用语）。 */
export const REVIEW_WORD_EXCEPTIONS: readonly string[] = [
  '第一步', '第一句', '第一次', '第一个', '第一条', '第一天', '第一期', '第一集', '第一批', '第一眼', '第一时间',
  '第一遍', '第一种', '第一部分', '第一点', '第一章', '第一段', '第一张', '之一', '唯一的区别',
  '最好是', '最好别', '最好不要', '最好先', '最好还是', '最好能', '最好把', '最好在', '最好再', '最好用来',
  '绝对值', '微信公众号', '史上第'
]

function promisePattern(): RegExp {
  return /(提高|提升|增长|增加|涨|翻)了?\d+(\.\d+)?(%|倍)(以上)?/g
}

/** 统一去掉空白并转小写，用于匹配与去重。 */
export function plainReviewText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '')
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 命中的词在原句里的样子（识别结果里数字和字母之间常有空格：“50 %”“V X”）。 */
function originalWord(sentence: string, word: string): string {
  const chars = plainReviewText(word).split('')
  const pattern = new RegExp(chars.map(escapeRegex).join('\\s*'), 'i')
  const matched = pattern.exec(sentence)
  return matched === null ? word : matched[0]
}

export interface FindReviewWordsOptions {
  /** 用户点过“不算”的词 */
  ignored?: Iterable<string>
}

/**
 * 在台词里找敏感说法。[lines] 是一句一句的（开始时间、带标点的文字）。
 * 同一句里同一种只报一次（报最先出现的词），一句里有几种分别报。
 */
export function findReviewWords(
  lines: readonly (readonly [number, string])[],
  options: FindReviewWordsOptions = {}
): ReviewWordHit[] {
  const ignore = new Set<string>()
  for (const word of options.ignored ?? []) ignore.add(plainReviewText(word))
  const hits: ReviewWordHit[] = []
  for (const [at, sentence] of lines) {
    let text = plainReviewText(sentence)
    for (const ok of REVIEW_WORD_EXCEPTIONS) {
      text = text.replaceAll(ok, '＿'.repeat(ok.length))
    }
    const found = new Map<ReviewWordKind, { index: number; word: string }>()
    const take = (kind: ReviewWordKind, index: number, word: string): void => {
      if (ignore.has(plainReviewText(word))) return
      const had = found.get(kind)
      if (had === undefined || index < had.index) found.set(kind, { index, word })
    }
    for (const kind of REVIEW_WORD_KINDS) {
      for (const word of REVIEW_WORDS[kind]) {
        const index = text.indexOf(plainReviewText(word))
        if (index >= 0) take(kind, index, originalWord(sentence, word))
      }
    }
    for (const matched of text.matchAll(promisePattern())) {
      take('promise', matched.index ?? 0, originalWord(sentence, matched[0]))
    }
    const ordered = [...found.entries()].sort((a, b) => a[1].index - b[1].index)
    for (const [kind, foundWord] of ordered) {
      hits.push({ at, word: foundWord.word, kind, sentence: sentence.trim() })
    }
  }
  return hits
}
