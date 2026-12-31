// サーバー側の TypeScript（Nuxt の server など）からのテーブル操作。Drizzle・Prisma・Supabase に対応する。
import ts from 'typescript';

const SK = ts.SyntaxKind;
const strip = (n) => {
  while (
    n &&
    (ts.isParenthesizedExpression(n) ||
      ts.isAsExpression(n) ||
      ts.isNonNullExpression(n) ||
      ts.isAwaitExpression(n) ||
      ts.isSatisfiesExpression(n))
  ) {
    n = n.expression;
  }
  return n;
};
const snake = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
const lower = (s) => s[0].toLowerCase() + s.slice(1);
const keyOf = (p) => (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)) ? p.name.text : null);
const POP = {
  findUnique: 'R',
  findUniqueOrThrow: 'R',
  findFirst: 'R',
  findFirstOrThrow: 'R',
  findMany: 'R',
  count: 'R',
  aggregate: 'R',
  groupBy: 'R',
  create: 'C',
  createMany: 'C',
  createManyAndReturn: 'C',
  update: 'U',
  updateMany: 'U',
  updateManyAndReturn: 'U',
  upsert: 'CU',
  delete: 'D',
  deleteMany: 'D',
};

/** schema.prisma のモデルを読み取る。 */
function prismaModels(files) {
  const out = new Map();
  for (const f of files) {
    const L = f.text.split('\n');
    let m = null;
    L.forEach((x, i) => {
      const s = x.trim();
      const a = /^(model|view)\s+(\w+)\s*\{/.exec(s);
      if (a) {
        const d = [];
        for (let k = i - 1; k >= 0 && /^\s*\/\/\//.test(L[k]); k--) {
          d.unshift(L[k].replace(/^\s*\/\/\/\s?/, ''));
        }
        m = { n: a[2], t: a[2], view: a[1] === 'view', f: f.path, l: i + 1, d: d.join('\n'), fs: [] };
        out.set(lower(m.n), m);
        return;
      }
      if (!m) {
        return;
      }
      if (s === '}') {
        m.e = i + 1;
        m = null;
        return;
      }
      const mp = /^@@map\(\s*(?:name:\s*)?"([^"]+)"/.exec(s);
      if (mp) {
        m.t = mp[1];
        return;
      }
      const sc = /^@@schema\(\s*"([^"]+)"/.exec(s);
      if (sc) {
        m.sch = sc[1];
        return;
      }
      const pk = /^@@id\(\s*(?:fields:\s*)?\[([^\]]*)\]/.exec(s);
      if (pk) {
        m.pk = pk[1].split(',').map((z) => z.trim());
      }
      const q = /^(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/.exec(s);
      if (q && !s.startsWith('//') && !s.startsWith('@@')) {
        m.fs.push({ p: q[1], ty: q[2], arr: !!q[3], opt: !!q[4], r: q[5], l: i + 1 });
      }
    });
  }
  const names = new Map([...out.values()].map((m) => [m.n, m]));
  for (const m of out.values()) {
    m.rel = new Map();
    m.col = new Map();
    m.cols = [];
    m.fks = [];
    for (const x of m.fs) {
      if (names.has(x.ty)) {
        m.rel.set(x.p, x.ty);
        const rf = /fields:\s*\[([^\]]*)\]/.exec(x.r);
        const rt = /references:\s*\[([^\]]*)\]/.exec(x.r);
        if (rf && rt) {
          m.fks.push([rf[1].trim(), x.ty, rt[1].trim()]);
        }
        continue;
      }
      const c = /@map\(\s*(?:name:\s*)?"([^"]+)"/.exec(x.r)?.[1] || x.p;
      m.col.set(x.p, c);
      const cm = /\/\/\/?\s*(.+)$/.exec(x.r)?.[1] || '';
      m.cols.push({
        n: c,
        ty: (/@db\.(\w+(\([^)]*\))?)/.exec(x.r)?.[1] || x.ty) + (x.arr ? '[]' : ''),
        c: cm,
        nn: x.opt ? 0 : 1,
        pk: /@id\b/.test(x.r) || m.pk?.includes(x.p) ? 1 : 0,
      });
    }
  }
  return { by: out, names };
}

export function analyzeTsDb({ files, prisma, defineTables, casing, ck, symAt, ev, strs, pos, hostOf, vpath }) {
  const cx = { files, prisma, defineTables, casing, ck, symAt, ev, strs, pos, hostOf, vpath };
  collectDrizzleTables(cx);
  defineBase(cx);
  defineValues(cx);
  defineAssigns(cx);
  return collectOperations(cx);
}

/** Drizzle のテーブルの定義を集める。 */
function collectDrizzleTables(cx) {
  const { files, prisma, defineTables, casing, symAt, ev, pos, vpath } = cx;

  const tabs = new Map();
  const byName = new Map();
  const out = [];
  const tables = [];
  const P = prismaModels(prisma);
  const srvF = files.filter((f) => !f.fileName.endsWith('.vue.ts'));
  const cn = (k) => (casing ? snake(k) : k);
  // 1. Drizzle のテーブル
  const reg = (v, name, colsN, view, sch) => {
    const cols = new Map();
    const list = [];
    const o = strip(colsN);
    if (o && ts.isObjectLiteralExpression(o)) {
      for (const p of o.properties) {
        if (ts.isSpreadAssignment(p)) {
          for (const x of ev(p.expression)) {
            if (x.n && ts.isObjectLiteralExpression(x.n)) {
              for (const q of x.n.properties) {
                colOf(q);
              }
            }
          }
          continue;
        }
        colOf(p);
      }
    }
    function colOf(p) {
      const k = keyOf(p);
      if (!k || !ts.isPropertyAssignment(p)) {
        return;
      }
      let c = strip(p.initializer);
      let chain = [];
      let nm = null;
      let ty = '';
      while (c && ts.isCallExpression(c)) {
        const e = c.expression;
        if (ts.isPropertyAccessExpression(e)) {
          chain.push([e.name.text, c]);
          if (ts.isIdentifier(e.expression)) {
            ty = e.name.text;
            nm = c.arguments[0];
            break;
          }
          c = strip(e.expression);
        } else {
          ty = e.getText();
          nm = c.arguments[0];
          break;
        }
      }
      const n = nm && ts.isStringLiteralLike(nm) ? nm.text : cn(k);
      const has = (z) => chain.some((x) => x[0] === z);
      const ref = chain.find((x) => x[0] === 'references');
      cols.set(k, n);
      list.push({
        n,
        ty,
        c: '',
        nn: has('notNull') || has('primaryKey') ? 1 : 0,
        pk: has('primaryKey') ? 1 : 0,
        ...(ref ? { rf: ref[1].arguments[0]?.getText().replace(/^.*=>\s*/, '') } : {}),
      });
    }
    const t = { t: name, cols, list, f: vpath(v.getSourceFile().fileName), l: pos(v), v: v.name.text, view };
    tabs.set(v, t);
    (byName.get(t.v) || byName.set(t.v, []).get(t.v)).push(t);
    tables.push({
      name,
      sch,
      tab: t,
      cols: list,
      f: t.f,
      l: t.l,
      e: v.getSourceFile().getLineAndCharacterOfPosition(v.end).line + 1,
      view,
    });
  };
  /** pgSchema('名前').table(…) のスキーマの名前。 */
  const schemaOf = (e) => {
    const o = ts.isPropertyAccessExpression(e) && strip(e.expression);
    const d = o && ts.isIdentifier(o) ? symAt(o)?.valueDeclaration?.initializer : o;
    const i = d && strip(d);
    const a = i && ts.isCallExpression(i) && /Schema$/.test(i.expression.getText()) && i.arguments[0];
    return a && ts.isStringLiteralLike(a) ? a.text : '';
  };
  for (const f of srvF) {
    if (!/(Table|\.table|View)\b/.test(f.text)) {
      continue;
    }
    const w = (n) => {
      if (ts.isVariableDeclaration(n) && n.initializer && ts.isIdentifier(n.name)) {
        let c = strip(n.initializer);
        while (
          c &&
          ts.isCallExpression(c) &&
          ts.isPropertyAccessExpression(c.expression) &&
          ts.isCallExpression(strip(c.expression.expression))
        ) {
          c = strip(c.expression.expression);
        }
        if (c && ts.isCallExpression(c)) {
          const e = c.expression.getText();
          let pre = null;
          if (
            /^(sqlite|pg|mysql|singlestore|mssql)(Table|View|MaterializedView)$|\.(table|view)$/.test(e) ||
            (() => {
              const s = ts.isIdentifier(c.expression) ? symAt(c.expression) : null;
              const i = s?.valueDeclaration?.initializer;
              if (i && ts.isCallExpression(i) && /TableCreator$/.test(i.expression.getText())) {
                const r = strip(i.arguments[0]);
                pre = r?.body && ts.isTemplateExpression(r.body) ? r.body : '';
                return true;
              }
              return false;
            })()
          ) {
            const a = c.arguments[0];
            if (a && ts.isStringLiteralLike(a) && c.arguments.length > 1) {
              let nm = a.text;
              if (pre) {
                nm = pre.head.text + pre.templateSpans.map((s) => nm + s.literal.text).join('');
              }
              let co = strip(c.arguments[1]);
              if (co && ts.isArrowFunction(co)) {
                co = strip(co.body);
              }
              reg(n, nm, co, /View$|\.view$/i.test(e), schemaOf(c.expression));
            }
          }
        }
      }
      ts.forEachChild(n, w);
    };
    w(f);
  }
  // 同じ名前のテーブルが複数のスキーマにある場合は、名前で区別する
  const all = [...tables, ...P.by.values()];
  defineTables?.(all.map((t) => ({ name: t.name || t.t, schema: t.sch || '' }))).forEach((key, i) => {
    if (all[i].tab) {
      all[i].name = key;
      all[i].tab.t = key;
    } else {
      all[i].t = key;
    }
  });
  for (const t of tables) {
    delete t.tab;
  }
  Object.assign(cx, { tabs, byName, out, tables, P, srvF });
}

/** 値の取得元を求める処理を用意する。 */
function defineBase(cx) {
  const { symAt, tabs, byName } = cx;

  const tab = (n) => {
    n = strip(n);
    if (!n) {
      return null;
    }
    const id = ts.isPropertyAccessExpression(n) ? n.name : ts.isIdentifier(n) ? n : null;
    if (!id) {
      return null;
    }
    let s = symAt(id);
    let d = s?.valueDeclaration;
    for (let g = 0; g < 4 && d && !tabs.has(d); g++) {
      const i = d.initializer && strip(d.initializer);
      if (i && (ts.isIdentifier(i) || ts.isPropertyAccessExpression(i))) {
        d = symAt(ts.isIdentifier(i) ? i : i.name)?.valueDeclaration;
        continue;
      }
      if (i && ts.isCallExpression(i) && /^alias/.test(i.expression.getText())) {
        return tab(i.arguments[0]);
      }
      break;
    }
    if (d && tabs.has(d)) {
      return tabs.get(d);
    }
    const l = byName.get(id.text);
    return (!d || ts.isPropertyAccessExpression(n)) && l?.length === 1 ? l[0] : null;
  };

  // 2. 設定する値
  const RQ =
    /^(readBody|readValidatedBody|readFormData|readMultipartFormData|getValidatedQuery|getQuery|getRouterParams?|getValidatedRouterParams|useBody|useQuery)$/;
  const SES =
    /^(requireUserSession|getUserSession|getServerSession|useSession|getSession|serverSupabaseUser|requireAuth\w*|getCurrentUser|requireUser\w*)$/;
  const callee = (c) => {
    const e = c.expression;
    return ts.isPropertyAccessExpression(e) ? e.name.text : e.getText();
  };
  const base = (n, d = 0) => {
    // 値の元（リクエスト・セッションなど）と、そこからの項目名
    n = strip(n);
    if (!n || d > 10) {
      return null;
    }
    if (ts.isPropertyAccessExpression(n)) {
      const b = base(n.expression, d + 1);
      return b && b.k !== 'now' ? { ...b, p: [...b.p, n.name.text] } : null;
    }
    if (ts.isElementAccessExpression(n)) {
      const b = base(n.expression, d + 1);
      return b && ts.isStringLiteralLike(n.argumentExpression) ? { ...b, p: [...b.p, n.argumentExpression.text] } : b;
    }
    if (ts.isCallExpression(n)) {
      const c = callee(n);
      if (RQ.test(c)) {
        return {
          k: 'req',
          s: /Query/.test(c) ? 'query' : /Param/.test(c) ? 'path' : 'body',
          p:
            c === 'getRouterParam' && n.arguments[1] && ts.isStringLiteralLike(n.arguments[1])
              ? [n.arguments[1].text]
              : [],
        };
      }
      if (SES.test(c)) {
        return { k: 'app', p: [] };
      }
      if (/^(parse|parseAsync|safeParse|validate|trim|toLowerCase|toString|valueOf|toUpperCase)$/.test(c)) {
        const a = ts.isPropertyAccessExpression(n.expression) && base(n.expression.expression, d + 1);
        return a || (n.arguments[0] ? base(n.arguments[0], d + 1) : null);
      }
      if (/^(Number|String|parseInt|parseFloat|Boolean|destr|unref|structuredClone)$/.test(c) && n.arguments[0]) {
        return base(n.arguments[0], d + 1);
      }
      if (c === 'findUnique' || c === 'findFirst' || c === 'findMany') {
        const o = cx.model(n);
        if (o) {
          return { k: 'db', t: o.t, m: o, p: [] };
        }
      }
      const dz = cx.chainTable(n);
      if (dz) {
        return { k: 'db', t: dz.t, m: { col: dz.cols }, p: [] };
      }
      return null;
    }
    if (!ts.isIdentifier(n)) {
      return null;
    }
    const v = symAt(n)?.valueDeclaration;
    if (!v) {
      return null;
    }
    if (ts.isVariableDeclaration(v)) {
      return v.initializer
        ? base(v.initializer, d + 1)
        : ts.isForOfStatement(v.parent?.parent)
          ? base(v.parent.parent.expression, d + 1)
          : null;
    }
    if (ts.isBindingElement(v)) {
      let q = v;
      const p = [];
      while (q && ts.isBindingElement(q)) {
        if (ts.isObjectBindingPattern(q.parent) && !q.dotDotDotToken) {
          p.unshift(q.propertyName?.text ?? (ts.isIdentifier(q.name) ? q.name.text : ''));
        }
        q = q.parent.parent;
      }
      const b =
        q && ts.isVariableDeclaration(q)
          ? q.initializer
            ? base(q.initializer, d + 1)
            : null
          : q && ts.isParameter(q)
            ? cx.par(q, d)
            : null;
      return b ? { ...b, p: [...b.p, ...p.filter(Boolean)] } : null;
    }
    if (ts.isParameter(v)) {
      return cx.par(v, d);
    }
    return null;
  };
  Object.assign(cx, { tab, callee, base });
}

/** 設定する値を式に変換する。 */
function defineValues(cx) {
  const { symAt, byName, P, tab, callee, base } = cx;

  const par = (v, d) => {
    const fn = v.parent;
    const c = fn.parent;
    if (!c || !ts.isCallExpression(c)) {
      return null;
    }
    const nm = callee(c);
    const i = fn.parameters.indexOf(v);
    if (/^(map|forEach|flatMap|filter)$/.test(nm) && i === 0 && ts.isPropertyAccessExpression(c.expression)) {
      return base(c.expression.expression, d + 1);
    }
    if (/^define(Form|Action|Mutation|Command|Query)\b/.test(nm) && i === 0 && c.arguments.length > 1) {
      return { k: 'req', s: 'body', p: [] };
    }
    return null;
  };
  cx.par = par;
  const model = (c) => {
    const e = c.expression;
    if (!ts.isPropertyAccessExpression(e) || !(e.name.text in POP)) {
      return null;
    }
    const m = strip(e.expression);
    return m && ts.isPropertyAccessExpression(m) ? P.by.get(m.name.text) || null : null;
  };
  cx.model = model;
  const chainTable = (c) => {
    for (let k = c, g = 0; k && g < 25; g++) {
      k = strip(k);
      if (!k || !ts.isCallExpression(k)) {
        return null;
      }
      const e = k.expression;
      if (!ts.isPropertyAccessExpression(e)) {
        return null;
      }
      if (/^(from|insert|update|delete)$/.test(e.name.text) && k.arguments[0]) {
        const t = tab(k.arguments[0]);
        if (t) {
          return t;
        }
      }
      if (/^find(First|Many)$/.test(e.name.text) && ts.isPropertyAccessExpression(e.expression)) {
        const l = byName.get(e.expression.name.text);
        if (l) {
          return l[0];
        }
      }
      k = e.expression;
    }
    return null;
  };
  cx.chainTable = chainTable;
  const NOWT = '現在日時';
  const val = (n, d = 0) => {
    n = strip(n);
    if (!n || d > 6) {
      return { t: '不明', s: [{ k: 'un', t: '' }] };
    }
    if (ts.isStringLiteralLike(n)) {
      return { t: `「${n.text}」`, s: [{ k: 'const', t: `「${n.text}」` }] };
    }
    if (ts.isNumericLiteral(n) || [SK.TrueKeyword, SK.FalseKeyword].includes(n.kind)) {
      return { t: n.getText(), s: [{ k: 'const', t: n.getText() }] };
    }
    if (n.kind === SK.NullKeyword || (ts.isIdentifier(n) && n.text === 'undefined')) {
      return { t: 'NULL', s: [{ k: 'const', t: 'NULL' }] };
    }
    if (ts.isPrefixUnaryExpression(n)) {
      const a = val(n.operand, d + 1);
      return {
        t: (n.operator === SK.MinusToken ? '-' : n.operator === SK.ExclamationToken ? '否定：' : '') + a.t,
        s: a.s,
      };
    }
    if (
      (ts.isNewExpression(n) && n.expression.getText() === 'Date' && !n.arguments?.length) ||
      /^(Date\.now\(\)|new Date\(\)\.\w+\(\)|new Date\(Date\.now\(\)\))$/.test(n.getText())
    ) {
      return { t: NOWT, s: [{ k: 'now', t: '' }] };
    }
    const b = base(n);
    if (b) {
      const p = b.p.join('.');
      if (b.k === 'req') {
        return { t: 'リクエストの' + (p || '内容'), s: [{ k: 'req', t: p, s: b.s }], rq: b };
      }
      if (b.k === 'app') {
        return { t: 'セッションの ' + (p || '利用者'), s: [{ k: 'app', t: 'セッションの ' + p }] };
      }
      if (b.k === 'db') {
        const c = b.m.col.get(b.p[b.p.length - 1]);
        return {
          t: c ? `${b.t}.${c}` : `${b.t} の検索結果`,
          s: [{ k: 'db', t: b.t, ...(c ? { col: `${b.t}.${c}` } : {}) }],
        };
      }
    }
    if (ts.isBinaryExpression(n)) {
      const o = n.operatorToken.getText();
      const x = val(n.left, d + 1);
      const y = val(n.right, d + 1);
      const s = [...x.s, ...y.s];
      if (o === '??' || o === '||') {
        return { t: `${x.t}（ない場合は ${y.t}）`, s };
      }
      if (o === '&&') {
        return { t: y.t, s };
      }
      if (/^[+\-*/%]$/.test(o)) {
        return { t: `(${x.t} ${o} ${y.t})`, s };
      }
      if (/^[!=]==?$|^[<>]=?$/.test(o)) {
        return { t: `${x.t} ${o.replace(/^===?$/, '=').replace(/^!==?$/, '≠')} ${y.t} の判定`, s };
      }
    }
    if (ts.isConditionalExpression(n)) {
      const x = val(n.whenTrue, d + 1);
      const y = val(n.whenFalse, d + 1);
      const c = val(n.condition, d + 1);
      return {
        t: `${c.t === '不明' ? n.condition.getText().slice(0, 40) : c.t} の場合は ${x.t}、それ以外は ${y.t}`,
        s: [...x.s, ...y.s],
      };
    }
    if (ts.isTemplateExpression(n)) {
      const l = n.templateSpans.map((z) => val(z.expression, d + 1));
      return {
        t: `「${n.head.text}${n.templateSpans.map((z, i) => `{${l[i].t}}${z.literal.text}`).join('')}」`,
        s: l.flatMap((z) => z.s),
      };
    }
    if (ts.isIdentifier(n)) {
      const v = symAt(n)?.valueDeclaration;
      if (
        v &&
        ts.isVariableDeclaration(v) &&
        v.initializer &&
        d < 5 &&
        !ts.isObjectLiteralExpression(strip(v.initializer))
      ) {
        return val(v.initializer, d + 1);
      }
      return { t: n.text, s: [{ k: 'un', t: n.text }] };
    }
    if (ts.isTaggedTemplateExpression(n) && n.tag.getText() === 'sql') {
      return {
        t: n.template
          .getText()
          .slice(1, -1)
          .replace(/\$\{([^}]*)\}/g, (z, e) => {
            const m = /(\w+)\.(\w+)$/.exec(e);
            const t = m && byName.get(m[1])?.[0];
            return t ? `${t.t}.${t.cols.get(m[2]) || m[2]}` : e;
          })
          .slice(0, 120),
        s: [{ k: 'db', t: '' }],
      };
    }
    if (ts.isCallExpression(n)) {
      const c = callee(n);
      const a = n.arguments.map((x) => val(x, d + 1));
      if (/^(randomUUID|nanoid|uuid|uuidv\d|v4|v7|ulid|cuid|createId|generateId|generateUUID)$/i.test(c)) {
        return { t: '生成した ID', s: [{ k: 'gen', t: 'ID' }] };
      }
      if (/(hash|encrypt|bcrypt)/i.test(n.expression.getText())) {
        return { t: `${a[0]?.t || ''} をハッシュ化した値`, s: a.flatMap((x) => x.s) };
      }
      if (/^(Number|String|parseInt|parseFloat|Boolean|stringify|round|floor|ceil|max|min|abs)$/.test(c)) {
        return {
          t: /^(Number|String|parseInt|parseFloat|Boolean)$/.test(c)
            ? a[0]?.t || ''
            : `${c}(${a.map((x) => x.t).join(', ')})`,
          s: a.flatMap((x) => x.s),
        };
      }
      const r = ts.isPropertyAccessExpression(n.expression) ? val(n.expression.expression, d + 1) : null;
      return {
        t: `${r && !/^不明$/.test(r.t) ? r.t + '.' : ''}${c}(${a.map((x) => x.t).join(', ')})`.slice(0, 120),
        s: [...(r?.s.filter((x) => x.k !== 'un') || []), ...a.flatMap((x) => x.s)],
      };
    }
    return { t: n.getText().replace(/\s+/g, ' ').slice(0, 80), s: [{ k: 'un', t: '' }] };
  };
  cx.val = val;
}

/** 登録・更新するカラムと値を求める。 */
function defineAssigns(cx) {
  const { symAt, pos, callee, base, val } = cx;

  /** 登録・更新するオブジェクトの、カラムと値。 */
  const objs = (n, d = 0) => {
    n = strip(n);
    if (!n || d > 6) {
      return [];
    }
    if (ts.isObjectLiteralExpression(n)) {
      return [n];
    }
    if (ts.isArrayLiteralExpression(n)) {
      return n.elements.flatMap((x) => objs(x, d + 1));
    }
    if (ts.isConditionalExpression(n)) {
      return [...objs(n.whenTrue, d + 1), ...objs(n.whenFalse, d + 1)];
    }
    if (ts.isIdentifier(n)) {
      const v = symAt(n)?.valueDeclaration;
      if (v && ts.isVariableDeclaration(v) && v.initializer) {
        return objs(v.initializer, d + 1);
      }
      return [];
    }
    if (ts.isCallExpression(n) && /^(map|flatMap)$/.test(callee(n))) {
      const f = n.arguments[0];
      if (f && (ts.isArrowFunction(f) || ts.isFunctionExpression(f))) {
        if (!ts.isBlock(f.body)) {
          return objs(f.body, d + 1);
        }
        const o = [];
        for (const s of f.body.statements) {
          if (ts.isReturnStatement(s)) {
            o.push(...objs(s.expression, d + 1));
          }
        }
        return o;
      }
    }
    return [];
  };
  const assignsTo = (n) => {
    n = strip(n);
    if (!n || !ts.isIdentifier(n)) {
      return [];
    }
    const v = symAt(n)?.valueDeclaration;
    if (!v || !ts.isVariableDeclaration(v)) {
      return [];
    }
    const o = [];
    let b = v;
    while (b && !ts.isBlock(b) && !ts.isSourceFile(b)) {
      b = b.parent;
    }
    const w = (x) => {
      if (
        ts.isBinaryExpression(x) &&
        x.operatorToken.kind === SK.EqualsToken &&
        ts.isPropertyAccessExpression(x.left) &&
        ts.isIdentifier(x.left.expression) &&
        x.left.expression.text === n.text
      ) {
        o.push([x.left.name.text, x.right]);
      }
      ts.forEachChild(x, w);
    };
    if (b) {
      w(b);
    }
    return o;
  };
  const sets = (T, n, op, nest) => {
    const v = [];
    const put = (k, e) => {
      const c = T.cols.get(k);
      if (!c) {
        nest?.(k, e, op);
        return;
      }
      const o = strip(e);
      if (o && ts.isObjectLiteralExpression(o) && nest) {
        const q = o.properties.find((z) => /^(set|increment|decrement|multiply|divide)$/.test(keyOf(z) || ''));
        if (q) {
          const x = val(q.initializer);
          const nm = keyOf(q);
          v.push({
            q: c,
            op,
            txt:
              nm === 'set'
                ? x.t
                : `(${T.t}.${c} ${{ increment: '+', decrement: '-', multiply: '*', divide: '/' }[nm]} ${x.t})`,
            src: x.s,
            l: pos(e),
          });
          return;
        }
      }
      const x = val(e);
      v.push({ q: c, op, txt: x.t, src: x.s, l: pos(e) });
    };
    const spread = (e) => {
      const b = base(e);
      const o = objs(e);
      if (o.length) {
        o.forEach(one);
        return;
      }
      if (b) {
        for (const [k, c] of T.cols) {
          v.push({
            q: c,
            op,
            txt: (b.k === 'req' ? 'リクエストの' : b.k === 'app' ? 'セッションの ' : `${b.t}.`) + [...b.p, k].join('.'),
            src: [
              {
                k: b.k === 'req' ? 'req' : b.k === 'app' ? 'app' : 'db',
                t: b.k === 'db' ? b.t : [...b.p, k].join('.'),
                s: b.s,
              },
            ],
            l: pos(e),
            c: 1,
          });
        }
      } else {
        v.push({ q: '?', op, txt: e.getText().slice(0, 60), src: [{ k: 'un', t: '' }], l: pos(e) });
      }
    };
    const one = (o) => {
      for (const p of o.properties) {
        if (ts.isSpreadAssignment(p)) {
          const s = strip(p.expression);
          if (ts.isParenthesizedExpression(p.expression) || ts.isBinaryExpression(s)) {
            const r = ts.isBinaryExpression(s) ? strip(s.right) : s;
            if (ts.isObjectLiteralExpression(r)) {
              one(r);
              continue;
            }
          }
          spread(p.expression);
          continue;
        }
        const k = keyOf(p);
        if (!k) {
          continue;
        }
        put(k, ts.isShorthandPropertyAssignment(p) ? p.name : ts.isPropertyAssignment(p) ? p.initializer : p);
      }
    };
    const l = objs(n);
    if (l.length) {
      l.forEach(one);
    } else if (n) {
      spread(strip(n));
    }
    for (const [k, e] of assignsTo(n)) {
      put(k, e);
    }
    const u = new Map();
    for (const x of v) {
      const k = x.q + x.op + x.txt;
      if (!u.has(k)) {
        u.set(k, x);
      }
    }
    return [...u.values()];
  };
  Object.assign(cx, { objs, sets });
}

/** テーブルの操作を集める。 */
function collectOperations(cx) {
  const { pos, hostOf, vpath, tabs, byName, out, tables, P, srvF, tab, model, val, objs, sets } = cx;

  const add = (n, t, op, v, cols) => out.push({ h: hostOf(n), t, op, l: pos(n), v: v || [], cols: cols || [] });

  // 3. 操作
  for (const f of srvF) {
    const has = tabs.size && /\.(insert|update|delete|from|query|innerJoin|leftJoin|\$count)\b/.test(f.text);
    const hp = P.by.size;
    const hs = /\.from\(/.test(f.text) && /supabase/i.test(f.text);
    if (!has && !hp && !hs) {
      continue;
    }
    const pris = (T, op, arg, n) => {
      const M = { t: T.t, cols: T.col };
      const a = objs(arg)[0];
      const g = (k) => {
        const p = a?.properties.find((z) => keyOf(z) === k);
        return p && (ts.isShorthandPropertyAssignment(p) ? p.name : p.initializer);
      };
      const v = [];
      const nest = (k, e, op2) => {
        const r = T.rel.get(k);
        if (!r) {
          return;
        }
        const RT = P.names.get(r);
        for (const o of objs(e)) {
          for (const p of o.properties) {
            const z = keyOf(p);
            const w = ts.isPropertyAssignment(p) ? p.initializer : ts.isShorthandPropertyAssignment(p) ? p.name : null;
            if (!w) {
              continue;
            }
            if (/^(create|createMany|upsert|update|updateMany|connectOrCreate)$/.test(z)) {
              const q =
                z === 'createMany' || z === 'connectOrCreate' || /^up/.test(z)
                  ? objs(w)[0]?.properties.find((y) => /^(data|create|update)$/.test(keyOf(y) || ''))
                  : null;
              const src = q && ts.isPropertyAssignment(q) ? q.initializer : w;
              const o2 = /^update/.test(z) ? 'U' : z === 'upsert' ? 'CU' : 'C';
              add(n, RT.t, o2, sets({ t: RT.t, cols: RT.col }, src, o2));
            } else if (/^delete/.test(z)) {
              add(n, RT.t, 'D');
            } else if (z === 'connect') {
              for (const fk of T.fks) {
                if (fk[1] === r) {
                  const x = objs(w)[0]?.properties.find((y) => keyOf(y) === fk[2]);
                  const c = T.col.get(fk[0]);
                  if (c) {
                    const vv = x
                      ? val(ts.isShorthandPropertyAssignment(x) ? x.name : x.initializer)
                      : { t: '不明', s: [{ k: 'un', t: '' }] };
                    v.push({ q: c, op: op2, txt: vv.t, src: vv.s, l: pos(w) });
                  }
                }
              }
            }
          }
        }
      };
      if (op === 'CU') {
        if (g('create')) {
          v.push(...sets(M, g('create'), 'C', nest));
        }
        if (g('update')) {
          v.push(...sets(M, g('update'), 'U', nest));
        }
      } else if (/[CU]/.test(op) && g('data')) {
        v.push(...sets(M, g('data'), op, nest));
      }
      const inc = (x, T2, d = 0) => {
        for (const o of objs(x)) {
          for (const p of o.properties) {
            const r = T2.rel.get(keyOf(p));
            if (!r) {
              continue;
            }
            const R2 = P.names.get(r);
            add(n, R2.t, 'R');
            if (ts.isPropertyAssignment(p) && d < 4) {
              for (const q of objs(p.initializer)) {
                for (const y of q.properties) {
                  if (/^(include|select)$/.test(keyOf(y) || '') && ts.isPropertyAssignment(y)) {
                    inc(y.initializer, R2, d + 1);
                  }
                }
              }
            }
          }
        }
      };
      for (const k of ['include', 'select']) {
        if (g(k)) {
          inc(g(k), T);
        }
      }
      add(n, T.t, op, v);
    };
    const w = (n) => {
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
        const nm = n.expression.name.text;
        if (has && /^(insert|update|delete|from|\w*[jJ]oin|\$count|\$with)$/.test(nm) && n.arguments[0]) {
          const T = tab(n.arguments[0]);
          if (T) {
            const op = nm === 'insert' ? 'C' : nm === 'update' ? 'U' : nm === 'delete' ? 'D' : 'R';
            let v = [];
            let o2 = op;
            if (op === 'C' || op === 'U') {
              for (
                let p = n.parent, g = 0;
                p && g < 30 && (ts.isPropertyAccessExpression(p) || ts.isCallExpression(p));
                p = p.parent, g++
              ) {
                if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression)) {
                  const k = p.expression.name.text;
                  const a = p.arguments[0];
                  if (k === 'values' && op === 'C') {
                    v.push(...sets(T, a, 'C'));
                  } else if (k === 'set' && op === 'U') {
                    v.push(...sets(T, a, 'U'));
                  } else if (/^on(ConflictDoUpdate|DuplicateKeyUpdate)$/.test(k)) {
                    const s = objs(a)[0]?.properties.find((z) => keyOf(z) === 'set');
                    if (s && ts.isPropertyAssignment(s)) {
                      v.push(...sets(T, s.initializer, 'U'));
                    }
                    o2 = 'CU';
                  }
                }
              }
            }
            add(n, T.t, o2, v);
          }
        } else if (
          has &&
          /^find(First|Many)$/.test(nm) &&
          ts.isPropertyAccessExpression(n.expression.expression) &&
          /\.query$/.test(n.expression.expression.expression.getText())
        ) {
          const l = byName.get(n.expression.expression.name.text);
          if (l) {
            add(n, l[0].t, 'R');
            const wt = objs(n.arguments[0])[0]?.properties.find((z) => keyOf(z) === 'with');
            if (wt && ts.isPropertyAssignment(wt)) {
              for (const o of objs(wt.initializer)) {
                for (const p of o.properties) {
                  const k = keyOf(p);
                  const q =
                    byName.get(k) ||
                    byName.get(k + 's') ||
                    [...byName].find(([z]) => z.toLowerCase().startsWith((k || '').toLowerCase()))?.[1];
                  if (q) {
                    add(n, q[0].t, 'R');
                  }
                }
              }
            }
          }
        }
        if (hp && nm in POP) {
          const T = model(n);
          if (T) {
            pris(T, POP[nm], n.arguments[0], n);
          }
        }
        if (
          hs &&
          nm === 'from' &&
          n.arguments[0] &&
          ts.isStringLiteralLike(n.arguments[0]) &&
          ts.isPropertyAccessExpression(n.parent) &&
          ts.isCallExpression(n.parent.parent)
        ) {
          const k = n.parent.name.text;
          const o = { select: 'R', insert: 'C', update: 'U', upsert: 'CU', delete: 'D' }[k];
          if (o) {
            const t = n.arguments[0].text;
            const a = n.parent.parent.arguments[0];
            const cols = new Map(
              objs(a)
                .flatMap((x) => x.properties.map(keyOf).filter(Boolean))
                .map((x) => [x, x]),
            );
            if (!tables.some((x) => x.name === t)) {
              tables.push({ name: t, cols: [], f: null, l: 1, sb: 1 });
            }
            const tt = tables.find((x) => x.name === t);
            for (const c of cols.keys()) {
              if (tt.sb && !tt.cols.some((x) => x.n === c)) {
                tt.cols.push({ n: c, ty: '', c: '' });
              }
            }
            add(n, t, o, /[CU]/.test(o) ? sets({ t, cols }, a, o) : []);
          }
        }
      }
      if (
        has &&
        ts.isPropertyAccessExpression(n) &&
        !(ts.isCallExpression(n.parent) && n.parent.expression === n) &&
        (ts.isIdentifier(n.expression) || ts.isPropertyAccessExpression(n.expression))
      ) {
        const T = tab(n.expression);
        const c = T?.cols.get(n.name.text);
        if (c && T.f !== vpath(f.fileName)) {
          out.push({ h: hostOf(n), t: T.t, op: '', l: pos(n), v: [], cols: [c] });
        }
      }
      ts.forEachChild(n, w);
    };
    w(f);
  }
  for (const m of P.by.values()) {
    tables.push({
      name: m.t,
      cols: m.cols,
      f: m.f,
      l: m.l,
      e: m.e,
      d: m.d,
      view: m.view,
      fk: m.fks.map(([a, b, c]) => [m.col.get(a) || a, P.names.get(b).t, P.names.get(b).col.get(c) || c]),
    });
  }
  for (const t of tables) {
    if (!t.fk) {
      t.fk = t.cols
        .filter((c) => c.rf)
        .map((c) => {
          const m = /(\w+)\.(\w+)$/.exec(c.rf);
          const q = m && byName.get(m[1])?.[0];
          return q ? [c.n, q.t, q.cols.get(m[2]) || m[2]] : null;
        })
        .filter(Boolean);
    }
    for (const c of t.cols) {
      delete c.rf;
    }
  }
  return { tables, db: out };
}
