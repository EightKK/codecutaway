// 要素の種類ごとの名称・色・表示の順序。
import { h, num } from './dom.js';
import { G } from './model.js';

// ---------- 種別 ----------
const KIND = {
  page: ['画面', 'page'],
  comp: ['部品', 'page'],
  event: ['操作', 'event'],
  func: ['関数', 'func'],
  module: ['モジュール', 'func'],
  api: ['API', 'api'],
  table: ['テーブル', 'table'],
  view: ['ビュー', 'view'],
  apig: ['API', 'api'],
  col: ['カラム', 'table'],
  test: ['テスト', 'test'],
};
const LY = {
  controller: ['Controller', 'ctl'],
  service: ['Service', 'svc'],
  repository: ['Repository', 'repo'],
  other: ['Java', 'oth'],
  client: ['画面のJava', 'func'],
};
/** サーバー側の言語。 */
export const lang = () =>
  (G.lg ??= (() => {
    let j = 0;
    let p = 0;
    for (const n of G.r.nodes) {
      if (n.k === 'method') {
        if (/\.py$/.test(n.f || '')) {
          p = 1;
        } else {
          j = 1;
        }
      }
    }
    return j && p ? 'Java・Python' : p ? 'Python' : 'Java';
  })());

export const kd = (n) =>
  n.k === 'method' || n.k === 'class'
    ? n.ly === 'other' && /\.py$/.test(n.f || '')
      ? ['Python', 'oth']
      : LY[n.ly]
    : n.fl
      ? ['ファイル', 'table']
      : n.k === 'view' && n.vk === 2
        ? ['実体化ビュー', 'view']
        : KIND[n.k];
export const color = (n) => `--c:var(--k-${kd(n)[1]})`;
export const badge = (n) => h('span', { cls: 'kd', style: color(n) }, kd(n)[0]);
export const LANES_C = [
  '画面・部品',
  '画面の処理',
  'API',
  'Controller',
  'Service・その他のJava',
  'Repository',
  'テーブル・ビュー',
  'ビューの参照元',
];
export const LANES = [
  '画面・部品',
  '操作・関数',
  'API',
  'Controller',
  'Service・その他のJava',
  'Repository',
  'テーブル・ビュー',
  'ビューの参照元',
];
export const laneOf = (n) =>
  n.srv
    ? n.k === 'module'
      ? 3
      : 4
    : n.k === 'page' || n.k === 'comp'
      ? 0
      : n.k === 'event' || n.k === 'func' || n.k === 'module'
        ? 1
        : n.k === 'api' || n.k === 'apig'
          ? 2
          : n.k === 'method' || n.k === 'class'
            ? n.ly === 'client'
              ? 1
              : n.ly === 'controller'
                ? 3
                : n.ly === 'repository'
                  ? 5
                  : 4
            : 6;
export const base = (p) => (p || '').split('/').pop();
export const file2 = (p) => {
  const q = (p || '').split('/');
  return q
    .slice(/^(index|\[)/.test(q[q.length - 1]) ? -3 : -1)
    .filter((x, i, a) => i > a.length - 3 || x !== 'pages')
    .join('/');
};
export const title = (n) =>
  n.k === 'page'
    ? n.title || (n.w ? n.n : n.route) || n.n
    : n.k === 'api'
      ? (n.m === 'ANY' ? '' : n.m + ' ') + short(n.p) + (n.n.includes('?') ? n.n.slice(n.n.indexOf('?')) : '')
      : n.k === 'apig'
        ? short(n.p)
        : n.k === 'col'
          ? n.cn
          : n.n;
export const jp = (n) => (n.d || '').split('\n')[0].split('。')[0]; // 論理名
export const both = (n) => (n.k === 'col' ? n.cn : n.n) + (jp(n) ? `（${jp(n)}）` : '');
export const sub = (n) =>
  n.k === 'test'
    ? [n.fw, base(n.f)].filter(Boolean).join('　')
    : n.k === 'col'
      ? [jp(n), both(G.N.get(n.t))].filter(Boolean).join('　')
      : n.k === 'apig'
        ? `API ${num(G.mem.get(n.id).length)} 件`
        : n.k === 'class'
          ? (n.d || '').split('\n')[0] || n.g.split('.').slice(0, -1).slice(-2).join('.')
          : n.k === 'page'
            ? n.route || n.f
            : n.k === 'comp'
              ? n.f.replace(/^.*?components\//, '')
              : n.k === 'event'
                ? (n.tag ? `<${n.tag}> ` : '') + file2(n.f)
                : n.k === 'func' || n.k === 'module'
                  ? file2(n.f) + (n.d ? '：' + n.d.split('\n')[0] : '')
                  : (n.d || '').split('\n')[0] ||
                    (n.k === 'method' ? n.g.split('.').slice(0, -1).slice(-2).join('.') : '');
const short = (p) => p.replace(/^\/api(\/v\d+)?(?=\/)/, '');
export const FLOW = new Set(['call', 'ref', 'http', 'has', 'child', 'db', 'view', 'aop', 'pub']);
export const EK = {
  call: '',
  ref: '渡す',
  http: 'リクエスト',
  has: '',
  child: '',
  db: '',
  view: '参照元',
  col: '',
  aop: 'AOP',
  pub: 'イベント',
  emit: '発火',
  nav: '画面遷移',
};
