import { acapPickFontDisplayName } from '../src/util/AcApFontDisplayName'

describe('acapPickFontDisplayName', () => {
  const simsun = ['simsun', '宋体', '中易宋体', '微软宋体']
  const simfang = [
    'simfang',
    'FangSong',
    'FangSong_GB2312',
    '仿宋',
    '仿宋_GB2312',
    '华文仿宋'
  ]
  const msyh = ['msyh', 'microsoft yahei', 'microsoftyahei', '微软雅黑', '雅黑']
  const msgothic = [
    'msgothic',
    'MS Gothic',
    'ms gothic',
    'ＭＳ ゴシック',
    'MSゴシック'
  ]
  const malgun = [
    'noto-sans-kr',
    'malgun',
    'Malgun Gothic',
    '맑은고딕',
    '맑은 고딕'
  ]

  it('uses the Chinese alias for the zh locale', () => {
    expect(acapPickFontDisplayName(simsun, 'zh')).toBe('宋体')
    expect(acapPickFontDisplayName(simfang, 'zh-CN')).toBe('仿宋')
    expect(acapPickFontDisplayName(msyh, 'zh')).toBe('微软雅黑')
  })

  it('uses the Japanese alias for the ja locale', () => {
    expect(acapPickFontDisplayName(msgothic, 'ja')).toBe('ＭＳ ゴシック')
  })

  it('uses the Korean alias for the ko locale', () => {
    expect(acapPickFontDisplayName(malgun, 'ko')).toBe('맑은고딕')
  })

  it('uses a readable Latin alias for English and other Latin locales', () => {
    expect(acapPickFontDisplayName(simfang, 'en')).toBe('FangSong')
    expect(acapPickFontDisplayName(msyh, 'en')).toBe('microsoft yahei')
    expect(acapPickFontDisplayName(msgothic, 'tr')).toBe('MS Gothic')
    expect(acapPickFontDisplayName(malgun, 'cs')).toBe('Malgun Gothic')
  })

  it('falls back when the catalog has no alias for the locale', () => {
    expect(acapPickFontDisplayName(simsun, 'en')).toBe('simsun')
    expect(acapPickFontDisplayName(simsun, 'ja')).toBe('simsun')
    expect(acapPickFontDisplayName(['arial'], 'zh')).toBe('arial')
    expect(acapPickFontDisplayName([], 'zh')).toBe('')
  })
})
