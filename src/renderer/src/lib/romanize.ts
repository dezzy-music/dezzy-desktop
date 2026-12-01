/**
 * Romanización determinista ligera (sin dependencias externas) para coreano (Hangul)
 * y japonés (Hiragana / Katakana). Devuelve `null` si el texto no contiene CJK/Hangul.
 */

const INITIALS = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h']
const MEDIALS = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i']
const FINALS = ['', 'k', 'k', 'ks', 'n', 'nj', 'nh', 't', 'l', 'lk', 'lm', 'lb', 'ls', 'lt', 'lp', 'lh', 'm', 'p', 'ps', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 'h']

const KANA: Record<string, string> = {
  あ:'a',い:'i',う:'u',え:'e',お:'o',か:'ka',き:'ki',く:'ku',け:'ke',こ:'ko',
  さ:'sa',し:'shi',す:'su',せ:'se',そ:'so',た:'ta',ち:'chi',つ:'tsu',て:'te',と:'to',
  な:'na',に:'ni',ぬ:'nu',ね:'ne',の:'no',は:'ha',ひ:'hi',ふ:'fu',へ:'he',ほ:'ho',
  ま:'ma',み:'mi',む:'mu',め:'me',も:'mo',や:'ya',ゆ:'yu',よ:'yo',
  ら:'ra',り:'ri',る:'ru',れ:'re',ろ:'ro',わ:'wa',を:'o',ん:'n',
  が:'ga',ぎ:'gi',ぐ:'gu',げ:'ge',ご:'go',ざ:'za',じ:'ji',ず:'zu',ぜ:'ze',ぞ:'zo',
  だ:'da',ぢ:'ji',づ:'zu',で:'de',ど:'do',ば:'ba',び:'bi',ぶ:'bu',べ:'be',ぼ:'bo',
  ぱ:'pa',ぴ:'pi',ぷ:'pu',ぺ:'pe',ぽ:'po',ぁ:'a',ぃ:'i',ぅ:'u',ぇ:'e',ぉ:'o',
  ゃ:'ya',ゅ:'yu',ょ:'yo',ー:'-',
  きゃ:'kya',きゅ:'kyu',きょ:'kyo',しゃ:'sha',しゅ:'shu',しょ:'sho',
  ちゃ:'cha',ちゅ:'chu',ちょ:'cho',にゃ:'nya',にゅ:'nyu',にょ:'nyo',
  ひゃ:'hya',ひゅ:'hyu',ひょ:'hyo',みゃ:'mya',みゅ:'myu',みょ:'myo',
  りゃ:'rya',りゅ:'ryu',りょ:'ryo',ぎゃ:'gya',ぎゅ:'gyu',ぎょ:'gyo',
  じゃ:'ja',じゅ:'ju',じょ:'jo',びゃ:'bya',びゅ:'byu',びょ:'byo',
  ぴゃ:'pya',ぴゅ:'pyu',ぴょ:'pyo',
}

function toHiragana(ch: string): string {
  const code = ch.charCodeAt(0)
  if (code >= 0x30a1 && code <= 0x30f6) return String.fromCharCode(code - 0x60)
  return ch
}

export function hasRomanizableScript(text: string): boolean {
  return /[\uac00-\ud7a3\u3040-\u30ff]/.test(text)
}

export function romanizeLine(text: string): string | null {
  if (!hasRomanizableScript(text)) return null
  let out = ''
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    const code = ch.charCodeAt(0)
    if (code >= 0xac00 && code <= 0xd7a3) {
      const s = code - 0xac00
      const ini = Math.floor(s / (21 * 28))
      const med = Math.floor((s % (21 * 28)) / 28)
      const fin = s % 28
      out += INITIALS[ini] + MEDIALS[med] + FINALS[fin]
      i++
      continue
    }
    const h = toHiragana(ch)
    const hNext = i + 1 < text.length ? toHiragana(text[i + 1]) : ''
    if (h === 'っ' && hNext && KANA[hNext]) {
      out += KANA[hNext][0]
      i++
      continue
    }
    if (hNext && KANA[h + hNext]) {
      out += KANA[h + hNext]
      i += 2
      continue
    }
    if (KANA[h]) {
      out += KANA[h]
      i++
      continue
    }
    out += ch
    i++
  }
  const clean = out.replace(/\s+/g, ' ').trim()
  return clean && clean.toLowerCase() !== text.trim().toLowerCase() ? clean : null
}
