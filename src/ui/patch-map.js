// Git・SVN・CVS の差分の変更箇所を、解析結果の要素に対応付ける。
import { want } from '../common/filter.js';
import { applyDiff, parseDiff } from './patch.js';
import { SQL, Text, declared } from './patch-text.js';
import { G, closure } from './model.js';

/** 影響調査の対象にしないファイル（文書、スタイル、画像など）。 */
const OTHER =
  /\.(md|txt|adoc|rst|css|scss|sass|less|styl|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|eot|pdf|xlsx?|docx?|pptx?|lock)$|(^|\/)(\.(gitignore|gitattributes|editorconfig|prettierrc[^/]*|prettierignore|eslintrc[^/]*)|package-lock\.json|pnpm-lock\.yaml|LICENSE|CODEOWNERS)$/i;
const isInit = (n) => /\.(<init>|<clinit>|__init__)\(/.test(n.id);

/**
 * 差分を要素に対応付ける。
 * targets：調査の対象にする要素の ID、rows：確認が必要な変更 { f, l, t：内容, m：理由, users：参照している要素 }、
 * skip：対象外の変更の件数、files：ファイルの件数、checked：差分とソースが一致することを確認したか
 */
export function mapDiff(text) {
  const files = parseDiff(text);
  const cx = {
    files,
    targets: new Map(),
    rows: [],
    skip: { test: 0, other: 0, same: 0 },
    unit: unitIndex(),
    texts: new Map(),
  };
  cx.place = placeOf(files);
  for (const f of files) {
    mapFile(cx, f);
  }
  dropCovered(cx);
  addUsers(cx);
  return {
    targets: [...cx.targets.keys()],
    rows: cx.rows,
    skip: cx.skip,
    files: files.length,
    checked: !G.r.nosrc,
  };
}

const knownFiles = () =>
  new Set([
    ...Object.keys(G.r.files),
    ...G.byFile.keys(),
    ...(G.r.tests?.list || []).map((t) => t.f),
    ...(G.r.deps?.u || []).map((u) => u[1]),
  ]);

/**
 * 差分のパスを、解析結果のパスに変換する処理を求める。
 * 差分のパスはリポジトリの最上位を基準にするため、解析したフォルダがその下または上にある場合は、先頭の部分が異なる。
 */
function placeOf(files) {
  const known = knownFiles();
  const votes = new Map();
  const vote = (key, f, to) => {
    const v = votes.get(key) || votes.set(key, [0, 0]).get(key);
    v[0] += f.hunks.length && G.r.files[to] !== undefined && applyDiff(f, G.r.files[to]) ? 1 : 0;
    v[1]++;
  };
  const byName = new Map();
  for (const k of known) {
    const n = k.split('/').pop();
    (byName.get(n) || byName.set(n, []).get(n)).push(k);
  }
  for (const f of files) {
    const p = f.to;
    for (const k of (p && byName.get(p.split('/').pop())) || []) {
      if (k === p) {
        vote('0', f, k);
      } else if (k.endsWith('/' + p)) {
        vote('+' + k.slice(0, -p.length), f, k);
      } else if (p.endsWith('/' + k)) {
        vote('-' + p.slice(0, -k.length), f, k);
      }
    }
  }
  const [best] = [...votes].sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1] || a[0].length - b[0].length);
  const key = best?.[0] || '0';
  return (p) =>
    key[0] === '+' ? key.slice(1) + p : key[0] === '-' && p.startsWith(key.slice(1)) ? p.slice(key.length - 1) : p;
}

function mapFile(cx, f) {
  const { rows, skip, place } = cx;

  const path = f.to || f.from;
  const row = (m, o = {}) => rows.push({ f: path, l: 0, t: '', m, ...o });
  if (want.test(path)) {
    skip.test++;
    return;
  }
  if (OTHER.test(path)) {
    skip.other++;
    return;
  }
  if (f.combined) {
    row('マージの差分には対応していません。マージ前のブランチとの差分を使用してください。');
    return;
  }
  if (f.context) {
    row('コンテキスト形式の差分には対応していません。-c を -u に変更して、差分を作成し直してください。');
    return;
  }
  if (!f.to) {
    row('ファイルを削除しています。使用していた処理を確認してください。');
    return;
  }
  if (f.bin) {
    row('バイナリーファイルのため、変更の内容を確認できません。');
    return;
  }
  if (!f.hunks.length) {
    // 名前とアクセス権だけの変更
    skip.same++;
    return;
  }
  const own = place(path);
  const source = G.r.files[own];
  const d = f.broken ? null : applyDiff(f, source);
  if (!d) {
    row(
      f.broken
        ? '差分が途中で切れています。差分の全体を使用してください。'
        : '差分と、解析したソースの内容が一致しません。差分の変更後と同じ状態のソースを解析してください。',
    );
    return;
  }
  const mx = Object.assign(Object.create(cx), {
    path,
    own,
    row,
    now: new Text(d.now, path),
    old: new Text(d.old, path),
    whole: source !== undefined || !f.from,
    hits: 0,
  });
  const before = rows.length;
  mapImports(mx);
  for (const b of d.blocks) {
    mapBlock(mx, b);
  }
  if (!mx.hits && rows.length === before) {
    skip.same++;
  }
}

/** 同じ名前の参照先が変わった import。ファイルの移動による変更は除く。 */
function mapImports(mx) {
  const { now, old, files } = mx;
  const plain = (s) => s.replace(/^([.~@]+\/)+/, '').replace(/(?<=\w)\.(?=\w)/g, '/');
  const moved = (a, b) =>
    files.some((f) => {
      const [p, q] = [f.from, f.to].map((x) => (x || '').replace(/(\/index|\/__init__)?\.\w+$/, ''));
      return f.renamed && `/${p}`.endsWith(`/${plain(a)}`) && `/${q}`.endsWith(`/${plain(b)}`);
    });
  for (const [name, x] of now.imports().names) {
    const o = old.imports().names.get(name);
    if (o && o.from !== x.from && !moved(o.spec, x.spec)) {
      outside(mx, x.line);
    }
  }
}

const range = ([a, b]) => Array.from({ length: b - a }, (_, i) => a + i);

function mapBlock(mx, { a, b }) {
  const { now, old, path } = mx;
  if (old.code(...a) === now.code(...b)) {
    return;
  }
  const code = (t, r) => range(r).filter((n) => t.hasCode(n) && !t.imports().lines.has(n));
  const added = code(now, b);
  const removed = code(old, a);
  const gone = removed.filter((n) => {
    const name = declared(old.line(n), path);
    return name && !declares(now, name, path);
  });
  for (const n of gone) {
    mx.row('処理を削除したか、名前を変更しています。以前の呼び出し元を確認してください。', {
      t: old.line(n).trim(),
      old: n,
    });
  }
  if (SQL.test(path)) {
    // 変更前からあるカラムか
    mx.had = new Set(removed.map((n) => headName(old.line(n))));
    for (const n of added.length ? added : removed) {
      mapSql(mx, n, added.length ? null : b[0]);
    }
    return;
  }
  if (added.length) {
    for (const n of added) {
      mapLine(mx, n, n);
    }
  } else if (removed.length) {
    // 削除だけの変更。前後の行の両方を含む要素を対象にする。アノテーションの削除は、直後の宣言を対象にする
    if (/^\s*@/.test(old.line(removed[0])) && regionsAt(mx, b[1], b[1]).length) {
      mapLine(mx, b[1], b[1], old.line(removed[0]));
    } else if (regionsAt(mx, b[0] - 1, b[1]).length || !gone.length) {
      mapLine(mx, b[0] - 1, b[1], old.line(removed[0]));
    }
  }
}

function declares(t, name, path) {
  const m = (t.names ??= new Set(range([1, t.lines + 1]).map((n) => declared(t.line(n), path))));
  return m.has(name);
}

const add = (mx, id, at) => {
  mx.hits++;
  if (!mx.targets.has(id)) {
    mx.targets.set(id, { f: mx.path, l: at });
  }
};

/** ファイルに含まれるメソッド・関数・操作の範囲。直前のアノテーションを含む。 */
function regions(mx) {
  const { own, now } = mx;
  return mx.texts.get(own) || mx.texts.set(own, collect(own, now)).get(own);
}
function collect(own, now) {
  const all = G.byFile.get(own) || [];
  const span = (n) => ({ n, a: now.annotationStart(n.l), b: n.e });
  const units = [...new Set(all.map((n) => G.gid.get(n.id)))]
    .map((id) => id && G.N.get(id))
    .filter((n) => n && n.f === own && /^(class|module|page|comp)$/.test(n.k))
    .map(span);
  // レコードのアクセサーなど、クラスの宣言と同じ行にあるメソッドは、クラスの一部とみなす
  const heads = new Set(units.filter((u) => u.n.k === 'class').map((u) => u.n.l));
  const pick = (k) => all.filter((n) => k.test(n.k) && n.e >= n.l && !(n.k === 'method' && heads.has(n.l))).map(span);
  return { units, body: pick(/^(method|func|event)$/), api: pick(/^api$/), tables: pick(/^(table|view)$/) };
}
/** from から to までの行をすべて含む、最も小さい範囲の要素。 */
function smallest(l, from, to) {
  const hit = l.filter((r) => r.a <= from && to <= r.b);
  const size = Math.min(...hit.map((r) => r.b - r.a));
  return hit.filter((r) => r.b - r.a === size).map((r) => r.n);
}
const regionsAt = (mx, from, to) => {
  const r = regions(mx);
  const l = smallest(r.body, from, to);
  return l.length ? l : smallest(r.api, from, to);
};

/** 変更した行を要素に対応付ける。text は、行を削除した場合の、削除した内容。 */
function mapLine(mx, from, to, text) {
  const l = regionsAt(mx, from, to);
  if (l.length) {
    for (const n of l) {
      if (isInit(n) && !G.inn.get(n.id).length) {
        outside(mx, from, to, text);
      } else {
        add(mx, n.id, from);
      }
    }
    return;
  }
  const [t] = smallest(regions(mx).tables, from, to);
  if (t) {
    add(mx, (text === undefined && columnAt(t, mx.now.line(from))) || t.id, from);
    return;
  }
  if (/\.xml$/i.test(mx.path) && mapFragment(mx, from, to)) {
    return;
  }
  outside(mx, from, to, text);
}

/** メソッドの外の変更。クラスまたはファイルの全体を対象にする。 */
function outside(mx, from, to = from, text = mx.now.line(from)) {
  const { units } = regions(mx);
  const [n] = [...smallest(units, from, to), ...units.map((u) => u.n)];
  if (n) {
    add(mx, n.id, from);
    mx.unit.wide.add(n.id);
    return;
  }
  mx.missed ??= new Set();
  if (!mx.missed.has(mx.path)) {
    mx.missed.add(mx.path);
    const users = mx.unit.users(mx.own);
    mx.row(
      users.length
        ? '解析結果に、対応する処理がありません。次のファイル・クラスが参照しています。'
        : want.file(mx.path) && !/\.(ya?ml|properties|json|xml)$/i.test(mx.path)
          ? '解析結果に、対応する処理がありません。'
          : '設定などのファイルです。変更による影響を確認してください。',
      { l: from, t: text.trim(), users },
    );
  }
}

/** MyBatis の <sql> の変更。<include> で使用している SQL を対象にする。 */
function mapFragment(mx, from, to) {
  const xml = mx.now.blank();
  const [pos, end] = [mx.now.at(from), mx.now.at(to)];
  let id = null;
  for (const m of xml.matchAll(/<sql\b[^>]*?\bid\s*=\s*"([^"]+)"[^>]*>[\s\S]*?<\/sql>/g)) {
    if (m.index <= pos && end <= m.index + m[0].length) {
      id = m[1];
    }
  }
  if (!id) {
    return false;
  }
  const done = new Set();
  let found = false;
  const use = (name) => {
    if (done.has(name)) {
      return;
    }
    done.add(name);
    for (const [f, text] of Object.entries(G.r.files)) {
      if (!/\.xml$/i.test(f) || !text.includes(name)) {
        continue;
      }
      const t = new Text(text, f);
      for (const m of t.blank().matchAll(/<include\b[^>]*?\brefid\s*=\s*"([^"]+)"/g)) {
        if (m[1].split('.').pop() !== name) {
          continue;
        }
        const line = t.lineAt(m.index);
        const l = smallest(collect(f, t).body, line, line);
        for (const n of l) {
          add(mx, n.id, from);
          found = true;
        }
        const outer = l.length ? null : /[\s\S]*<sql\b[^>]*?\bid\s*=\s*"([^"]+)"/.exec(t.blank().slice(0, m.index));
        if (outer) {
          use(outer[1]);
        }
      }
    }
  };
  use(id);
  return found;
}

// ---------- SQL ----------
/** 行の先頭にある名前。 */
const headName = (line) => /^\s*,?\s*["`[]?([\w\u0080-\uffff$#]+)/.exec(line)?.[1].toLowerCase();
const flat = (s) => s.toLowerCase().replace(/_/g, '');
/** 行に名前があるカラム。Python のモデルなどでは、変数名または引数の名前で探す。 */
function columnAt(t, line, had) {
  if (SQL.test(t.f || '')) {
    const name = headName(line);
    return name && (had?.has(name) || !required(line)) ? columnId(t, name) : null;
  }
  const words = new Set((line.match(/[\w\u0080-\uffff]+/g) || []).map(flat));
  const l = t.cols.filter((c) => words.has(flat(c.n)));
  return l.length === 1 ? columnId(t, l[0].n) : null;
}
const columnId = (t, name) => {
  const c = t.cols.find((x) => x.n.toLowerCase() === name.toLowerCase());
  return c && G.N.has(`k:${t.n}.${c.n}`) ? `k:${t.n}.${c.n}` : null;
};
/** 既定値がない必須のカラムか。値を設定していない登録の処理にも影響するため、テーブルを対象にする。 */
const required = (s) =>
  /\bnot\s+null\b|\bprimary\s+key\b/i.test(s) &&
  !/\b(default|identity|generated|(big|small)?serial|auto_increment)\b/i.test(s);

const NAME = String.raw`((?:["\`[]?[\w\u0080-\uffff$#]+["\`\]]?\s*\.\s*)*["\`[]?[\w\u0080-\uffff$#]+["\`\]]?)`;
const IF = String.raw`(?:if\s+(?:not\s+)?exists\s+)?`;
const TABLE = [
  `^alter\\s+(?:foreign\\s+)?(?:table|materialized\\s+view|view)\\s+${IF}(?:only\\s+)?${NAME}`,
  `^create\\s+(?:or\\s+(?:replace|alter)\\s+)?(?:\\w+\\s+){0,3}?(?:table|view)\\s+${IF}${NAME}`,
  `^create\\s+(?:unique\\s+|clustered\\s+|nonclustered\\s+|bitmap\\s+)*index\\s[\\s\\S]*?\\bon\\s+(?:only\\s+)?${NAME}`,
  `^create\\s+(?:or\\s+replace\\s+)?(?:constraint\\s+)?trigger\\s[\\s\\S]*?\\bon\\s+${NAME}`,
  `^drop\\s+(?:table|materialized\\s+view|view)\\s+${IF}${NAME}`,
].map((x) => new RegExp(x, 'i'));
const parts = (s) => s.split('.').map((x) => x.trim().replace(/^["`[]|["`\]]$/g, ''));

function tableOf(name) {
  const p = parts(name);
  const at = (k) => k.toLowerCase();
  const l = G.r.nodes.filter((n) => n.k === 'table' || n.k === 'view');
  return (
    l.find((n) => at(n.n) === at(p.slice(-2).join('.'))) ||
    l.find((n) => at(n.n) === at(p.at(-1))) ||
    // スキーマを特定できない場合は、同じ名前のテーブルが 1 つだけのときに限り対応付ける
    ((x) => (x.length === 1 ? x[0] : null))(l.filter((n) => at(n.n.split('.').pop()) === at(p.at(-1))))
  );
}

/** SQL ファイルの変更した行を、テーブル・カラムに対応付ける。gap は、行を削除した場合の、変更後の位置。 */
function mapSql(mx, n, gap) {
  const { now, old } = mx;
  const t = gap === null ? now : old;
  const [from, to] = gap === null ? [n, n] : [gap - 1, gap];
  const inside = regionsAt(mx, from, to);
  if (inside.length) {
    inside.forEach((x) => add(mx, x.id, from));
    return;
  }
  const [def] = smallest(regions(mx).tables, from, to);
  if (def) {
    add(mx, (gap === null && columnAt(def, now.line(n), mx.had)) || def.id, from);
    return;
  }
  mx.done ??= new Set();
  for (const s of t.statements(n)) {
    const key = `${gap === null}:${s.from}:${s.to}`;
    if (mx.done.has(key)) {
      continue;
    }
    mx.done.add(key);
    const at = { l: gap === null ? s.from : 0, t: t.line(s.from).trim() };
    if (/^(comment\s+on|grant|revoke|set|begin|commit|analyze|vacuum)\b/i.test(s.text)) {
      // 論理名・権限など、処理に影響しない文
      continue;
    }
    const name = TABLE.map((re) => re.exec(s.text)?.[1]).find(Boolean);
    const table = name && tableOf(name);
    if (table) {
      const cols = /^alter/i.test(s.text) ? columnsOf(table, s.text) : null;
      for (const id of cols || [table.id]) {
        add(mx, id, at.l || from);
      }
    } else {
      mx.row(
        name
          ? `テーブル「${parts(name).join('.')}」が、解析結果にありません。使用している処理を確認してください。`
          : /^(insert|update|delete|merge)\b/i.test(s.text)
            ? 'データの登録・更新・削除です。値を使用している処理を確認してください。'
            : `${mx.whole ? '' : '差分に含まれる範囲では、'}対応するテーブルを特定できません。`,
        at,
      );
    }
  }
}

/** ALTER TABLE で変更するカラム。特定できない場合は null（テーブルの全体を対象にする）。 */
function columnsOf(table, sql) {
  const body = sql.replace(TABLE[0], '').replace(/^\s*with\s+(no)?check\b/i, '');
  // かっこの外側のカンマで、指定ごとに分ける
  const items = [''];
  let depth = 0;
  for (const c of body) {
    depth += c === '(' ? 1 : c === ')' ? -1 : 0;
    if (c === ',' && !depth) {
      items.push('');
    } else {
      items[items.length - 1] += c;
    }
  }
  const out = [];
  for (const x of items) {
    const m = new RegExp(
      `^\\s*(add|alter|modify|change|rename)\\s+(column\\s+)?${IF}["\`[]?([\\w\\u0080-\\uffff$#]+)["\`\\]]?(?:\\s+to\\s+["\`[]?([\\w\\u0080-\\uffff$#]+))?`,
      'i',
    ).exec(x);
    const word =
      !m?.[2] && /^(constraint|primary|foreign|unique|check|index|key|to|table|partition|column)$/i.test(m?.[3]);
    const id =
      m && !word && !m[4] && !/^change$/i.test(m[1]) && !(/^add$/i.test(m[1]) && required(x)) && columnId(table, m[3]);
    if (!id) {
      return null;
    }
    out.push(id);
  }
  return out;
}

// ---------- 仕上げ ----------
/** クラス・ファイルの間の参照。 */
function unitIndex() {
  const { u = [], e = [] } = G.r.deps || {};
  const by = new Map();
  u.forEach(([id, f], i) => {
    for (const k of [id, 'p:' + f]) {
      (by.get(k) || by.set(k, []).get(k)).push(i);
    }
  });
  const inn = new Map();
  for (const [s, t] of e) {
    (inn.get(t) || inn.set(t, new Set()).get(t)).add(s);
  }
  const of = (key) => {
    const own = by.get(key) || [];
    const ids = new Set(own.flatMap((i) => [...(inn.get(i) || [])]));
    own.forEach((i) => ids.delete(i));
    return [...ids].map((i) => ({ id: u[i][0], f: u[i][1], known: G.N.has(u[i][0]) }));
  };
  return { users: (f) => of('p:' + f), usersOf: of, wide: new Set() };
}

/** クラス・ファイル・テーブルの全体が対象の場合に、含まれる要素を除く。 */
function dropCovered(cx) {
  for (const id of [...cx.targets.keys()]) {
    const n = G.N.get(id);
    const top = n.k === 'col' ? n.t : G.gid.get(id);
    if (top && top !== id && cx.targets.has(top)) {
      cx.targets.delete(id);
    }
  }
}

/** 呼び出しの関係だけでは影響を特定できない対象について、参照しているクラス・ファイルを示す。 */
function addUsers(cx) {
  for (const [id, at] of cx.targets) {
    const n = G.N.get(id);
    const wide = cx.unit.wide.has(id);
    if (
      !/^(method|func|class|module|comp)$/.test(n.k) ||
      (!wide && (n.en || G.inn.get(id).some((e) => e.k !== 'has')))
    ) {
      continue;
    }
    const reached = new Set([...closure([id], -1).keys()].flatMap((i) => [i, G.gid.get(i)]));
    const unit = G.gid.get(id) || id;
    const users = cx.unit.usersOf(unit).filter((x) => !reached.has(x.id) && x.id !== unit);
    if (users.length || !wide) {
      cx.rows.push({
        f: at.f,
        l: at.l,
        t: '',
        id,
        m: users.length
          ? '呼び出しの関係だけでは、影響範囲を特定できません。次のファイル・クラスも参照しています。'
          : '呼び出し元を特定できません。フレームワークや設定ファイルから呼び出していないかを確認してください。',
        users,
      });
    }
  }
}
