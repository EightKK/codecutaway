// クラスとファイルの間の、import・継承・型の参照。呼び出しは edges にあるため、ここには含めない。

/** クラスファイルに記録された、ほかのクラスの名前。フィールドの型、引数、注釈、総称型の引数を含む。文字列の定数は対象にしない。 */
function* namesIn(c) {
  const names = function* (x) {
    for (const m of x.matchAll(/L([\w$/\u0080-\uffff]+)[;<]/g)) {
      yield m[1];
    }
  };
  for (const x of c.types) {
    yield* names(x);
  }
  for (const x of c.cp.c) {
    if (x?.t === 7) {
      const s = c.cp.c[x.a];
      if (s[0] === '[') {
        yield* names(s);
      } else {
        yield s;
      }
    }
  }
}

/**
 * 依存関係を求める。要素の ID は、Java のクラスが「c:パッケージ.クラス」、そのほかのファイルが「f:パス」。
 * 種類は、x：継承、i：実装、r：型の参照、m：import、t：型だけの import。
 */
export function collectDeps(cx) {
  const { classes, srcClass, mNode, J, jooqGen, guard } = cx;

  const units = [];
  const index = new Map();
  const edges = new Map();
  const unit = (id, f, l) => {
    if (!index.has(id)) {
      index.set(id, units.length);
      units.push(l > 1 ? [id, f, l] : [id, f]);
    }
    return index.get(id);
  };
  const link = (s, t, k) => {
    if (s !== t) {
      edges.set(`${s} ${t} ${k}`, [s, t, k]);
    }
  };
  const top = (name) => name.split('$')[0];

  guard('Java の依存関係', null, () => {
    const used = new Set();
    for (const n of mNode.values()) {
      if (!/\.py$/.test(n.f || '')) {
        used.add(top(n.g).replace(/\./g, '/'));
      }
    }
    const own = new Set();
    for (const c of classes) {
      const t = top(c.name);
      // jOOQ が生成するクラスは、テーブルとして表示する
      if ((srcClass.has(t) || used.has(t)) && !jooqGen.has(t) && !J.tableOf.has(t) && !J.recOf.has(t)) {
        own.add(t);
      }
    }
    const id = (t) => unit('c:' + t.replace(/\//g, '.'), srcClass.get(t)?.path || null, srcClass.get(t)?.l || 1);
    for (const c of classes) {
      const t = top(c.name);
      if (!own.has(t)) {
        continue;
      }
      const s = id(t);
      const to = (name, k) => name && own.has(top(name)) && link(s, id(top(name)), k);
      to(c.sup, 'x');
      c.itf.forEach((x) => to(x, c.acc & 0x200 ? 'x' : 'i'));
      const parents = new Set([c.sup, ...c.itf]);
      for (const x of namesIn(c)) {
        if (!parents.has(x)) {
          to(x, 'r');
        }
      }
    }
  });
  const files = (list, imports) => {
    for (const f of list) {
      unit('f:' + f, f);
    }
    for (const [s, t, k] of imports) {
      link(unit('f:' + s, s), unit('f:' + t, t), k);
    }
  };
  if (cx.front?.imports) {
    files(cx.front.files, cx.front.imports);
  }
  if (cx.PY) {
    guard('Python の依存関係', null, () => {
      const mods = cx.PY.mods.filter((m) => !m.test && (m.text.trim() || !m.init));
      files(
        mods.map((m) => m.path),
        cx.PY.imports(),
      );
    });
  }
  cx.deps = { u: units, e: [...edges.values()] };
}
