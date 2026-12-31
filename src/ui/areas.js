// 業務・機能の判定。フォルダ名と依存関係から、クラス・ファイル・テーブルを業務ごとに分ける。ネットワーク図と業務間の依存で使用する。

/** 技術的な役割を表すフォルダ名。業務の名前としては使用しない。 */
const ROLE = new Set(
  `src main java kotlin webapp resources generated gen target build dist static public assets lib libs vendor packages
  package modules module apps app projects services service services-impl com org net dev jp io co example
  backend back-end server frontend front-end front client web www api apis rest graphql controller controllers handler
  handlers endpoint endpoints router routers route routes application usecase usecases use-case domain entity entities
  model models dto dtos vo form forms request requests response responses repository repositories dao mapper mappers
  persistence infrastructure infra adapter adapters port ports in out impl internal external interfaces facade
  component components composables hooks pages page views view screens screen layouts layout templates template ui
  store stores plugins plugin middleware middlewares utils util helper helpers common commons shared core base
  config configuration constants constant enums enum types type exception exceptions error errors i18n locales styles
  theme themes scripts sql db database migration migrations mybatis jooq jpa test tests __tests__`
    .trim()
    .split(/\s+/),
);
/** 複数の業務から使用される共通部品とみなす、依存元の数の下限と、要素の数に対する割合。 */
const COMMON_MIN = 15;
const COMMON_RATE = 0.015;
/** 依存元のうち、1つの業務が占める割合がこの値以上の場合は、共通部品ではなく、その業務の要素とみなす。 */
const OWN_RATE = 0.6;
/** ほかの業務と名前が一致しないフォルダを、独立した業務・機能とみなす条件（要素の数と、要素の依存先のうち、同じフォルダの要素の割合）。 */
const SOLO_MIN = 8;
const SOLO_RATE = 0.4;

export const COMMON = '\n共通部品';
export const REST = '\nその他';
export const areaName = (k) => k.trim();

/** モジュール（src フォルダの上位、または最上位のフォルダ）と、その中のフォルダに分ける。 */
function split(dir) {
  const i = dir.indexOf('src');
  const java = /^(java|kotlin)$/.test(dir[i + 2]) && i >= 0;
  const cut = java ? i : i >= 0 ? i : Math.min(1, dir.length);
  return [dir.slice(0, cut), dir.slice(java ? i + 3 : i >= 0 ? i + 1 : cut)];
}

/** 要素ごとに、業務の候補になるフォルダ名を求める。 */
function names(units) {
  const mods = new Map();
  const info = new Map();
  for (const u of units) {
    if (u.kind === 'table') {
      continue;
    }
    // ソースのファイルがないクラスは、パッケージだけで判定する
    const [mod, dir] = split(u.dir);
    const key = mod.join('/');
    const m = mods.get(key) || mods.set(key, { mod, top: null }).get(key);
    // モジュールの中で共通する上位のフォルダ（com.example など）は、判定に使用しない
    if (!m.top) {
      m.top = dir.slice();
    }
    let i = 0;
    while (i < m.top.length && m.top[i] === dir[i]) {
      i++;
    }
    m.top.length = i;
    info.set(u.id, { m, dir });
  }
  const use = (l) => l.filter((x) => !ROLE.has(x.toLowerCase()) && !/^[[_(]/.test(x));
  for (const x of info.values()) {
    [x.raw] = x.dir = x.dir.slice(x.m.top.length);
    x.raw ||= x.m.mod[x.m.mod.length - 1];
    x.dir = use(x.dir);
    // 名前のあるモジュール（ツール・ライブラリーなど）は、モジュールの名前を優先する
    x.own = use(x.m.mod)[0] || null;
  }
  return info;
}

const words = (s) =>
  s
    .replace(/([a-z\d])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .split(/[^\p{L}\d]+/u);

/**
 * 要素を業務に分ける。edges は [{ s, t }]、writes はテーブルごとの、更新する要素の一覧（Map）。更新する処理の数だけ、同じ要素を繰り返す。
 * 戻り値の of は要素の業務、common は共通部品。どの業務とも関係がない要素は、REST にする。
 */
export function areasOf(units, edges, writes = new Map()) {
  const list = [...units.values()];
  const inn = new Map(list.map((u) => [u.id, []]));
  const near = new Map(list.map((u) => [u.id, []]));
  const next = new Map(list.map((u) => [u.id, []]));
  for (const e of edges) {
    inn.get(e.t).push(e.s);
    next.get(e.s).push(e.t);
    near.get(e.s).push(e.t);
    near.get(e.t).push(e.s);
  }
  const lim = Math.max(COMMON_MIN, Math.ceil(list.length * COMMON_RATE));
  const many = new Set(list.filter((u) => u.kind !== 'table' && inn.get(u.id).length >= lim).map((u) => u.id));
  const info = names(list);
  const of = new Map();
  const main = new Set(); // フォルダ名で業務を特定できた要素

  // 1. 複数のモジュール（画面とサーバーなど）の最上位に現れるフォルダ名を、業務の名前とする
  const at = new Map();
  for (const x of info.values()) {
    for (const n of x.own ? [x.own] : x.dir.slice(0, 1)) {
      (at.get(n) || at.set(n, new Set()).get(n)).add(x.m);
    }
  }
  const key = new Set([...at].filter(([, s]) => s.size > 1).map(([n]) => n));
  const free = [];
  const seed = (id, n) => {
    of.set(id, n);
    main.add(id);
  };
  for (const [id, x] of info) {
    if (x.own) {
      seed(id, x.own);
      continue;
    }
    const n = x.dir.find((d) => key.has(d)) || x.dir.flatMap(words).find((w) => key.has(w));
    if (n) {
      seed(id, n);
    } else if (x.dir.length) {
      free.push([id, x.dir[0]]);
    }
  }
  // 名前が一致するフォルダがない場合は、最上位のフォルダで分ける。common などのフォルダも、1つの機能とする
  if (!key.size && at.size > 1) {
    free.length = 0;
    info.forEach((x, id) => !of.has(id) && x.raw && free.push([id, x.raw]));
  }
  // 2. 残りのフォルダは、フォルダの中の依存が多い場合だけ、独立した業務・機能とする
  const solo = new Map();
  for (const [id, n] of free) {
    (solo.get(n) || solo.set(n, []).get(n)).push(id);
  }
  for (const [n, ids] of solo) {
    const own = new Set(ids);
    const minor = (id) => !many.has(id) && units.get(id).kind !== 'table';
    // ほかの業務から使用されるフォルダもあるため、フォルダからの依存だけで判定する。
    // 多数のクラスを参照する1つの要素に影響されないように、要素ごとの割合を平均する
    const rate = [];
    for (const id of ids.filter(minor)) {
      const out = next.get(id).filter(minor);
      if (out.length) {
        rate.push(out.filter((o) => own.has(o)).length / out.length);
      }
    }
    const mean = rate.reduce((x, y) => x + y, 0) / rate.length;
    if (key.size ? ids.length >= SOLO_MIN && mean >= SOLO_RATE : ids.length > 2) {
      ids.forEach((id) => (key.size ? of.set(id, n) : seed(id, n)));
    }
  }
  // 業務の名前がない構成（層だけで分けたフォルダなど）では、分類しない
  if (new Set(of.values()).size < 2) {
    return { of: new Map(), common: new Set(), names: [] };
  }

  const vote = (ids) => {
    const c = new Map();
    for (const [id, w] of ids) {
      const a = of.get(id);
      if (a) {
        c.set(a, (c.get(a) || 0) + w);
      }
    }
    return [...c].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  };
  // 3. テーブルは、更新する処理が最も多い業務に割り当てる
  for (const [t, ids] of writes) {
    const [a] = vote(ids.map((id) => [id, 1]));
    if (a) {
      of.set(t, a[0]);
    }
  }
  // 4. 残りの要素は、つながりの強い業務に割り当てる。多くの要素が使用する要素との関係は、影響を小さくする
  const rest = list.filter((u) => !of.has(u.id));
  const weight = (id) => 1 / Math.sqrt(Math.max(1, inn.get(id).length));
  for (let i = 0; i < 8; i++) {
    const add = [];
    for (const u of rest) {
      if (!of.has(u.id)) {
        const [a] = vote(
          near
            .get(u.id)
            .filter((id) => !many.has(id))
            .map((id) => [id, weight(id)]),
        );
        if (a) {
          add.push([u.id, a[0]]);
        }
      }
    }
    if (!add.length) {
      break;
    }
    add.forEach(([id, a]) => of.set(id, a));
  }
  // 5. 業務のフォルダになく、複数の業務から使用される要素を、共通部品とする
  const common = new Set();
  for (const id of many) {
    if (!main.has(id)) {
      const v = vote(inn.get(id).map((s) => [s, 1]));
      const sum = v.reduce((a, [, n]) => a + n, 0);
      if (!v.length || v[0][1] < sum * OWN_RATE) {
        common.add(id);
        of.set(id, COMMON);
      } else {
        of.set(id, v[0][0]);
      }
    }
  }
  const size = new Map();
  for (const u of list) {
    const a = of.get(u.id) || of.set(u.id, REST).get(u.id);
    size.set(a, (size.get(a) || 0) + 1);
  }
  const order = [...size].filter(([a]) => a !== COMMON && a !== REST);
  return { of, common, names: order.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([a]) => a) };
}
