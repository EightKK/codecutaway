// 解析結果の診断。つながった割合を段階ごとに計算し、つながらない原因と対処を判定する。

/** 対応していない、または一部だけに対応しているライブラリー。[定義ファイルの検索語, 名称, 区分, 影響] */
const LIBS = [
  [
    /"react"\s*:/,
    'React',
    '画面',
    '画面の部品と操作（onClick など）には対応していません。API の呼び出しも、一部を検出できない場合があります。',
  ],
  [/"@angular\/core"\s*:/, 'Angular', '画面', 'テンプレートの部品と操作には対応していません。'],
  [/"svelte"\s*:/, 'Svelte', '画面', '.svelte のファイルは解析していません。'],
  [
    /"@apollo\/client"|"graphql-request"|"urql"|"@vue\/apollo-composable"/,
    'GraphQL のクライアント',
    '画面',
    '画面から GraphQL の処理への呼び出しは、つながりません。',
  ],
  [/"@trpc\/client"/, 'tRPC', '画面', '画面から tRPC の処理への呼び出しは、つながりません。'],
  [/"socket\.io-client"/, 'Socket.IO', '画面', 'WebSocket の通信は、つながりません。'],
  [
    /"express"\s*:|"@nestjs\/core"\s*:|"fastify"\s*:|"koa"\s*:|"hono"\s*:/,
    'Express・NestJS・Fastify など',
    'サーバー',
    'Node.js のサーバーの API 定義には対応していません（Nuxt の server を除く）。',
  ],
  [/io\.micronaut/, 'Micronaut', 'サーバー', 'API の定義には対応していません。'],
  [/io\.vertx/, 'Vert.x', 'サーバー', 'API の定義には対応していません。'],
  [/io\.ktor/, 'Ktor', 'サーバー', 'API の定義には対応していません。'],
  [
    /^\s*["']?(tornado|sanic|aiohttp|falcon|bottle|litestar)\b/im,
    'Tornado・Sanic・aiohttp など',
    'サーバー',
    'API の定義には対応していません。',
  ],
  [/org\.seasar\.doma/, 'Doma', 'DB アクセス', 'DAO のアノテーションと SQL ファイルには対応していません。'],
  [/org\.seasar\.dbflute|dbflute/i, 'DBFlute', 'DB アクセス', 'ConditionBean と外出し SQL には対応していません。'],
  [/org\.seasar\.(container|extension|teeda|dao)/, 'Seasar2', 'DB アクセス', 'S2JDBC・S2Dao には対応していません。'],
  [/org\.jdbi/, 'Jdbi', 'DB アクセス', 'SQL Object には対応していません。'],
  [/io\.ebean/, 'Ebean', 'DB アクセス', 'Ebean の問い合わせには対応していません。'],
  [
    /"typeorm"|"sequelize"|"knex"|"kysely"|"mikro-orm"/,
    'TypeORM・Sequelize・Knex など',
    'DB アクセス',
    'テーブルの操作には対応していません。',
  ],
  [
    /"mongoose"|"mongodb"|data-mongodb|^\s*["']?(pymongo|motor|mongoengine)\b/im,
    'MongoDB',
    'DB アクセス',
    'コレクションの操作は、一部だけに対応しています。',
  ],
  [
    /"@aws-sdk\/(client|lib)-dynamodb"|dynamodb-enhanced|AWS::DynamoDB::Table/,
    'DynamoDB',
    'DB アクセス',
    'テーブルの操作には対応していません。',
  ],
];
/** ソースに含まれる未対応のものを調べる。 */
export function scan(metas, seen = {}) {
  const libs = [];
  for (const [re, n, k, d] of LIBS) {
    const f = metas.find((x) => re.test(x.text));
    if (f) {
      libs.push({ n, k, d, f: f.path });
    }
  }
  return {
    libs,
    langs: Object.entries(seen).sort((a, b) => b[1] - a[1]),
    maven: metas.some((x) => /pom\.xml$/.test(x.path)),
    gradle: metas.some((x) => /build\.gradle/.test(x.path)),
  };
}

/** 末尾が一致する URL か。可変の部分は、どの値とも一致するものとする。 */
const like = (k, q) => {
  const a = k.split('/');
  const b = q.split('/').slice(1);
  if (a.length <= b.length) {
    return false;
  }
  return b.every((x, i) => {
    const y = a[a.length - b.length + i];
    return x === y || x.includes('{}') || y.includes('{}');
  });
};
const norm = (u) =>
  u
    .replace(/\{[^}]*\}/g, '{}')
    .split(/[?#]/)[0]
    .replace(/(.)\/$/, '$1');
/** API の URL を含むのに、呼び出しとして認識できなかった関数を、書き方ごとにまとめる。 */
export function unknownCalls(lits, { eps, urls, called, conf }) {
  if (!lits?.length) {
    return [];
  }
  const known = [...new Set([...urls].map(norm))];
  const g = new Map();
  const P = eps.map((e) => [norm(e.p), e]);
  const set = new Set((conf.calls || []).map((x) => x.fn));
  const hit = (u) => {
    const q = norm(u.startsWith('/') || u.startsWith('{') ? u : '/' + u).replace(/^\{\}(?=\/)/, '');
    if (q.length < 4) {
      return null;
    }
    const same = P.filter(([p]) => p === q);
    if (same.length) {
      return { q, e: same.map((x) => x[1]) };
    }
    const tail = q.split('/').length > 2 ? P.filter(([p]) => p.endsWith(q)) : [];
    return tail.length && tail.length < 5 ? { q, e: tail.map((x) => x[1]) } : null;
  };
  for (const x of lits) {
    if (x.fn && [...set].some((s) => x.fn === s || x.fn.endsWith('.' + s))) {
      continue;
    }
    const q = norm(x.u.startsWith('/') || x.u.startsWith('{') ? x.u : '/' + x.u).replace(/^\{\}(?=\/)/, '');
    const q2 = /\/$/.test(x.u) ? q + '/{}' : q;
    if (known.some((k) => like(k, q) || like(k, q2) || (q2 !== q && k.includes(q + '/')))) {
      continue;
    }
    if (P.length) {
      const m = (q2 !== q && hit(x.u + '{x}')) || hit(x.u);
      if (!m || m.e.every((e) => called.has(e.id))) {
        continue;
      }
    } else if (!/^\/?(api|rest|v\d+)\//.test(x.u) || !x.fn) {
      continue;
    }
    const k = (x.fn || '') + '\n' + (x.a || '');
    const o = g.get(k) || g.set(k, { fn: x.fn, a: x.a, n: 0, us: new Set(), ex: [] }).get(k);
    o.n++;
    o.us.add(q);
    if (o.ex.length < 5) {
      o.ex.push({ u: x.u, f: x.cl ? x.cl[0] : x.f, l: x.cl ? x.cl[1] : x.l });
    }
  }
  return [...g.values()]
    .map((o) => ({ fn: o.fn, a: o.a, n: o.n, u: o.us.size, ex: o.ex }))
    .filter((o) => o.fn || o.n > 0)
    .sort((a, b) => (b.fn ? 1 : 0) - (a.fn ? 1 : 0) || b.u - a.u)
    .slice(0, 30);
}

/** 対応する API がないリクエストについて、URL の先頭の違いを調べる。末尾が一致する API を探し、最も多くの URL に当てはまる置き換えを選択する。 */
export function prefixes(miss, eps) {
  const T = new Map();
  for (const p of new Set(eps.map((e) => e.p.replace(/(.)\/$/, '$1')))) {
    const q = p.split('/').slice(1);
    for (let j = 0; j <= 4 && j < q.length; j++) {
      const k = norm('/' + q.slice(j).join('/'));
      (T.get(k) || T.set(k, []).get(k)).push(
        q
          .slice(0, j)
          .map((x) => '/' + x)
          .join(''),
      );
    }
  }
  const nu = new Map();
  for (const u of miss) {
    nu.set(norm(u), (nu.get(norm(u)) || 0) + 1);
  }
  let rest = [...new Set(miss.map(norm))].filter((u) => /[a-z]/i.test(u));
  const out = [];
  const all = rest.length;
  while (rest.length && out.length < 5) {
    const g = new Map();
    for (const u of rest) {
      const s = u.split('/').slice(1);
      const seen = new Set();
      for (let i = 0; i <= 4 && i < s.length; i++) {
        const t = '/' + s.slice(i).join('/');
        if (!/[a-z]/i.test(t)) {
          continue;
        }
        for (const to of T.get(t) || []) {
          const from = s
            .slice(0, i)
            .map((x) => '/' + x)
            .join('');
          if (from === to || from.includes('{')) {
            continue;
          }
          const k = from + '\n' + to;
          if (seen.has(k)) {
            continue;
          }
          seen.add(k);
          const o = g.get(k) || g.set(k, { from, to, us: [], w: 0 }).get(k);
          o.us.push(u);
          o.w += s.length - i;
        }
      }
    }
    const b = [...g.values()]
      .filter((o) => o.us.length > 1 || (all < 4 && o.w > 1))
      .sort(
        (a, c) => c.us.length - a.us.length || c.w - a.w || a.from.length + a.to.length - c.from.length - c.to.length,
      )[0];
    if (!b) {
      break;
    }
    out.push({
      from: b.from,
      to: b.to,
      n: b.us.reduce((a, u) => a + nu.get(u), 0),
      ex: b.us.slice(0, 3),
      us: new Set(b.us),
    });
    const s = new Set(b.us);
    rest = rest.filter((u) => !s.has(u));
  }
  return out;
}

/** 段階ごとの割合と、原因・対処。 */
export function diagnose(r, x) {
  const cx = { r, x };
  measure(cx);
  return findCauses(cx);
}

/** 段階ごとのつながった割合を計算する。 */
function measure(cx) {
  const { r, x } = cx;

  const N = new Map(r.nodes.map((n) => [n.id, n]));
  const out = new Map();
  for (const e of r.edges) {
    (out.get(e.s) || out.set(e.s, []).get(e.s)).push(e);
  }
  const cnt = (f) => r.nodes.filter(f).length;
  const I = (...k) => r.issues.filter((i) => k.includes(i.k));
  const st = r.stat;
  const isF = (f) => /\.(vue|[cm]?[jt]sx?|html?|jsp|jspx|jspf|ftl|tag|xhtml)$/i.test(f || '');
  const apis = r.nodes.filter((n) => n.k === 'api' && !n.xt);
  const ext = cnt((n) => n.k === 'api' && n.xt);
  const pages = r.nodes.filter((n) => n.k === 'page');
  const tables = r.nodes.filter((n) => (n.k === 'table' || n.k === 'view') && !n.fl);
  const reach = (id, ok) => {
    const s = new Set([id]);
    const q = [id];
    while (q.length) {
      for (const e of out.get(q.pop()) || []) {
        if (ok(e)) {
          return true;
        }
        if (e.k === 'nav' || e.k === 'db' || s.has(e.t)) {
          continue;
        }
        s.add(e.t);
        q.push(e.t);
      }
    }
    return false;
  };
  const http = new Set(r.edges.filter((e) => e.k === 'http' && isF(N.get(e.s)?.f)).map((e) => e.s + '\n' + e.l)).size;
  const noUrl = I('url').filter((i) => isF(i.f)).length;
  const noApi = I('noapi').filter((i) => isF(i.f)).length;
  const un = x.un.reduce((a, o) => a + o.n, 0);
  const pg = pages.filter((p) => reach(p.id, (e) => e.k === 'http')).length;
  const at = apis.filter((a) => reach(a.id, (e) => e.k === 'db')).length;
  const db = r.edges.filter((e) => e.k === 'db');
  const dbG = db.filter((e) => e.c).length;
  const dbN = I('table', 'sql').length;
  let ck = 0;
  let cu = 0;
  for (const n of r.nodes) {
    for (const [, l] of n.cs || []) {
      for (const c of l) {
        if (/[CU]/.test(c[1])) {
          if (c[0] === '?') {
            cu++;
          } else {
            ck++;
          }
        }
      }
    }
  }
  const m = [];
  const M = (k, t, n, d, note, lo, hi) => {
    if (d) {
      m.push({ k, t, n, d, note, s: n / d >= hi ? 0 : n / d >= lo ? 1 : 2 });
    }
  };
  const noc = I('noclass').length;
  if (st.java) {
    M(
      'class',
      'クラスファイルのある Java のソース',
      Math.max(0, st.java - (st.classes ? noc : st.java)),
      st.java,
      'Java の呼び出しとテーブルの操作は、クラスファイルから解析します。',
      0.8,
      0.98,
    );
  }
  if (st.py) {
    M(
      'py',
      '呼び出し先を特定できた Python の処理',
      st.py.ok,
      st.py.ok + st.py.guess + st.py.un,
      '型ヒントがあるほど、割合が上がります。',
      0.5,
      0.75,
    );
  }
  if (st.front) {
    M(
      'req',
      '呼び出し先の API が決まった画面のリクエスト',
      http,
      http + noUrl + noApi + un,
      '分母には、API の呼び出しと認識できなかった箇所も含みます。',
      0.6,
      0.9,
    );
  }
  if (pages.length && (apis.length || ext)) {
    M(
      'page',
      'API までたどれる画面',
      pg,
      pages.length,
      '入力やメニューだけの画面など、API を呼び出さない画面も分母に含みます。',
      0.2,
      0.5,
    );
  }
  if (apis.length && (tables.length || st.java || st.py)) {
    M(
      'api',
      'テーブルまでたどれる API',
      at,
      apis.length,
      'ログインや外部サービスの呼び出しなど、テーブルを使わない API も分母に含みます。',
      0.3,
      0.6,
    );
  }
  M(
    'tbl',
    '対象のテーブルが1つに決まる DB の操作',
    db.length - dbG,
    db.length + dbN,
    '残りは、テーブルが実行時に決まる操作です。',
    0.5,
    0.8,
  );
  M('col', 'カラムを特定できた登録・更新', ck, ck + cu, '', 0.6, 0.9);
  Object.assign(cx, { I, st, isF, apis, ext, pages, tables, http, noUrl, noApi, m, noc });
}

/** つながらない原因と対処を判定する。 */
function findCauses(cx) {
  const { x, I, st, isF, apis, ext, pages, tables, http, noUrl, noApi, m, noc } = cx;

  // 原因と対処。s：2 は要対応、1 は要確認、0 は参考
  const c = [];
  const A = (s, t, d, a, o = {}) => c.push({ s, t, d, a, ...o });
  const build =
    x.src.gradle && !x.src.maven
      ? 'gradle classes（ラッパーがある場合は ./gradlew classes）'
      : 'mvn compile（ラッパーがある場合は ./mvnw compile）';
  const ls = (l) => l.slice(0, 200).map((i) => ({ m: i.m, id: i.id, f: i.f, l: i.l }));
  if (I('read').length) {
    A(
      2,
      '読み取れないファイルまたはフォルダがあります',
      `${I('read').length} 件のファイルまたはフォルダは、解析結果に含まれません。`,
      'ファイルを使用しているアプリケーションの終了と、アクセス権を確認してから、フォルダを解析し直してください。',
      { rows: ls(I('read')) },
    );
  }
  if (st.java && !st.classes) {
    A(
      2,
      'Java のクラスファイルがありません',
      `Java のソースは ${st.java} 件ありますが、クラスファイルが見つかりません。サーバー側の API・メソッド・テーブルの操作を解析できません。`,
      `リポジトリで ${build}を実行してから、フォルダを解析し直してください。jar・war をフォルダに含めても解析できます。`,
    );
  } else if (st.java && noc / st.java > 0.02) {
    A(
      noc / st.java > 0.2 ? 2 : 1,
      'クラスファイルのない Java のソースがあります',
      `Java のソース ${st.java} 件のうち、${noc} 件に対応するクラスファイルがありません。`,
      `すべてのモジュールをビルドしてください（${build}）。`,
      { rows: ls(I('noclass')) },
    );
  }
  if (I('stale').length) {
    A(
      1,
      'ソースより古いクラスファイルがあります',
      `${I('stale').length} 件のクラスファイルは、ソースの変更が反映されていない可能性があります。`,
      `ビルドしてから、フォルダを解析し直してください（${build}）。`,
      { rows: ls(I('stale')) },
    );
  }
  if (st.front && !apis.length && !(st.java && !st.classes)) {
    const lb = x.src.libs.filter((l) => l.k === 'サーバー');
    if (st.java || st.py) {
      A(
        2,
        'API の定義を認識できません',
        'サーバー側のソースはありますが、API の定義を1件も検出できませんでした。',
        lb.length
          ? `${lb.map((l) => l.n).join('、')} を使用している可能性があります。対応していない書き方のため、API から先の解析結果は表示できません。`
          : '「解析の対象」に記載したフレームワークを使用しているか、サーバー側のモジュールを含むフォルダを選択しているかを確認してください。',
      );
    } else {
      A(
        1,
        'サーバー側のソースが含まれていません',
        `画面から呼び出す API を ${ext} 件検出しましたが、API の処理がありません。`,
        'サーバー側のリポジトリが別にある場合は、「フォルダを追加」で両方を選択してください。',
      );
    }
  }
  if (!st.front && apis.length && !pages.length) {
    A(
      0,
      '画面側のソースが含まれていません',
      '画面から API への呼び出しは表示できません。',
      '画面側のリポジトリが別にある場合は、「フォルダを追加」で両方を選択してください。',
    );
  }
  if (x.un.some((o) => o.fn)) {
    const l = x.un.filter((o) => o.fn);
    const n = l.reduce((a, o) => a + o.n, 0);
    A(
      n > http * 0.25 ? 2 : 1,
      'API の呼び出しと認識できない関数があります',
      `API の URL を渡しているのに、呼び出しと認識できなかった箇所が ${n} 件あります。`,
      'API を呼び出す共通関数の場合は、「設定に追加」を選択し、再解析してください。',
      { fns: l },
    );
  }
  {
    const l = x.un.filter((o) => !o.fn);
    if (l.length) {
      A(
        l.reduce((a, o) => a + o.n, 0) > 2 ? 1 : 0,
        '使用箇所が分からない API の URL があります',
        `API の URL と一致する文字列のうち、どの関数に渡しているかを特定できないものが ${l.reduce((a, o) => a + o.n, 0)} 件あります。`,
        'URL を実行時に組み立てている場合は、組み立てた URL を渡す共通関数を「解析の設定」に指定してください。',
        { rows: l.flatMap((o) => o.ex.map((e) => ({ m: e.u, f: e.f, l: e.l }))) },
      );
    }
  }
  for (const p of x.pre) {
    A(
      p.n > http * 0.25 ? 2 : 1,
      'URL の先頭が、サーバー側の API と一致しません',
      `${p.n} 件のリクエストは、URL の先頭${p.from ? `の「${p.from}」を${p.to ? `「${p.to}」に置き換える` : '除く'}` : `に「${p.to}」を追加する`}と、サーバー側の API と一致します。開発用のプロキシやゲートウェイで変換している可能性があります。`,
      '「設定に追加」を選択し、再解析してください。',
      { pre: { from: p.from, to: p.to, ex: p.ex } },
    );
  }
  const hs = [...(x.hosts?.values() || [])].sort((a, b) => b.n - a.n);
  if (hs.length) {
    A(
      1,
      '外部のサービスとして扱ったリクエストに、サーバー側の API と一致するパスがあります',
      '「https://」などで始まる URL は、外部のサービスの API として扱います。次のホストへのリクエストは、パスがサーバー側の API と一致します。',
      '自社のサーバーの場合は、「設定に追加」を選択し、再解析してください。外部のサービスの場合、対処は不要です。',
      { hosts: hs },
    );
  }
  const mm = I('noapi').filter((i) => isF(i.f) && i.mm);
  if (mm.length) {
    A(
      1,
      'HTTP メソッドが、サーバー側の API と一致しないリクエストがあります',
      `${mm.length} 件のリクエストは、同じ URL の API がありますが、HTTP メソッドが異なります。`,
      '画面とサーバーの定義に誤りがないかを確認してください。',
      { rows: ls(mm) },
    );
  }
  const pn = x.pre.reduce((a, p) => a + p.n, 0);
  const na = noApi - mm.length - pn;
  if (na > 0) {
    A(
      na > http * 0.5 ? 2 : 1,
      '対応する API が見つからないリクエストがあります',
      `${na} 件のリクエストは、URL に対応する API が読み込んだソースにありません。`,
      '別のサービスの API の場合は、そのリポジトリを「フォルダを追加」で含めてください。URL の先頭が異なる場合は、「解析の設定」で置き換えを指定してください。',
      {
        rows: ls(
          I('noapi').filter((i) => isF(i.f) && !i.mm && !x.pre.some((p) => p.us.has(norm(i.m.split(' ').pop())))),
        ),
      },
    );
  }
  if (noUrl) {
    A(
      noUrl > (http + noUrl) * 0.3 ? 2 : 1,
      '呼び出し先の URL を特定できないリクエストがあります',
      `${noUrl} 件のリクエストは、URL が実行時に決まります。`,
      'URL を引数で受け取る共通関数の場合は、その関数を「解析の設定」に指定すると、特定できる場合があります。',
      { rows: ls(I('url').filter((i) => isF(i.f))) },
    );
  }
  if (!tables.length && (apis.length || st.java > 20 || st.py?.files > 10) && !(st.java && !st.classes)) {
    const lb = x.src.libs.filter((l) => l.k === 'DB アクセス');
    A(
      lb.length || st.sql ? 2 : 1,
      'テーブルの操作を検出できません',
      'テーブルの定義と操作が1件も見つかりません。',
      lb.length
        ? `${lb.map((l) => l.n).join('、')} を使用している可能性があります。対応していない書き方のため、テーブルの操作は表示できません。`
        : 'CREATE TABLE を含む SQL ファイルが、選択したフォルダにあるかを確認してください。',
    );
  } else if (
    tables.length &&
    !st.sql &&
    tables.every((t) => !t.f || !/\.(sql|ddl|db2)$/i.test(t.f)) &&
    tables.every((t) => !t.d)
  ) {
    A(
      0,
      'テーブルの定義（DDL）が含まれていません',
      'テーブルの論理名、制約、型を表示できません。',
      'CREATE TABLE と COMMENT を含む SQL ファイルを、フォルダに含めてください。',
    );
  }
  {
    const l = I('table').filter((i) => /定義が見つかりません/.test(i.m));
    if (l.length > 10) {
      A(
        1,
        '定義が見つからないテーブルがあります',
        `${l.length} 件の操作は、対象のテーブルの定義がありません。`,
        '不足しているテーブルの DDL を、フォルダに含めてください。',
        { rows: ls(l) },
      );
    }
  }
  for (const l of x.src.libs) {
    if (!c.some((z) => z.a.includes(l.n))) {
      A(
        1,
        `対応していないライブラリー：${l.n}`,
        l.d,
        `${l.f} に記載があります。使用していない場合は、対応は不要です。`,
      );
    }
  }
  {
    const l = x.src.langs.filter(([, n]) => n > 2);
    if (l.length) {
      A(
        1,
        '解析していない言語のファイルがあります',
        l.map(([k, n]) => `${k} ${n} 件`).join('、'),
        'これらのファイルの処理は、解析結果に含まれません。Kotlin など JVM の言語は、クラスファイルがある場合に限り、呼び出しとテーブルの操作を解析します。',
      );
    }
  }
  if (I('parse').length) {
    A(
      I('parse').some((i) => /途中で停止/.test(i.m)) ? 2 : 1,
      '解析できなかったファイルがあります',
      `${I('parse').length} 件のファイルまたは処理を、解析できませんでした。`,
      '構文エラーがないかを確認してください。',
      { rows: ls(I('parse')) },
    );
  }
  if (I('limit').length) {
    A(
      1,
      '一部だけを解析した処理があります',
      `${I('limit').length} 件の API・定期処理は、呼び出しの経路が多いため、解析を途中で終了しました。`,
      '変更検知によるテーブルの更新が不足している可能性があります。ソースを確認してください。',
      { rows: ls(I('limit')) },
    );
  }
  return {
    m,
    c: c
      .map((z, i) => [z, i])
      .sort((a, b) => b[0].s - a[0].s || a[1] - b[1])
      .map((z) => z[0]),
  };
}
