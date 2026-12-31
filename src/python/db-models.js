// モデルの定義と、マイグレーションの読み取り。
import { F } from './ast.js';
import { last } from './common.js';
import { hook, snake } from './db-common.js';

/** モデルの種類と、テーブル名を求める。 */
export function defineModelNames(cx) {
  const { P, T, Tx, strOf, kwV, posN, fnT } = cx;

  // ---------- モデル ----------
  const isDj = (c) =>
    P.extBase(
      c,
      /(^|\.)django\.(contrib\.gis\.)?db\.models\.Model$|^django\.contrib\.auth\.(models|base_user)\.(AbstractUser|AbstractBaseUser)$|MPTTModel$|TimeStampedModel$/,
    );
  const isTo = (c) => P.extBase(c, /^tortoise\.(models\.)?Model$|^tortoise\.contrib\..*Model$/);
  const PT = (ty) =>
    /int|numeric|decimal|float|real|double|number|serial|auto/i.test(ty)
      ? [T.num]
      : /bool/i.test(ty)
        ? [T.bool]
        : /date|time/i.test(ty)
          ? [T.dt]
          : /json|dict/i.test(ty)
            ? [T.dct([])]
            : [T.str];
  const cmt = (m, n) => {
    const s = m.cm.get(n.e) || m.cm.get(n.l);
    if (s && !/^(noqa|type:|pylint|pragma|fmt)/.test(s)) {
      return s.slice(0, 60);
    }
    const p = m.cm.get(n.l - 1);
    return p && !m.text.split('\n')[n.l - 2]?.replace(/#.*/, '').trim() && /[^\x00-\x7f]/.test(p) ? p.slice(0, 60) : '';
  };
  const appOf = (m) => {
    const p = m.path.split('/');
    let i = p.lastIndexOf('models');
    if (i < 0) {
      i = p.length - 1;
    }
    const d = p.slice(0, i).join('/');
    const f = P.modOf.get((d ? d + '/' : '') + 'apps.py');
    const l = f && /^\s+label\s*=\s*['"](\w+)['"]/m.exec(f.text);
    return l ? l[1] : p[i - 1] || 'app';
  };
  const target = (m, c, n) => {
    if (!n) {
      return null;
    }
    const s = strOf(m, n);
    if (s) {
      if (s === 'self') {
        return c;
      }
      const nm = last(s);
      const l = P.classes.filter((x) => x.n === nm && x.model !== undefined);
      return (
        l.find((x) => x.m === m) ||
        l.find((x) => s.includes('.') && appOf(x.m) === s.split('.')[0]) ||
        l[0] ||
        (/^(auth\.)?User$|AUTH_USER/.test(s) ? authUser() : null)
      );
    }
    if (/AUTH_USER_MODEL|get_user_model/.test(Tx(m, n))) {
      return authUser();
    }
    if (n.t === 'lambda') {
      return target(m, c, F(n, 'body'));
    }
    const r = P.deref(P.refOf(m, n));
    return r?.k === 'cls' ? r.c : r?.p && /auth\.models\.User$/.test(r.p) ? authUser() : null;
  };
  let au;
  const pseudo = (own, n, table, cols, cm) => {
    const m = P.mods[0]
      ? {
          ...P.mods[0],
          path: '',
          text: '',
          cm: new Map(),
          top: new Map(),
          stars: [],
          name: '',
          init0: null,
          env: new Map(),
        }
      : null;
    const c = {
      k: 'C',
      m,
      n,
      own,
      dec: [],
      l: 1,
      nl: 1,
      e: 1,
      fn: new Map(),
      at: new Map(),
      sub: new Map(),
      av: new Map(),
      doc: '',
      bases: [],
      bx: [],
      subs: [],
      bn: [],
      kw: {},
      pseudo: 1,
      node: { c: [] },
    };
    c.model = {
      kind: 'dj',
      t: table,
      cols: new Map(
        cols.map((k) => [
          k,
          {
            c: k,
            ty:
              k === 'id'
                ? 'AutoField'
                : /^is_/.test(k)
                  ? 'BooleanField'
                  : /date|login/.test(k)
                    ? 'DateTimeField'
                    : 'CharField',
            pk: k === 'id' ? 1 : 0,
            cm: '',
          },
        ]),
      ),
      rel: new Map(),
      cm,
      pk: 'id',
    };
    P.pseudos.push(c);
    return c;
  };
  P.pseudos = [];
  const authUser = () => {
    if (au !== undefined) {
      return au;
    }
    au = null;
    for (const m of P.mods) {
      const s = m.top.get('AUTH_USER_MODEL');
      const v = s?.v && strOf(m, s.v);
      if (v) {
        au = P.classes.find((c) => c.n === last(v) && isDj(c)) || null;
        if (au) {
          return au;
        }
      }
    }
    au = pseudo(
      'django/contrib/auth/models/User',
      'User',
      'auth_user',
      [
        'id',
        'username',
        'password',
        'email',
        'first_name',
        'last_name',
        'is_active',
        'is_staff',
        'is_superuser',
        'last_login',
        'date_joined',
      ],
      '利用者（Django の標準のテーブル）',
    );
    return au;
  };
  P.authUser = authUser;
  const tabName = (c) => {
    // __tablename__ または Meta の指定
    for (const k of P.mro(c)) {
      const a = k.at.get('__tablename__');
      if (a?.v) {
        const s = strOf(k.m, a.v) ?? S1x(P.evIn(k.m, a.v));
        if (s) {
          return s;
        }
      }
      const f = k.fn.get('__tablename__');
      if (f) {
        const t = Tx(k.m, F(f.node, 'body'));
        return /snake|resolve_table|re\.sub/.test(t)
          ? snake(c.n)
          : /\+\s*['"]s['"]|\}s/.test(t)
            ? c.n.toLowerCase() + 's'
            : /\.lower\(\)/.test(t)
              ? c.n.toLowerCase()
              : c.n;
      }
    }
    return null;
  };
  /** __table_args__ または Table() で指定したスキーマ。 */
  const schemaOf = (c) => {
    for (const k of P.mro(c)) {
      const a = k.at.get('__table_args__');
      if (a?.v) {
        return /['"]schema['"]\s*:\s*['"]([^'"]+)['"]/.exec(Tx(k.m, a.v))?.[1] || '';
      }
    }
    return '';
  };
  let keys = null;
  /** テーブルの名前。同じ名前のテーブルが複数のスキーマにある場合は、「スキーマ.名前」にする。 */
  P.tableKey = (name, schema = '') => {
    const T = P.tables();
    if (!name || !T.define) {
      return name;
    }
    if (!keys) {
      keys = new Map();
      if (P.mods.some((m) => /\bschema\s*=|['"]schema['"]\s*:/.test(m.text))) {
        const l = [];
        for (const c of P.classes) {
          const a = c.at.get('__tablename__');
          const n = a?.v && strOf(c.m, a.v);
          if (n) {
            l.push({ name: n, schema: schemaOf(c) });
          }
        }
        for (const m of P.mods) {
          for (const b of m.top.values()) {
            const n = b.k === 'var' && b.v?.t === 'call' && last(fnT(m, b.v)) === 'Table' && strOf(m, posN(b.v)[0]);
            if (n) {
              l.push({ name: n, schema: (kwV(m, b.v, 'schema') && strOf(m, kwV(m, b.v, 'schema'))) || '' });
            }
          }
        }
        T.define(l).forEach((key, i) => keys.set(`${l[i].schema}.${l[i].name}`, key));
      }
    }
    return keys.get(`${schema}.${name}`) || (schema ? T.define([{ name, schema }])[0] : name);
  };
  /** 外部キー「スキーマ.テーブル.カラム」の、参照先のテーブル。 */
  P.fkTable = (fk) => {
    const [t, s] = fk.split('.').reverse().slice(1);
    return P.tableKey(t, s);
  };
  const S1x = (v) => (v.e.k === 'c' && typeof v.e.v === 'string' ? v.e.v : null);
  Object.assign(cx, { isDj, isTo, PT, cmt, appOf, target, authUser, tabName, schemaOf });
}

/** モデルのカラムと関連を読み取る。 */
export function defineModelScan(cx) {
  const { P, Tx, strOf, isDj, isTo, appOf, tabName, schemaOf } = cx;

  const scanModel = (c) => {
    if (c.model !== undefined) {
      return c.model;
    }
    c.model = null;
    const m0 = P.mro(c);
    let kind = null;
    if (isDj(c)) {
      kind = 'dj';
    } else if (isTo(c)) {
      kind = 'to';
    } else {
      const base =
        m0.some(
          (k) =>
            k.bx.some((p) =>
              /(^|\.)(DeclarativeBase|DeclarativeBaseNoMeta|DeclarativeMeta|MappedAsDataclass|declarative_base|automap_base)$|SQLAlchemy\.Model$|^(flask_sqlalchemy|flask_appbuilder)\b.*Model$|generate_base$/.test(
                p,
              ),
            ) || k.dec.some((d) => /as_declarative/.test(Tx(k.m, d))),
        ) || m0.some((k) => k.at.has('__tablename__') || k.fn.has('__tablename__'));
      if (P.extBase(c, /(^|\.)SQLModel$/)) {
        kind = m0.some((k) => k.kw.table === 'True') && c.kw.table === 'True' ? 'sa' : null;
      } else if (base) {
        kind = 'sa';
      }
    }
    if (!kind) {
      return null;
    }
    const meta = m0.map((k) => k.sub.get('Meta')).find(Boolean);
    const mv = (n) => {
      const a = c.sub.get('Meta')?.at.get(n) || (n === 'abstract' ? null : null);
      return a?.v ? (strOf(c.m, a.v) ?? Tx(c.m, a.v)) : null;
    };
    const own = c.sub.get('Meta');
    void own;
    const abs =
      kind === 'sa'
        ? (c.at.get('__abstract__') && !/False/.test(Tx(c.m, c.at.get('__abstract__').v))) ||
          c.dec.some((d) => /as_declarative/.test(Tx(c.m, d))) ||
          (!c.bases.length &&
            c.bx.some((p) => /DeclarativeBase|declarative_base$/.test(p)) &&
            !c.at.has('__tablename__'))
        : mv('abstract') === 'True';
    const M = {
      kind,
      t: null,
      cols: new Map(),
      rel: new Map(),
      cm:
        (mv('verbose_name') || mv('table_description') || '').replace(/^_\(['"]|['"]\)$/g, '') ||
        (/[^\x00-\x7f]/.test(c.doc) || kind === 'sa'
          ? c.doc
              .split('\n')[0]
              .replace(/[。.]\s*$/, '')
              .slice(0, 60)
          : ''),
      abs: abs ? 1 : 0,
      pk: null,
    };
    c.model = M;
    void meta;
    if (P.extBase(c, /AbstractUser$/)) {
      for (const k of [
        'password',
        'last_login',
        'is_superuser',
        'username',
        'first_name',
        'last_name',
        'email',
        'is_staff',
        'is_active',
        'date_joined',
      ]) {
        M.cols.set(k, { c: k, ty: '', cm: '' });
      }
    } else if (P.extBase(c, /AbstractBaseUser$/)) {
      for (const k of ['password', 'last_login']) {
        M.cols.set(k, { c: k, ty: '', cm: '' });
      }
    }
    let par = null;
    if (kind === 'dj') {
      const pb = c.bases.find((b) => scanModel(b) && !b.model.abs);
      if (pb) {
        if (mv('proxy') === 'True') {
          c.model = { ...pb.model, own: 1, proxy: 1 };
          return c.model;
        }
        par = pb;
      }
    }
    if (kind === 'sa' && !tabNameOwn(c)) {
      const pb = c.bases.find((b) => scanModel(b) && b.model.t && !b.model.abs);
      if (pb) {
        par = pb;
      }
    }
    for (const k of m0.slice().reverse()) {
      if (par && k !== c && P.mro(par).includes(k)) {
        continue;
      }
      const m = k.m;
      for (const [n, a] of [...k.at].sort((x, y) => x[1].i - y[1].i)) {
        cx.field(M, c, k, m, n, a);
      }
      for (const f of k.fn.values()) {
        if (
          kind === 'sa' &&
          f.kd.some((x) => /declared_attr/.test(x)) &&
          f.n !== '__tablename__' &&
          f.n !== '__table_args__'
        ) {
          const r = F(f.node, 'body').c.find((s) => s.t === 'return_statement')?.c[0];
          if (r) {
            cx.field(M, c, k, m, f.n, { v: r, an: null, l: f.nl, e: f.e });
          }
        }
      }
    }
    if (kind !== 'sa' && !M.abs && !par && ![...M.cols.values()].some((x) => x.pk)) {
      M.cols = new Map([['id', { c: 'id', ty: 'AutoField', pk: 1, cm: '' }], ...M.cols]);
    }
    if (par) {
      for (const [k, x] of par.model.cols) {
        if (!M.cols.has(k)) {
          M.cols.set(k, kind === 'sa' ? x : { ...x, pt: x.pt || par.model.t });
        }
      }
    }
    M.pk = [...M.cols].find(([, x]) => x.pk)?.[1].c || 'id';
    if (!M.abs) {
      M.t =
        kind === 'sa'
          ? P.tableKey(tabName(c), schemaOf(c)) ||
            (par
              ? par.model.t
              : P.extBase(c, /SQLAlchemy\.Model$/) || m0.some((k) => k.bx.some((p) => /SQLAlchemy|flask/.test(p)))
                ? snake(c.n)
                : P.extBase(c, /SQLModel$/)
                  ? c.n.toLowerCase()
                  : null)
          : kind === 'dj'
            ? djTable(mv('db_table')) || `${mv('app_label') || appOf(c.m)}_${c.n.toLowerCase()}`
            : mv('table') || c.n.toLowerCase();
    }
    if (!M.abs && !M.t) {
      c.model = null;
      return null;
    }
    P.models.set(c, M);
    return M;
  };
  /** Django の db_table。「スキーマ"."テーブル」の形の指定にも対応する。 */
  const djTable = (s) => {
    const [t, schema] = s ? s.replace(/^"|"$/g, '').split('"."').reverse() : [];
    return t && P.tableKey(t, schema);
  };
  const tabNameOwn = (c) => c.at.has('__tablename__') || c.fn.has('__tablename__');
  cx.scanModel = scanModel;
}

/** カラムの型・制約・説明を読み取る。 */
export function defineModelFields(cx) {
  const { P, Tx, strOf, kwN, kwV, posN, fnT, cmt, target, scanModel } = cx;

  const field = (M, c, k, m, n, a) => {
    if (/^__/.test(n)) {
      return;
    }
    const v = a.v;
    const fnm = last(fnT(m, v));
    const put = (x) => M.cols.set(n, { cm: '', ...x, l: a.l, f: m.path });
    const cm = () => cmt(m, a);
    if (M.kind === 'sa') {
      let call = v;
      if (fnm === 'deferred' || fnm === 'column_property') {
        call = posN(v)[0];
      }
      const fn = last(fnT(m, call));
      const an = a.an ? Tx(m, a.an) : '';
      if (
        /^(relationship|Relationship|dynamic_loader|association_proxy)$/.test(fn) ||
        (/^Mapped\[/.test(an) && !fn && mapT(m, a.an))
      ) {
        if (fn === 'association_proxy') {
          return;
        }
        const p = posN(call || { c: [] })[0];
        let to = p ? target(m, c, p) : null;
        let many = /\b(List|list|Set|set|Sequence|WriteOnlyMapped|DynamicMapped)\b/.test(an);
        const mt = a.an && mapT(m, a.an, 1);
        if (!to && mt) {
          to = mt;
        }
        if (!to) {
          return;
        }
        const ul = call && kwV(m, call, 'uselist');
        if (ul && Tx(m, ul) === 'False') {
          many = false;
        } else if (!an) {
          many = null;
        }
        const sec = call && kwV(m, call, 'secondary');
        M.rel.set(n, {
          m: to,
          many,
          bp:
            call &&
            strOf(
              m,
              kwV(m, call, 'back_populates') || kwV(m, call, 'backref')?.c?.[1]?.c?.[0] || kwV(m, call, 'backref'),
            ),
          br: call && !!kwN(m, call, 'backref'),
          sec: sec ? strOf(m, sec) || Tx(m, sec) : null,
          secm: sec ? m : null,
          l: a.l,
        });
        return;
      }
      const pf =
        call?.t === 'call' && !/^(Column|mapped_column|Field)$/.test(fn)
          ? P.deref(P.refOf(m, F(call, 'function')))
          : null;
      const pt = pf?.k === 'fn' ? Tx(pf.f.m, pf.f.node) : '';
      if (/\bColumn\(|mapped_column\(/.test(pt)) {
        const a0 = posN(call)[0] && strOf(m, posN(call)[0]);
        put({
          c: n,
          ty: /\b(Integer|String|DateTime|Boolean|Numeric)\b/.exec(pt)?.[1] || '',
          cm: cm(),
          fk: /ForeignKey\(/.test(pt) && a0 ? (a0.includes('.') ? a0 : a0 + '.id') : null,
          m,
        });
        return;
      }
      const isCol = /^(Column|mapped_column)$/.test(fn);
      const sm = P.extBase(c, /(^|\.)SQLModel$/);
      if (!isCol && !/^Mapped\[/.test(an) && !(sm && a.an && !/ClassVar/.test(an))) {
        return;
      }
      const ps = isCol || fn === 'Field' ? posN(call) : [];
      const s0 = isCol && ps[0] ? strOf(m, ps[0]) : null;
      const g = (x) => (call?.t === 'call' ? kwV(m, call, x) : null);
      let nm = s0 || (g('name') && strOf(m, g('name'))) || n;
      const inner = g('sa_column');
      const fk = [...ps, ...(inner ? posN(inner) : [])].find((x) => /ForeignKey$/.test(fnT(m, x)));
      const fks = fk
        ? strOf(m, posN(fk)[0]) || Tx(m, posN(fk)[0])
        : g('foreign_key')
          ? strOf(m, g('foreign_key'))
          : null;
      const ty = [...ps, ...(inner ? posN(inner) : [])].find(
        (x) =>
          !/string$/.test(x.t) &&
          !/^(ForeignKey|Sequence|Identity|Computed|CheckConstraint|Index|UniqueConstraint)$/.test(
            last(fnT(m, x) || ''),
          ),
      );
      const tt = ty
        ? Tx(m, ty).replace(/^(sa|db|sqlalchemy|types|sql)\./, '')
        : an
            .replace(/^Mapped\[(.*)\]$/s, '$1')
            .replace(/^Optional\[(.*)\]$/, '$1')
            .replace(/\s*\|\s*None/, '');
      const T1 = (x) => (x ? Tx(m, x) : '');
      const en = ty && /Enum/.test(Tx(m, ty)) ? P.deref(P.refOf(m, posN(ty)[0]))?.c : null;
      put({
        c: nm,
        ty: tt.replace(/\s+/g, ' ').slice(0, 40),
        pk: T1(g('primary_key')) === 'True' ? 1 : 0,
        nn: T1(g('nullable')) === 'False' || T1(g('primary_key')) === 'True' ? 1 : 0,
        fk: fks,
        cm:
          (g('comment') && strOf(m, g('comment'))) ||
          (g('doc') && strOf(m, g('doc'))) ||
          (g('description') && strOf(m, g('description'))) ||
          cm(),
        df: g('default') || g('default_factory') || g('insert_default'),
        sd: g('server_default'),
        ou: g('onupdate'),
        an: a.an,
        en,
        m,
      });
      return;
    }
    const mm = /(^|\.)(\w*(Field|Key|Relation))$/.exec(fnT(m, v));
    if (!mm) {
      return;
    }
    const ty = mm[2];
    const ps = posN(v);
    const g = (x) => kwV(m, v, x);
    const T1 = (x) => (x ? Tx(m, x) : '');
    const dj = M.kind === 'dj';
    const lab = (x) => {
      const s = x && (strOf(m, x) || (x.t === 'call' ? strOf(m, posN(x)[0]) : null));
      return s || '';
    };
    if (
      /^(ManyToManyField|ManyToManyRelation|ForeignKey|OneToOneField|ForeignKeyField|ForeignKeyRelation|OneToOneRelation|GenericRelation|GenericForeignKey|TreeForeignKey|ParentalKey)$/.test(
        ty,
      )
    ) {
      const to = target(m, c, ps[0] || g('to') || g('model_name'));
      const many = /^ManyToMany/.test(ty);
      if (/^Generic/.test(ty) || !to) {
        return;
      }
      if (many) {
        M.rel.set(n, {
          m: to,
          many: 1,
          m2m: 1,
          th: g('through') ? strOf(m, g('through')) || Tx(m, g('through')) : null,
          db: g('db_table') ? strOf(m, g('db_table')) : null,
          rn: g('related_name') && strOf(m, g('related_name')),
          l: a.l,
          f: m.path,
        });
        return;
      }
      const cn = (g(dj ? 'db_column' : 'source_field') && strOf(m, g(dj ? 'db_column' : 'source_field'))) || n + '_id';
      M.cols.set(n + '_id', {
        c: cn,
        ty: ty,
        pk: T1(g('primary_key')) === 'True' ? 1 : 0,
        nn: T1(g('null')) !== 'True' ? 1 : 0,
        fkm: to,
        cm: lab(g('verbose_name')) || (dj ? '' : lab(g('description'))) || cm(),
        l: a.l,
        f: m.path,
        df: g('default'),
        m,
      });
      M.rel.set(n, {
        m: to,
        many: 0,
        fk: cn,
        prop: n + '_id',
        rn: g('related_name') && strOf(m, g('related_name')),
        one: /^OneToOne/.test(ty),
        l: a.l,
      });
      return;
    }
    if (/^(Reverse|Backward)/.test(ty)) {
      return;
    }
    const p0 = ps[0] ? lab(ps[0]) : '';
    const ch = g('choices');
    let en = null;
    if (ch && /\.choices$/.test(Tx(m, ch))) {
      en = P.deref(P.refOf(m, F(ch, 'object'), k))?.c;
    }
    const ef = /^(Char|Int)EnumField$/.test(ty) ? P.deref(P.refOf(m, ps[0], k))?.c : null;
    const ln = g('max_length');
    const dg = g('max_digits');
    put({
      c: (g(dj ? 'db_column' : 'source_field') && strOf(m, g(dj ? 'db_column' : 'source_field'))) || n,
      ty: ty + (ln ? `(${Tx(m, ln)})` : dg ? `(${Tx(m, dg)},${T1(g('decimal_places'))})` : ''),
      pk: T1(g('primary_key')) === 'True' || T1(g('pk')) === 'True' ? 1 : 0,
      nn: T1(g('null')) !== 'True' ? 1 : 0,
      cm: lab(g('verbose_name')) || (dj ? p0 : '') || lab(g('description')) || lab(g('help_text')) || cm(),
      df: g('default'),
      now: T1(g('auto_now_add')) === 'True' ? 1 : T1(g('auto_now')) === 'True' ? 2 : 0,
      en: en || ef,
      m,
    });
  };
  cx.field = field;
  const mapT = (m, an, q) => {
    const t = P.annT(m, an, null);
    const f = t.flatMap((x) => (x.k === 'lst' ? x.l : [x])).find((x) => x.k === 'inst');
    if (f && (scanModel(f.c) || f.c.model === null)) {
      return scanModel(f.c) ? f.c : null;
    }
    void q;
    const s = /["'](\w+)["']/.exec(Tx(m, an));
    return s ? P.classes.find((x) => x.n === s[1] && scanModel(x)) || null : null;
  };
}

/** すべてのモデルを読み取る。 */
export function prepareModels(cx) {
  const { P, Tx, strOf, kwV, posN, fnT, cmt, scanModel } = cx;

  /** クラスとテーブルを、関数で対応付ける書き方（map_imperatively）。 */
  const imper = () => {
    const w = (m, n) => {
      if (n.t === 'call' && /(^|\.)(map_imperatively|mapper)$/.test(fnT(m, n))) {
        const a = posN(n);
        const c = a[0] && P.deref(P.refOf(m, a[0]))?.c;
        const b = a[1] && P.refOf(m, a[1]);
        const t = b?.k === 'var' && b.tbl;
        if (c && t && !c.model) {
          const M = {
            kind: 'sa',
            t: t.t,
            cols: new Map([...t.cols].map(([k, x]) => [k, { ...x, m: t.m }])),
            rel: new Map(),
            cm: t.cm,
            abs: 0,
            pk: [...t.cols.values()].find((x) => x.pk)?.c || 'id',
            im: 1,
          };
          c.model = M;
          P.models.set(c, M);
          (P.imps ||= []).push([m, c, kwV(m, n, 'properties')]);
        }
      }
      n.c.forEach((x) => w(m, x));
    };
    for (const m of P.mods) {
      if (/map_imperatively|\bmapper\(/.test(m.text)) {
        w(m, m.ast);
      }
    }
    for (const [m, c, p] of P.imps || []) {
      for (const x of p?.c || []) {
        const k = strOf(m, F(x, 'key'));
        const v = F(x, 'value');
        if (!k || last(fnT(m, v)) !== 'relationship') {
          continue;
        }
        const to =
          P.deref(P.refOf(m, posN(v)[0]))?.c ||
          [...P.models].find(
            ([, M]) => M.im && Tx(m, posN(v)[0]).toLowerCase().includes(M.t.replace(/_|s$/g, '')),
          )?.[0];
        if (!to?.model) {
          continue;
        }
        const s = kwV(m, v, 'secondary');
        const sb = s && P.refOf(m, s);
        c.model.rel.set(k, { m: to, many: 1, sec: s ? Tx(m, s) : null, jt: sb?.tbl?.t, l: x.l });
      }
    }
  };
  hook(P, 'prepare', () => {
    for (const c of P.classes) {
      scanModel(c);
    }
    // 逆方向の関連と、多対多の中間テーブル
    for (const [c, M] of [...P.models]) {
      if (M.abs || M.proxy) {
        continue;
      }
      for (const [n, r] of M.rel) {
        const R = scanModel(r.m);
        if (!R) {
          continue;
        }
        if (M.kind === 'sa') {
          if (r.bp && r.br && !R.rel.has(r.bp)) {
            R.rel.set(r.bp, { m: c, many: r.many === null ? null : !r.many, bk: 1 });
          }
          if (r.many === null) {
            const fk = [...M.cols.values()].find((x) => x.fk && P.fkTable(x.fk) === R.t);
            r.many = !fk || [...R.cols.values()].some((x) => x.fk && P.fkTable(x.fk) === M.t && M !== R);
          }
          continue;
        }
        if (r.m2m) {
          const th = r.th && P.classes.find((x) => x.n === last(r.th) && scanModel(x));
          r.jt = th ? th.model.t : r.db || (M.kind === 'dj' ? `${M.t}_${n}` : `${M.t}_${R.t}`);
          if (!th) {
            const a = snake(c.n).replace(/_/g, '') + '_id';
            const b = (R === M ? 'to_' : '') + snake(r.m.n).replace(/_/g, '') + '_id';
            (P.jts ||= []).push({
              name: r.jt,
              comment: '',
              cols: [
                { n: 'id', ty: '', c: '', pk: 1 },
                { n: a, ty: '', c: '' },
                { n: b, ty: '', c: '' },
              ],
              fks: [
                { cols: [a], t: M.t, r: [M.pk] },
                { cols: [b], t: R.t, r: [R.pk] },
              ],
              file: r.f,
              line: r.l,
              end: r.l,
            });
            r.ja = a;
            r.jb = b;
          }
        }
        const rn = r.rn && r.rn !== '+' ? r.rn.replace('%(class)s', c.n.toLowerCase()) : null;
        const back = rn || (M.kind === 'dj' ? (r.one ? c.n.toLowerCase() : c.n.toLowerCase() + '_set') : null);
        if (back && !R.rel.has(back)) {
          R.rel.set(back, { m: c, many: r.one ? 0 : 1, rv: r.fk, m2m: r.m2m, jt: r.jt, bk: 1 });
        }
        if (M.kind === 'dj' && !R.rel.has(rn || c.n.toLowerCase())) {
          R.rel.set(rn || c.n.toLowerCase(), {
            m: c,
            many: r.one ? 0 : 1,
            rv: r.fk,
            m2m: r.m2m,
            jt: r.jt,
            bk: 1,
            q: 1,
          });
        }
      }
    }
    for (const m of P.mods) {
      for (const b of m.top.values()) {
        if (
          b.k === 'var' &&
          b.v?.t === 'call' &&
          last(fnT(m, b.v)) === 'Table' &&
          /sqlalchemy|\.Table$/.test(P.refOf(m, F(b.v, 'function'))?.p || '')
        ) {
          const ps = posN(b.v);
          const t = P.tableKey(strOf(m, ps[0]), (kwV(m, b.v, 'schema') && strOf(m, kwV(m, b.v, 'schema'))) || '');
          if (!t) {
            continue;
          }
          const cols = new Map();
          for (const x of ps.slice(1)) {
            if (/Column$/.test(fnT(m, x))) {
              const q = posN(x);
              const n = strOf(m, q[0]);
              if (!n) {
                continue;
              }
              const fk = q.find((z) => /ForeignKey$/.test(fnT(m, z)));
              const ty = q.slice(1).find((z) => !/ForeignKey$|Sequence$|Identity$/.test(fnT(m, z)));
              cols.set(n, {
                c: n,
                ty: ty ? Tx(m, ty).slice(0, 40) : '',
                pk: kwV(m, x, 'primary_key') ? 1 : 0,
                nn: Tx(m, kwV(m, x, 'nullable')) === 'False' ? 1 : 0,
                fk: fk ? strOf(m, posN(fk)[0]) || Tx(m, posN(fk)[0]) : null,
                cm: (kwV(m, x, 'comment') && strOf(m, kwV(m, x, 'comment'))) || cmt(m, x),
                l: x.l,
                df: kwV(m, x, 'default'),
              });
            }
          }
          b.tbl = {
            t,
            cols,
            m,
            l: b.v.l,
            e: b.v.e,
            cm: (kwV(m, b.v, 'comment') && strOf(m, kwV(m, b.v, 'comment'))) || '',
          };
          (P.tbls ||= new Map()).set(t, b.tbl);
        }
      }
    }
    imper();
  });
}

/** モデルから、テーブルの定義を作る。 */
export function defineTableDefs(cx) {
  const { P, scanModel } = cx;

  /** 解析したモデルから作る、テーブルの定義。 */
  P.tableDefs = () => {
    const out = [];
    const fkOf = (x, all) => {
      if (x.fkm) {
        return scanModel(x.fkm) ? { cols: [x.c], t: x.fkm.model.t, r: [x.fkm.model.pk] } : null;
      }
      if (!x.fk) {
        return null;
      }
      const p = x.fk.split('.');
      if (p.length < 2) {
        return null;
      }
      let t = P.fkTable(x.fk);
      let r = p.slice(-1)[0];
      const c = P.classes.find((k) => k.n === t && k.model);
      if (c && !all.has(t)) {
        r = c.model.cols.get(r)?.c || r;
        t = c.model.t;
      }
      return { cols: [x.c], t, r: [r] };
    };
    const names = new Set([...P.models.values()].map((M) => M.t));
    for (const [c, M] of P.models) {
      if (!M.t || M.proxy || M.im) {
        continue;
      }
      const cs = [...M.cols.values()].filter((x) => !x.pt);
      out.push({
        name: M.t,
        comment: M.cm,
        cols: cs.map((x) => ({
          n: x.c,
          ty: x.ty || '',
          c: x.cm || '',
          ...(x.pk ? { pk: 1 } : {}),
          ...(x.nn ? { nn: 1 } : {}),
        })),
        fks: cs.map((x) => fkOf(x, names)).filter(Boolean),
        file: c.m.path || null,
        line: c.l,
        end: c.e,
        cls: c,
      });
    }
    for (const c of P.pseudos) {
      if (c.used) {
        out.push({
          name: c.model.t,
          comment: c.model.cm,
          cols: [...c.model.cols.values()].map((x) => ({ n: x.c, ty: x.ty, c: '' })),
          fks: [],
          file: null,
          line: 1,
          end: 1,
        });
      }
    }
    for (const b of P.tbls?.values() || []) {
      out.push({
        name: b.t,
        comment: b.cm,
        cols: [...b.cols.values()].map((x) => ({
          n: x.c,
          ty: x.ty,
          c: x.cm,
          ...(x.pk ? { pk: 1 } : {}),
          ...(x.nn ? { nn: 1 } : {}),
        })),
        fks: [...b.cols.values()].map((x) => fkOf(x, names)).filter(Boolean),
        file: b.m.path,
        line: b.l,
        end: b.e,
      });
    }
    return [...out, ...(P.jts || [])];
  };
}

/** マイグレーションから、テーブルの定義を作る。 */
export function defineMigrations(cx) {
  const { P, Tx, strOf, kwV, posN, fnT, cmt } = cx;

  /** Alembic のマイグレーションから、テーブルの定義を求める。 */
  P.migTables = (fs, parse) => {
    const tb = new Map();
    const info = fs
      .map((f) => {
        const r = parse(f.text);
        const g = (k) => new RegExp(`^${k}\\s*(?::[^=]+)?=\\s*['"]([^'"]+)`, 'm').exec(f.text)?.[1];
        return { f, r, id: g('revision'), dn: g('down_revision') };
      })
      .filter((x) => x.r);
    const byId = new Map(info.map((x) => [x.id, x]));
    const dp = (x, g = 0) => (x?.dn && g < 500 ? 1 + dp(byId.get(x.dn), g + 1) : 0);
    info.sort((a, b) => dp(a) - dp(b) || (a.f.path < b.f.path ? -1 : 1));
    for (const { f, r } of info) {
      const m = { text: f.text, cm: r.cm, path: f.path };
      const fns = new Map();
      for (const s of r.root.c) {
        if (s.t === 'function_definition') {
          fns.set(Tx(m, F(s, 'name')), s);
        }
      }
      const seen = new Set();
      const cols = (l) =>
        l.flatMap((x) =>
          /(^|\.)Column$/.test(fnT(m, x))
            ? (() => {
                const q = posN(x);
                const n = strOf(m, q[0]);
                const fk = q.find((z) => /ForeignKey$/.test(fnT(m, z)));
                return n
                  ? [
                      {
                        n,
                        ty: q[1]
                          ? Tx(m, q[1])
                              .replace(/^(sa|postgresql|sqlalchemy)\./, '')
                              .replace(/\(\)$/, '')
                              .slice(0, 40)
                          : '',
                        c: (kwV(m, x, 'comment') && strOf(m, kwV(m, x, 'comment'))) || cmt(m, x),
                        ...(kwV(m, x, 'primary_key') ? { pk: 1 } : {}),
                        ...(Tx(m, kwV(m, x, 'nullable')) === 'False' ? { nn: 1 } : {}),
                        fk: fk && strOf(m, posN(fk)[0]),
                      },
                    ]
                  : [];
              })()
            : x.t === 'list_splat' && x.c[0].t === 'call' && fns.has(Tx(m, F(x.c[0], 'function')))
              ? (() => {
                  const o = [];
                  const w = (n) => {
                    if (n.t === 'call' && /Column$/.test(fnT(m, n))) {
                      o.push(...cols([n]));
                    } else {
                      n.c.forEach(w);
                    }
                  };
                  w(fns.get(Tx(m, F(x.c[0], 'function'))));
                  return o;
                })()
              : [],
        );
      const w = (n) => {
        if (n.t === 'call') {
          const fn = fnT(m, n);
          const k = last(fn);
          const a = (F(n, 'arguments')?.c || []).filter((x) => x.t !== 'keyword_argument');
          const t = P.tableKey(strOf(m, a[0]), (kwV(m, n, 'schema') && strOf(m, kwV(m, n, 'schema'))) || '');
          if (k === 'create_table' && t) {
            const cs = cols(a.slice(1));
            const fks = cs
              .filter((c) => c.fk)
              .map((c) => ({ cols: [c.n], t: P.fkTable(c.fk), r: [c.fk.split('.').pop()] }));
            for (const x of a.slice(1)) {
              if (/ForeignKeyConstraint$/.test(fnT(m, x))) {
                const q = posN(x);
                const g = (z) => (z?.c || []).map((y) => strOf(m, y));
                const c = g(q[0]);
                const rr = g(q[1]);
                if (rr[0]) {
                  fks.push({ cols: c, t: P.fkTable(rr[0]), r: rr.map((y) => y.split('.').pop()) });
                }
              } else if (/PrimaryKeyConstraint$/.test(fnT(m, x))) {
                for (const y of posN(x)) {
                  const c = cs.find((z) => z.n === strOf(m, y));
                  if (c) {
                    c.pk = 1;
                  }
                }
              }
            }
            tb.set(t, {
              name: t,
              comment: (kwV(m, n, 'comment') && strOf(m, kwV(m, n, 'comment'))) || '',
              cols: cs.map(({ fk, ...c }) => c),
              fks,
              file: f.path,
              line: n.l,
              end: n.e,
            });
            return;
          }
          if (k === 'add_column') {
            const T1 = tb.get(t);
            if (T1) {
              T1.cols.push(...cols(a.slice(1)).map(({ fk, ...c }) => c));
            }
          } else if (k === 'drop_column') {
            const T1 = tb.get(t);
            const c = strOf(m, a[1]);
            if (T1) {
              T1.cols = T1.cols.filter((x) => x.n !== c);
            }
          } else if (k === 'drop_table') {
            tb.delete(t);
          } else if (k === 'rename_table' && tb.has(t)) {
            const T1 = tb.get(t);
            tb.delete(t);
            T1.name = strOf(m, a[1]) || t;
            tb.set(T1.name, T1);
          } else if (fns.has(fn) && !seen.has(fn)) {
            seen.add(fn);
            w(fns.get(fn));
          }
        }
        n.c.forEach(w);
      };
      if (fns.has('upgrade')) {
        w(fns.get('upgrade'));
      }
    }
    return [...tb.values()];
  };
}
