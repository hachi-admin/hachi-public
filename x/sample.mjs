/* Sample API answers (shapes from hachi-core src/xpost/store.js and design.js) for tests and screenshots. */
export const budget = { day: { limitMicroJPY: 100e6, reservedMicroJPY: 0, spentMicroJPY: 4e6 }, month: { limitMicroJPY: 1000e6, reservedMicroJPY: 0, spentMicroJPY: 48e6 } };
export const today = { date: '2026-12-26', budget, drafts: [
  { id: 'd1', sourceKind: 'note', angleType: 'discovery', slot: 'night', state: 'ready', validation: { ok: true }, review: { decision: 'selected', score: 8, reason: '具体値が先頭にあり、記事の入口として強い' },
    body: '検索の6割超がクリックされず終わる中、noteはAI検索からの流入が期待値の約4倍（ヴァリューズ×note調査）。要約で抜かれる記事と最後まで開かれる記事の差を一次データで検証しました。\nhttps://note.com/hachi/n/n84a2c #AI検証' },
  { id: 'd2', sourceKind: 'standalone', skillId: 'standalone-mini-verify', slot: 'noon', state: 'ready', validation: { ok: true }, review: { decision: 'selected', score: 7.5, reason: '数字の比較が1枚で伝わる' },
    body: '短文生成のモデル選び、入力/出力単価（1M tok）を比べると差は8倍あります。\n・3.1 Pro: $2.00 / $12.00\n・3 Flash: $0.50 / $3.00\n・3.1 Flash-Lite: $0.25 / $1.50\n構造が決まった短文はFlash-Liteで月数十円、深い調査だけ上位へ分けるのが堅実です。' },
] };
export const notes = { days: 30, articles: [
  { articleId: 'a1', title: '検索の6割がゼロクリック時代、noteがAI検索から4倍読まれる理由', publishedAt: '2026-12-25T11:00:00Z', noteKey: 'n84a2c', noteUrl: 'https://note.com/hachi/n/n84a2c', draft: { id: 'd1', state: 'ready', angleType: 'discovery', slot: 'night' }, likes: { now: 31, d1: 18, d7: null } },
  { articleId: 'a2', title: '生成AIの請求書を半分にした3つの設定', publishedAt: '2026-12-23T11:00:00Z', noteKey: null, noteUrl: null, draft: null, likes: null },
  { articleId: 'a3', title: '海外の個人開発者はなぜ「小さく売る」のか', publishedAt: '2026-12-18T11:00:00Z', noteKey: 'n1f0e9', noteUrl: 'https://note.com/hachi/n/n1f0e9', draft: { id: 'd0', state: 'posted', angleType: 'question', slot: 'night', postedAt: '2026-12-18T12:10:00Z' }, likes: { now: 64, d1: 22, d7: 51 } },
] };
export const design = { recent: { days: 7, made: 28, selected: 12, rejected: 16, adoptionRate: 0.43, meanSelectedScore: 7.6 }, design: {
  version: '2026-12-24', concept: 'X 単体で役に立つ短文を毎日出し、note の公開時には初速の入口になります。宣伝だけのアカウントにはしません（独立2 : note 連携1）。',
  tone: ['です・ます調で落ち着いて書きます', '数字と出典で語り、誇張しません', '使っていないものを使ったように書きません'],
  noteAngles: [{ id: 'discovery', label: '意外な発見', shape: '常識とのズレや検証で出た具体値1つ → 一言の見立て → note URL', fits: '検証・比較・トレンド考察（主力）' }, { id: 'takeaway', label: '持ち帰り', shape: '比較表・チェックリスト・手順の要点 → 誰の役に立つか → note URL', fits: '実用・ハウツー・まとめ' }, { id: 'question', label: '問い', shape: 'いま起きている現象への素朴な疑問1文 → 記事で確かめた結論の入口 → note URL', fits: '社会現象・論考' }],
  standaloneSkills: [{ id: 'standalone-trend-lens', label: 'AI・トレンド1行視点', perWeek: 7, slots: ['morning'] }, { id: 'standalone-mini-verify', label: 'ミニ検証1枚', perWeek: 5, slots: ['noon', 'night'] }, { id: 'standalone-reader-question', label: '読者への問いかけ', perWeek: 2, slots: ['noon', 'night'] }],
  slotRule: 'note 公開日は夜を note 連携に譲り、独立発信の②③は昼に回します。',
  rules: { maxWeightedLength: 280, hashtags: { min: 0, max: 2 }, minSelectScore: 6, expiresHours: 48 }, budget: { monthlyYen: 1000, dailyYen: 100 },
  decisions: [{ id: 'D1', date: '2026-12-23', text: 'note の届け口と独立した発信アプリの両方として作り直します。' }, { id: 'D3', date: '2026-12-24', text: '型・規則・頻度・予算は Tandem で決め、1本ごとの採用は選び役が決めます。' }, { id: 'D7', date: '2026-12-24', text: '独立発信は1日2本・週14本（視点7・検証5・問い2）です。' }],
} };
export const history = { days: 30, budget, usageMicroJPY: 52e6, selection: { made: 96, selected: 41, rejected: 55, adoptionRate: 0.43 },
  posted: Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${String(13 + i).padStart(2, '0')}`, note: i % 3 === 0 ? 1 : 0, standalone: i % 4 === 3 ? 1 : 2 })) };
