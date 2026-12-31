// メソッドの呼び出しの結果の取得。
import { GWT_LIB } from '../common/gwt-lib.js';
import { NEXT } from '../common/next.js';
import { EMP, LOOP, MAX_NEST, NIL, PL, S, SAME, UN, UNBOX, addends, alts, cv, jq, mayb, tally } from './common.js';

/** メソッドの呼び出しの結果を求めるメソッド。 */
export const callMethods = {
  call(ids, r, a, d) {
    if (ids.length > 1) {
      const l = ids.slice(0, 4).map((i) => this.call([i], r, a, d));
      return alts(l);
    }
    const id = ids[0];
    const M = this.v.m[id];
    const keep = { k: 'm', id, r, a };
    if (!M?.r && r && cv(r).k === 'lam') {
      const y = this.apply(r, a, d);
      if (cv(y).k !== '?') {
        return y;
      }
    }
    if (!M?.r && r && /\.name\(\)Ljava\/lang\/String;$/.test(id)) {
      return this.ext('java/lang/Enum', 'name', r, a, d, -1, null) || keep;
    }
    if (!M?.r || d > 48 || this.nest > MAX_NEST || this.stack.filter((x) => x === id).length > 1) {
      return keep;
    }
    this.stack.push(id);
    const f = this.frame(id, a, r);
    const l = M.r.map(([e]) => this.E(e, f, d + 1));
    this.stack.pop();
    const v =
      M.r.length === 2 && M.r[0][1].length === 1 && l.every((x) => x.k !== '?')
        ? this.boolRet(M, l, f, d)
        : alts(l.filter((x) => x.k !== '?'));
    if (v.k === '?') {
      return keep;
    }
    if (this.fl && M.ge && M.ge.length < 12) {
      const g = { k: 'gd', f, id };
      const h = this.held(v, g);
      if (h !== v) {
        return { ...keep, v: h };
      }
    }
    const y = cv(v);
    if (M.r.length === 1) {
      const e = this.x[M.r[0][0]];
      if (e?.[0] === 'f' && this.x[e[3]]?.[0] === 'this' && r) {
        return y;
      }
    }
    return this.plain(y) && !(this.fl && M.r.length > 1 && id.endsWith(')Ljava/util/Optional;'))
      ? y
      : { ...keep, v: y };
  },

  boolRet(M, l, f, d) {
    const c = this.E(M.r[0][1][0], f, d + 1);
    return l[0] === l[1] ? l[0] : { k: 'alt', c, a: l };
  },

  plain(e, d = 0) {
    return (
      [
        'c',
        's',
        'req',
        'q',
        'now',
        'obj',
        'new',
        'row',
        'lam',
        'this',
        'arr',
        'f',
        'cls',
        'T',
        'par',
        'gen',
        'ctx',
        'ses',
        'wid',
      ].includes(e.k) ||
      (e.k === 'alt' && !e.c && d < 2 && e.a.length < 5 && e.a.every((x) => this.plain(cv(x), d + 1)))
    );
  },

  /** レコードが保持する一覧に、作成と同じ処理の中で追加した要素を加える（m.computeIfAbsent(k, …).list().add(x) など）。 */
  added(o, n, e) {
    const y = cv(e);
    if (y.k !== 'obj' || !y.fr?.m || !/^java\/util\//.test(y.o) || y.b || y.pr) {
      return e;
    }
    if (!this.accU) {
      this.accU = new Map();
      for (const id in this.v.m) {
        for (const u of this.v.m[id].u || []) {
          const q = this.x[u[0]];
          if (u[1] !== 'add' || q?.[0] !== 'm' || q[1].length !== 1) {
            continue;
          }
          const k = q[1][0].split('(')[0];
          const d = k.lastIndexOf('.');
          if (this.v.recs[k.slice(0, d)]) {
            (this.accU.get(k) || this.accU.set(k, []).get(k)).push([id, u]);
          }
        }
      }
    }
    const l = this.accU.get(o + '.' + n);
    if (!l || this.ents(y).length) {
      return e;
    }
    const M = this.v.m;
    const host = (id) => M[id]?.h || id;
    const H = host(y.fr.m);
    const k = y.x + '|' + y.fr.m;
    this.accM ??= new Map();
    if (this.accM.has(k)) {
      const b = this.accM.get(k);
      return b ? { ...y, b } : e;
    }
    this.accM.set(k, null);
    const out = [];
    for (const [id, u] of l) {
      if (host(id) !== H) {
        continue;
      }
      const fs = id === y.fr.m ? [y.fr] : [];
      if (!fs.length && id !== H) {
        const F = this.frame(H, [], y.fr.th);
        for (const q of M[H]?.s || []) {
          if (q[0].includes(id)) {
            fs.push(
              this.frame(
                id,
                q[1].map((j) => this.E(j, F, 4)),
                q[2] >= 0 ? this.E(q[2], F, 4) : null,
                q[5] >= 0 ? this.content(this.E(q[5], F, 4)) : null,
              ),
            );
          }
        }
      }
      for (const f of fs) {
        const z = this.E(u[4][0], f, 5);
        if (cv(z).k !== '?') {
          out.push(z);
        }
      }
    }
    const b = out.length ? alts(out) : null;
    this.accM.set(k, b);
    return b ? { ...y, b } : e;
  },

  /** レコードの生成。別のコンストラクタに渡している場合は、渡した引数に置き換える。 */
  rec(o, a, id, d = 0) {
    for (let i = 0; i < 5; i++) {
      const D = id && this.v.m[id]?.dl;
      if (!D) {
        break;
      }
      const f = this.frame(id, a);
      a = D[1].map((j) => this.E(j, f, d + 1));
      id = D[0];
    }
    return { k: 'new', o, a };
  },

  apply(l, a, d = 0) {
    l = cv(l);
    if (l.k === 'x' && l.n === 'identity') {
      return a[0] || UN;
    }
    if (l.k !== 'lam') {
      return UN;
    }
    if (l.map) {
      const r = this.row(a[0]);
      return this.apply(l.map, r?.sel ? r.sel.map((x) => this.pick(r, x)) : a, d);
    }
    let all = [...l.cap, ...a];
    if (l.g) {
      return this.col(all[0] || UN, l.g[0], l.g[1]);
    }
    if (l.nw) {
      return /^java\/util\//.test(l.o) ? all[0] || UN : this.rec(l.o, all, l.cid, d);
    }
    let th = null;
    if (l.inst) {
      th = all[0];
      all = all.slice(1);
    }
    if (l.id) {
      const M = this.v.m[l.id];
      if (!M?.r) {
        return { k: 'm', id: l.id, r: th, a: all };
      }
      const f = this.frame(l.id, all, th, a[0]);
      if (this.stack.filter((x) => x === l.id).length > 1 || d > 48) {
        return UN;
      }
      this.stack.push(l.id);
      const r = alts(M.r.map(([e]) => this.E(e, f, d + 1)).filter((x) => x.k !== '?'));
      this.stack.pop();
      return r;
    }
    return this.ext(l.o, l.n, th, all, d + 1, -1, null);
  },

  /** 一覧・Optional などの中身。 */
  content(r, d = 0) {
    r = cv(r);
    if (d > 50) {
      return UN;
    }
    if (r.nil) {
      return EMP;
    }
    if (r.k === 'mp') {
      return alts(r.e.map(([k, v]) => (cv(v).k === '?' ? v : { ...cv(v), key: k })));
    }
    if (r.k === 'arr') {
      return alts(r.a.map((x) => this.content2(x)));
    }
    if (r.k === 'obj' && r.o === 'java/util/Array') {
      if (r.fr.memo.get((this.raw ? 'e' : 'E') + r.x) === PL) {
        return LOOP;
      }
      const l = this.ents(r).map((z) => z.e);
      const t = l.some((z) => addends(z)) ? tally(l) : null;
      return t || (l.length ? alts(l) : UN);
    }
    if (r.k === 'obj' && /^java\/util\//.test(r.o)) {
      const l = this.ents(r).map((z) => (z.key ? { ...cv(z.e), key: z.key } : z.e));
      if (r.b && !(r.b.k === 'c')) {
        l.push(this.content(r.b, d + 1));
      }
      const h = l.filter((z) => cv(z).k !== '?' || z.key);
      return h.length ? alts(h) : l.length ? alts(l) : UN;
    }
    if (r.none) {
      return r;
    }
    if (r.k === 'alt') {
      return alts(r.a.map((x) => this.content(x, d + 1)).filter((x) => x.k !== '?'));
    }
    return r;
  },

  content2(x) {
    return x;
  },

  /** Map の forEach など、キーと値を受け取る処理に渡す中身。 */
  entry(c, el, fr, n) {
    if (n < 2 || cv(c).key) {
      return c;
    }
    const x = this.x[el];
    const k = this.keys(this.E(x[0] === 'el' ? x[1] : el, fr));
    return cv(k).k === '?' ? c : { ...cv(c), key: k };
  },

  /** Map のキー。 */
  keys(r, d = 0) {
    r = cv(r);
    if (d > 6) {
      return UN;
    }
    if (r.k === 'mp') {
      return alts(r.e.map((z) => z[0]));
    }
    if (r.nil) {
      return EMP;
    }
    if (r.k === 'alt') {
      const l = r.a.map((x) => this.keys(x, d + 1));
      const h = l.filter((x) => cv(x).k !== '?');
      return alts(h.length ? h : l);
    }
    if (r.k === 'obj') {
      const l = this.ents(r)
        .map((z) => z.key)
        .filter(Boolean);
      if (r.b && r.b.k !== 'c') {
        const y = this.keys(r.b, d + 1);
        if (cv(y).k !== '?') {
          l.push(y);
        }
      }
      if (l.length) {
        return alts(l);
      }
    }
    return r.key || cv(this.content(r)).key || UN;
  },

  // ---------- ライブラリの呼び出し ----------
  ext(o, n, r0, a, d, i, fr) {
    const ec = { self: this, o, n, r0, a, d, i, fr };
    let handled = extCommon(ec);
    if (handled !== NEXT) {
      return handled;
    }
    handled = extWeb(ec);
    if (handled !== NEXT) {
      return handled;
    }
    handled = extNumber(ec);
    if (handled !== NEXT) {
      return handled;
    }
    return extUtil(ec);
  },

  /** GWT・SmartGWT の画面部品の値。 */
  widget(o, n, r, a) {
    /** 画面イメージの入力欄と対応付けるための、部品を設定するフィールド。 */
    const key = (e, d = 0) => {
      const y = cv(e);
      return !y || d > 4 ? '' : y.k === 'f' ? `${y.o}.${y.n}` : y.k === 'x' && y.r ? key(y.r, d + 1) : '';
    };
    const nm = (e, d = 0) => {
      const y = cv(e);
      if (!y || d > 4) {
        return '';
      }
      if (y.k === 'f') {
        return this.v.ui?.[y.o + '.' + y.n] || y.n;
      }
      if (y.k === 'x' && y.r) {
        return nm(y.r, d + 1);
      }
      if (y.k === 'new' || y.k === 'obj') {
        const t = (y.a || [])
          .map(cv)
          .filter((z) => z?.k === 'c' && typeof z.v === 'string')
          .map((z) => z.v);
        return t[t.length - 1] || '';
      }
      return '';
    };
    if (
      /^(getValue|getText|getValueAsString|getValueOrThrow|getSelectedValue|getSelectedItemText|getDisplayValue|getItemText|isChecked|getHTML|getValueAsDate|getValueAsInteger|getValueAsBoolean)$/.test(
        n,
      ) &&
      r &&
      !/\/(JSONValue|JSONString|Record|ListGridRecord|Element|NodeList)$/.test(o)
    ) {
      const k = a[0] && cv(a[0]);
      return {
        k: 'wid',
        wk: k?.k === 'c' && typeof k.v === 'string' ? `#${k.v}` : key(r),
        n: (k?.k === 'c' && typeof k.v === 'string' ? this.v.ui?.['#' + k.v] || k.v : nm(r)) || '入力項目',
      };
    }
    if (/^getAttribute(AsString|AsInt|AsDate|AsDouble|AsBoolean|AsLong|AsObject)?$/.test(n) && a[0]) {
      const k = cv(a[0]);
      if (k.k === 'c') {
        return { k: 'wid', n: this.v.ui?.['#' + k.v] || String(k.v), rec: 1, wk: `#${k.v}` };
      }
    }
    return null;
  },
};

/** リアクティブ・関数の呼び出しなど、共通の処理の戻り値を求める。 */
function extCommon(ec) {
  const { r0, a, d, self } = ec;

  if (/^reactor\/core\/publisher\/(Mono|Flux)$/.test(ec.o)) {
    const mono = ec.o.endsWith('Mono');
    if (/^(just|justOrEmpty|fromIterable|fromStream)$/.test(ec.n)) {
      return a[0] || UN;
    }
    if (
      /^(block|blockOptional|blockFirst|blockLast|cache|log|share|doOn\w+|onError\w*|retry\w*|timeout|subscribeOn|publishOn|as|single|next|collectList|checkpoint|contextWrite|delay\w*|limitRate|take)$/.test(
        ec.n,
      )
    ) {
      return r0 || UN;
    }
    ec.n =
      {
        defaultIfEmpty: 'orElse',
        switchIfEmpty: 'or',
        flatMapMany: 'flatMap',
        concatMap: 'flatMap',
        flatMapSequential: 'flatMap',
        thenReturn: 'orElse',
      }[ec.n] || ec.n;
    ec.o = mono ? 'java/util/Optional' : 'java/util/stream/Stream';
  }
  const r = r0 ? cv(r0) : null;
  const keep = { k: 'x', o: ec.o, n: ec.n, r: r0, a };
  if (
    r?.k === 'lam' &&
    /^java\/util\/(function\/|concurrent\/Callable$)/.test(ec.o) &&
    /^(get|apply|call|test|applyAs\w+|getAs\w+)$/.test(ec.n)
  ) {
    const y = self.apply(r, a, d);
    if (cv(y).k !== '?') {
      return y;
    }
  }
  if (ec.o === 'sql') {
    return { k: 'x', o: ec.o, n: ec.n, r: null, a };
  }
  if (ec.n === 'clone' && r?.k === 'arr' && !a.length) {
    return r;
  }
  if (/ThreadLocal$/.test(ec.o)) {
    return { k: 'ctx' };
  }
  if (/SecurityContextHolder$/.test(ec.o)) {
    return { k: 'ctx' };
  }
  if (ec.n === 'now' || (/Clock$/.test(ec.o) && /^(instant|millis)$/.test(ec.n))) {
    return { k: 'now', d: S(ec.o) };
  }
  if (ec.n === 'currentTimeMillis' || /^current(Timestamp|LocalDateTime|OffsetDateTime|Date|Instant)$/.test(ec.n)) {
    return { k: 'now' };
  }
  if (ec.n === 'getInstance' && /Calendar$/.test(ec.o)) {
    return { k: 'now' };
  }
  if (ec.n === 'getTime' && /^java\/(util|sql)\/(Date|Calendar|Timestamp|GregorianCalendar)$/.test(ec.o) && r) {
    return r;
  }
  if (ec.n === 'randomUUID') {
    return { k: 'gen', n: 'UUID' };
  }
  if (/ResultSet$|SqlRowSet$|\/Row$/.test(ec.o) && r?.k === 'row' && /^(get|unwrap)/.test(ec.n) && a[0]) {
    const c = cv(a[0]).v;
    const h = typeof c === 'number' ? r.sel?.[c - 1] : typeof c === 'string' ? self.field(r, c, '') : null;
    return h ? (typeof c === 'number' ? self.pick(r, h) : h) : UN;
  }
  if (/ResultSet$|SqlRowSet$/.test(ec.o) && r?.k === 'row' && /^(next|first|last|absolute)$/.test(ec.n)) {
    return keep;
  }
  if (/\/item\/file\/transform\/(Default)?FieldSet$/.test(ec.o) && /^read/.test(ec.n) && a[0]) {
    const c = cv(a[0]);
    if (c.k === 'c') {
      return { k: 'ses', n: typeof c.v === 'number' ? `${c.v + 1}列目` : String(c.v), lb: r?.lb || '入力ファイル' };
    }
  }
  if (/\/function\/server\/ServerRequest$|\/servlet\/function\/ServerRequest$/.test(ec.o)) {
    const c = a[0] && cv(a[0]);
    if (/^(bodyToMono|bodyToFlux|body|formData|awaitBody|multipartData|bind)$/.test(ec.n)) {
      return { k: 'req', s: 'body', p: [] };
    }
    if (/^(pathVariable|queryParam|param)$/.test(ec.n) && c?.k === 'c') {
      return { k: 'req', s: ec.n === 'pathVariable' ? 'path' : 'query', p: [String(c.v)] };
    }
  }
  Object.assign(ec, { r, keep });
  return NEXT;
}

/** リクエスト・セッションから取得する値を求める。 */
function extWeb(ec) {
  const { a, d, i, fr, r, keep, self } = ec;

  if (/\/(Http)?ServletRequest(Wrapper)?$/.test(ec.o)) {
    const c = a[0] && cv(a[0]);
    if (/^(getParameter|getParameterValues|getPart)$/.test(ec.n) && c?.k === 'c') {
      return { k: 'req', s: 'query', p: [String(c.v)], leaf: 1 };
    }
    if (ec.n === 'getHeader' && c?.k === 'c') {
      return { k: 'req', s: 'header', p: [String(c.v)] };
    }
    if (ec.n === 'getSession') {
      return { k: 'x', o: ec.o, n: ec.n, r: null, a: [] };
    }
    if (/^(getRemoteUser|getRemoteAddr|getUserPrincipal)$/.test(ec.n)) {
      return { k: 'ctx' };
    }
  }
  if (r?.k === 'ses' && !r.n && ec.n === 'get' && /(^|\/)\w*(Map|Session)$/.test(ec.o) && a[0]) {
    return { k: 'ses', n: self.tx(a[0]).replace(/[「」]/g, '') };
  }
  if (/\/ActionContext$/.test(ec.o) && ec.n === 'getSession') {
    return { k: 'ses', n: '' };
  }
  if (/\/HttpSession$/.test(ec.o) && /^get(Attribute|Value)$/.test(ec.n) && a[0]) {
    return { k: 'ses', n: self.tx(a[0]).replace(/[「」]/g, '') };
  }
  if (GWT_LIB.test(ec.o)) {
    const w = self.widget(ec.o, ec.n, r, a);
    if (w) {
      return w;
    }
  }
  if (/\/Transaction(Template|Operations)$/.test(ec.o) && ec.n === 'execute' && a[0]) {
    const y = self.apply(a[0], [UN], d);
    if (cv(y).k !== '?') {
      return y;
    }
  }
  if (
    /^org\/springframework\/batch\/.*\/(Chunk|ExecutionContext)$/.test(ec.o) &&
    /^(getItems|iterator|stream|spliterator)$/.test(ec.n)
  ) {
    return r || UN;
  }
  if (jq(ec.o)) {
    return self.jooq(ec.o, ec.n, r, a, d, i, fr) || keep;
  }

  return NEXT;
}

/** 数値の計算の結果を求める。 */
function extNumber(ec) {
  const { a, r, keep } = ec;

  if (/^java\/(lang|math)\//.test(ec.o)) {
    if (/String(Builder|Buffer)$/.test(ec.o) && ec.n === 'toString' && r?.k === 'new' && r.a.length) {
      return { k: 'cat', r: '\u0001'.repeat(r.a.length), a: r.a };
    }
    if (ec.n === 'valueOf' && !r && a.length === 1) {
      return a[0];
    }
    if (UNBOX.test(ec.n) && r) {
      return r;
    }
    return keep;
  }

  return NEXT;
}

/** java.util の処理の結果を求める。 */
function extUtil(ec) {
  const { a, d, i, fr, r, keep, self } = ec;

  if (/^java\/util\//.test(ec.o)) {
    if (/^(requireNonNull|ofNullable|unmodifiable\w+|synchronized\w+|copyOf|nullsFirst|nullsLast)$/.test(ec.n)) {
      return a[0] || UN;
    }
    if (ec.n === 'requireNonNullElse') {
      return alts([a[0], a[1]]);
    }
    if (/^(of|asList|singletonList|singleton|concat|ofEntries)$/.test(ec.n) && !r) {
      const l = a.flatMap((x) => (cv(x).k === 'arr' ? cv(x).a : [x]));
      if (/\/Map$/.test(ec.o) && l.length) {
        return { k: 'mp', e: l.map((x, j) => [l[j - 1], x]).filter((x, j) => j % 2) };
      }
      return l.length ? alts(l) : NIL;
    }
    if (ec.n === 'entry') {
      return cv(a[1]).k === '?' ? a[1] : { ...cv(a[1]), key: a[0] };
    }
    if (/^empty(List|Set|Map|Iterator|Sorted\w+|Navigable\w+)$/.test(ec.n)) {
      return NIL;
    }
    if (ec.n === 'noneOf') {
      return { k: 'obj', x: i, fr, b: null, pr: null, o: ec.o };
    }
    if (/^empty/.test(ec.n)) {
      return { k: 'c', v: null };
    }
    if (!r) {
      if (/Collectors$/.test(ec.o)) {
        return { k: 'coll', n: ec.n, a };
      }
      if (/^(max|min)$/.test(ec.n)) {
        return self.content(a[0]);
      }
      return keep;
    }
    if (ec.n === 'getKey') {
      if (r.key) {
        return r.key;
      }
      if (r.k === 'alt') {
        const l = r.a.map((z) => cv(z).key).filter(Boolean);
        if (l.length) {
          return alts(l);
        }
      }
    }
    if (/^(keySet|navigableKeySet|descendingKeySet|firstKey|lastKey)$/.test(ec.n)) {
      const y = self.keys(r);
      if (cv(y).k !== '?' || cv(y).none) {
        return y;
      }
    }
    if (r.none || r.nil) {
      if (/^(orElse|getOrDefault)$/.test(ec.n)) {
        return a[a.length - 1];
      }
      if (ec.n === 'orElseGet' || ec.n === 'or') {
        return self.apply(a[0], [], d);
      }
      if (/^(size|sum|count)$/.test(ec.n)) {
        return { k: 'c', v: 0 };
      }
      if (/^(isEmpty|allMatch|noneMatch)$/.test(ec.n)) {
        return { k: 'c', v: 1 };
      }
      if (/^(isPresent|anyMatch|contains|containsKey|containsAll)$/.test(ec.n)) {
        return { k: 'c', v: 0 };
      }
      if (ec.n === 'reduce' && a.length > 1) {
        return a[0];
      }
      if (!/^(add|put|addAll|putAll)$/.test(ec.n)) {
        return r.none
          ? r
          : /^(stream|iterator|entrySet|values|filter|toList|sorted|distinct|limit|skip|map|collect|parallelStream|copyOf)$/.test(
                ec.n,
              )
            ? NIL
            : EMP;
      }
    }
    if (ec.n === 'reduce' && a.length) {
      const f = cv(a[a.length > 1 ? 1 : 0]);
      const c = self.content(r, d);
      if (f?.k === 'lam') {
        if (/^(add|sum|plus)$/.test(f.n) && !f.id) {
          const z = a.length > 1 ? cv(a[0]) : null;
          const zero = !z || (z.k === 'c' && z.v === 0) || (z.k === 's' && z.n === 'ZERO');
          return { k: 'acc', i: z || { k: 'c', v: 0 }, a: [c], sum: zero ? 1 : 0 };
        }
        const y = self.apply(f, [LOOP, c], d);
        if (cv(y).k !== '?') {
          return a.length > 1 ? alts([a[0], y]) : y;
        }
      }
    }
    if (UNBOX.test(ec.n)) {
      return self.content(r, d);
    }
    if (/^(min|max)$/.test(ec.n) && a.length === 1) {
      return self.content(r, d);
    }
    if (self.fl && ec.n === 'filter' && a.length === 1 && cv(a[0]).k === 'lam') {
      const z = r.k === 'obj' && r.o !== 'java/util/Array' && !/^java\//.test(r.o || '') ? r : self.content(r, d);
      const c = self.apply(a[0], [z], d);
      return cv(c).k === '?' ? z : self.held(z, c);
    }
    if (SAME.has(ec.n)) {
      return /^(entrySet|keySet|values|stream|iterator|toList|filter|sorted|distinct|limit)$/.test(ec.n) &&
        r.k === 'obj'
        ? r
        : self.content(r, d);
    }
    if (/^(map|flatMap|mapToObj|mapToLong|mapToInt|mapToDouble|mapMulti)$/.test(ec.n)) {
      const v = self.apply(a[0], [self.content(r, d)], d);
      return v.k === '?' ? UN : self.content(v, d);
    }
    if (ec.n === 'orElse') {
      return cv(a[0]).k === 'c' && cv(a[0]).v === null ? mayb(self.content(r, d)) : alts([self.content(r, d), a[0]]);
    }
    if (ec.n === 'or') {
      return alts([self.content(r, d), self.apply(a[0], [], d)]);
    }
    if (ec.n === 'orElseGet') {
      return alts([self.content(r, d), self.apply(a[0], [], d)]);
    }
    if (/^(get|getOrDefault|remove)$/.test(ec.n) && r.k === 'row' && a[0] && typeof cv(a[0]).v === 'string') {
      const y = self.jooq('org/jooq/Record', 'get', r, [a[0]], d, i, fr);
      if (y) {
        return ec.n === 'getOrDefault' ? alts([y, a[1]]) : y;
      }
    }
    if (
      /^(get|getOrDefault|remove|merge|compute|computeIfAbsent|computeIfPresent|floorEntry|ceilingEntry|firstEntry|lastEntry|lowerEntry|higherEntry|pollFirstEntry|pollLastEntry)$/.test(
        ec.n,
      )
    ) {
      if (r.k === 'mp') {
        const k = self.tx(a[0]);
        const h = r.e.find((z) => self.tx(z[0]) === k);
        return h ? h[1] : mayb(alts(r.e.map((z) => z[1])));
      }
      const c = self.content(r, d);
      return ec.n === 'getOrDefault' ? (cv(c).k === '?' && cv(c).none ? a[1] : alts([c, a[1]])) : mayb(c);
    }

    if (ec.n === 'collect') {
      const c = cv(a[0]);
      const x = self.content(r, d);
      if (c?.k === 'coll') {
        const K = (v) => (cv(v).k === '?' ? v : { ...cv(v), key: self.apply(c.a[0], [x], d) });
        if (c.n === 'toMap' && c.a[1]) {
          return K(self.apply(c.a[1], [x], d));
        }
        if (c.n === 'groupingBy' && c.a.length === 1) {
          return K(x);
        }
        if (/^(mapping)$/.test(c.n)) {
          return self.apply(c.a[0], [x], d);
        }
        if (c.n === 'groupingBy' && c.a.length > 1) {
          const q = cv(c.a[c.a.length - 1]);
          if (q?.k === 'coll' && q.n === 'mapping') {
            return K(self.apply(q.a[0], [x], d));
          }
        }
        if (/joining|counting|summing|averaging|reducing/.test(c.n)) {
          return { k: 'x', o: ec.o, n: c.n, r: x, a: [] };
        }
      }
      return x;
    }
    return keep;
  }
  return keep;
}
