// 画面の式の静的な評価。実行時に決まる値（API の応答など）は、取得元を記録して先に進む。
import ts from 'typescript';
import { SK } from '../common.js';
import { assignIndex } from './assigns.js';
import { arrayCall, elemOf, objectCall, stringCall } from './builtins.js';
import { display, vueCall } from './vue-calls.js';
import {
  Fn,
  Lazy,
  Maybe,
  Mix,
  Obj,
  Ref,
  Unk,
  concat,
  fromApi,
  isEmpty,
  isLate,
  originsOf,
  other,
  plain,
  truth,
} from './values.js';

/** 関数・部品の1回の呼び出しで使う変数の値。up は外側、inst は部品。 */
export class Frame {
  constructor(node, up, inst) {
    this.node = node;
    this.up = up;
    this.inst = inst ?? up?.inst;
    this.b = new Map();
    this.memo = new Map();
  }
}

const RESERVED = { undefined, NaN, Infinity };
/** ブラウザーが値を設定する、window の項目。そのほかの項目は、アプリが設定するまで値がない。 */
const WINDOW =
  /^(location|navigator|document|screen|history|localStorage|sessionStorage|crypto|performance|matchMedia|(inner|outer)(Width|Height)|(scroll|page)[XY]|devicePixelRatio|origin|name|parent|top|opener|visualViewport|Intl|Date|Math|JSON)$/;

export function evaluator(cx) {
  const { ck, isFn, symAt, fnId, callsTo } = cx;
  const assigns = assignIndex(symAt);
  const x = { cx, ev, prop, call, declValue, loaded, apiAt: cx.apiAt, steps: 0, depth: 0, touched: 0, hit: 0 };
  const modules = new Map();

  /** 変数を宣言している関数・ファイルの frame。 */
  function owner(decl, f) {
    const sf = decl.getSourceFile();
    for (let q = f; q; q = q.up) {
      if (q.node && q.node.getSourceFile() === sf && q.node.pos <= decl.pos && q.node.end >= decl.end) {
        return q;
      }
    }
    let m = modules.get(sf);
    if (!m) {
      modules.set(sf, (m = new Frame(sf, null, null)));
    }
    return m;
  }

  /** 計算の途中で状態（ref など）を参照したかどうかも、結果とともに保存する。 */
  function memoized(memo, key, get) {
    const h = memo.get(key);
    if (h) {
      x.touched += h.t;
      return h.v;
    }
    memo.set(key, { v: undefined, t: 1 });
    const t0 = x.touched;
    const v = get();
    memo.set(key, { v, t: x.touched > t0 ? 1 : 0 });
    return v;
  }

  /** 宣言（変数・引数・関数）の値。 */
  function declValue(decl, f) {
    for (let q = f; q; q = q.up) {
      if (q.b.has(decl)) {
        return q.b.get(decl);
      }
    }
    if (ts.isFunctionDeclaration(decl) || ts.isMethodDeclaration(decl)) {
      return optionMember(decl, f) ?? new Fn(decl, owner(decl, f));
    }
    if (ts.isParameter(decl)) {
      return paramValue(decl, f);
    }
    if (ts.isBindingElement(decl)) {
      const o = owner(decl, f);
      return memoized(o.memo, decl, () => tag(bindingValue(decl, f), decl, o));
    }
    if (ts.isVariableDeclaration(decl)) {
      const o = owner(decl, f);
      return memoized(o.memo, decl, () => variable(decl, o, f));
    }
    if (ts.isPropertyAssignment(decl) || ts.isShorthandPropertyAssignment(decl)) {
      return optionMember(decl, f) ?? ev(decl.initializer || decl.name, f);
    }
    if (ts.isEnumDeclaration(decl)) {
      let i = 0;
      return new Obj(
        decl.members.map((m) => {
          const v = m.initializer ? ev(m.initializer, f) : i;
          i = typeof v === 'number' ? v + 1 : i + 1;
          return [m.name.text, v];
        }),
      );
    }
    return other(decl.name?.getText?.() || '');
  }

  /** 後から代入した値を探せるように、変数の宣言を記録する。 */
  function tag(v, decl, f) {
    if (v?.rx && !v.rx.some((r) => r.decl === decl)) {
      v.rx.push({ decl, f });
    }
    return v;
  }

  function variable(decl, o, f) {
    if (ts.isForOfStatement(decl.parent.parent)) {
      return elemOf(ev(decl.parent.parent.expression, f));
    }
    if (!decl.initializer) {
      return loaded(undefined, [{ decl, f: o }], []);
    }
    const v = tag(ev(decl.initializer, o), decl, o);
    return v instanceof Ref || !isEmpty(v) ? v : loaded(v, [{ decl, f: o }], []);
  }

  /** 初期値が空の変数に、後から代入する値（API の応答など）を求める。 */
  function loaded(v0, rx, path) {
    const list = [];
    for (const { decl, f } of rx) {
      const sf = typeof decl === 'string' ? f.node.getSourceFile() : decl.getSourceFile();
      for (const a of assigns(sf).get(decl) || []) {
        if (a.path.length <= path.length && a.path.every((k, i) => k === path[i])) {
          list.push({ ...a, f, rest: path.slice(a.path.length) });
        }
      }
    }
    if (!list.length || x.depth > 40) {
      return v0;
    }
    x.depth++;
    const pushed = [];
    let hit;
    for (const a of list.slice(0, 12)) {
      if (a.push && !a.rest.length) {
        pushed.push(...pushedValues(a));
        continue;
      }
      let v = ev(a.rhs, a.f);
      for (const k of a.rest) {
        v = prop(v, k);
      }
      if (!isEmpty(v) && fromApi(v)) {
        hit = v;
        break;
      }
    }
    x.depth--;
    return hit ?? (pushed.length && (!v0 || Array.isArray(v0)) ? pushed : v0);
  }

  /**
   * 初期値が false の変数を、画面を開いたときの処理（onMounted、immediate を指定した watch など）で true にするか。
   * false に戻す処理がある変数（読み込み中の表示など）は、対象にしない。
   */
  function raised(rx) {
    for (const { decl, f } of rx) {
      if (typeof decl === 'string') {
        continue;
      }
      const l = assigns(decl.getSourceFile()).get(decl) || [];
      if (l.length && l.every((a) => a.rhs.kind === SK.TrueKeyword && !a.path.length)) {
        if (l.some((a) => atStart(a.rhs, f))) {
          return true;
        }
      }
    }
    return false;
  }
  /** 画面を開いたときに実行する処理か。if の条件も評価する。 */
  function atStart(n, f) {
    for (let c = n, p = n.parent; p; c = p, p = p.parent) {
      if (ts.isIfStatement(p) && c !== p.expression) {
        const r = truth(ev(p.expression, f));
        if (r.v !== (c === p.thenStatement)) {
          return false;
        }
      } else if (isFn(p)) {
        const call = p.parent;
        const name = ts.isCallExpression(call) && call.arguments.includes(p) ? call.expression.getText() : '';
        return (
          /^(onMounted|onBeforeMount|onActivated|watchEffect)$/.test(name) ||
          (name === 'watch' && /\bimmediate:\s*true\b/.test(call.arguments[2]?.getText() || ''))
        );
      } else if (!ts.isBinaryExpression(p) && !ts.isExpressionStatement(p) && !ts.isBlock(p)) {
        return ts.isSourceFile(p);
      }
    }
    return false;
  }

  /**
   * v-model などの対象の変数。一時的に別の値を設定できるように、{ id, key, get, set } を返す。
   * set は、元の値に戻す関数を返す。変数を特定できない場合は null。
   * all は、値を参照した回数（x.hit）を数えられないことを表す。
   */
  function slotOf(n, f) {
    while (n && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n))) {
      n = n.expression;
    }
    if (!n) {
      return null;
    }
    const inMap = (id, m, key, get) => ({
      id,
      key,
      all: 1,
      get,
      set: (v) => {
        const had = m.has(key);
        const old = m.get(key);
        m.set(key, typeof key === 'string' ? v : { v, t: 1 });
        return () => (had ? m.set(key, old) : m.delete(key));
      },
    });
    const ofRef = (r) => ({
      id: r,
      key: '',
      get: () => plainRef(r),
      set: (v) => {
        const old = r.get;
        r.get = () => {
          x.hit++;
          return v;
        };
        return () => (r.get = old);
      },
    });
    if (ts.isIdentifier(n)) {
      const v = ev(n, f);
      const d = symAt(n)?.valueDeclaration;
      if (v instanceof Ref) {
        return ofRef(v);
      }
      return d && ts.isPropertyAssignment(d) && isInData(d)
        ? inMap(d, owner(d, f).memo, d, () => plainRef(ev(n, f)))
        : null;
    }
    if (!ts.isPropertyAccessExpression(n)) {
      return null;
    }
    const b = ev(n.expression, f);
    if (b instanceof Ref && n.name.text === 'value') {
      return ofRef(b);
    }
    const o = plainRef(b);
    const r = o instanceof Obj ? o.m.get(n.name.text) : null;
    if (r instanceof Ref) {
      return ofRef(r);
    }
    return o instanceof Obj ? inMap(o, o.m, n.name.text, () => plainRef(ev(n, f))) : null;
  }

  /** push で追加する値。固定の一覧の繰り返しの中では、要素ごとに求める。 */
  function pushedValues({ rhs, f }) {
    let p = rhs;
    while (p && !ts.isForOfStatement(p) && !isFn(p)) {
      p = p.parent;
    }
    const d =
      p && ts.isForOfStatement(p) && ts.isVariableDeclarationList(p.initializer) && p.initializer.declarations[0];
    const l = d ? ev(p.expression, f) : null;
    if (!Array.isArray(l) || l.length < 2) {
      return [ev(rhs, f)];
    }
    return l.slice(0, 40).map((v) => {
      const q = new Frame(null, f);
      q.b.set(d, v);
      return ev(rhs, q);
    });
  }

  /** 値を渡していない引数。呼び出し元と、監視の対象・一覧の要素などから求める。 */
  function paramValue(decl, f) {
    const fn = decl.parent;
    const i = fn.parameters.indexOf(decl);
    const o = owner(decl, f);
    return memoized(o.memo, decl, () => {
      const p = fn.parent;
      if (ts.isCallExpression(p) && p.arguments.includes(fn)) {
        const name = p.expression.getText();
        if (/^watch(Effect)?$/.test(name) && i === 0) {
          const v = ev(p.arguments[0], f);
          return v instanceof Fn ? call(v, []) : v;
        }
        if (ts.isPropertyAccessExpression(p.expression) && i === 0) {
          const v = ev(p.expression.expression, f);
          return p.expression.name.text === 'then' ? v : elemOf(v);
        }
      }
      for (const c of (callsTo.get(fnId.get(fn)) || []).slice(0, 4)) {
        if (c.arguments?.[i]) {
          const v = ev(c.arguments[i], f);
          // ほかのファイルから渡す値は、応答そのもの（ログイン中の利用者など）だけを使用する。通知の文言などは表示しない
          if (fromApi(v) && (v instanceof Unk || c.getSourceFile() === fn.getSourceFile())) {
            return v;
          }
        }
      }
      return decl.initializer ? ev(decl.initializer, f) : other(decl.name.getText());
    });
  }

  function bindingValue(decl, f) {
    const pat = decl.parent;
    const from = declValue(pat.parent, f);
    let v;
    if (ts.isArrayBindingPattern(pat)) {
      v = Array.isArray(from) ? from[pat.elements.indexOf(decl)] : elemOf(from);
    } else if (decl.dotDotDotToken) {
      return from;
    } else {
      v = prop(from, (decl.propertyName || decl.name).text ?? '');
    }
    return v === undefined && decl.initializer ? ev(decl.initializer, f) : v;
  }

  /** オプション形式の部品（data・computed・methods）の値。該当しない場合は undefined。 */
  function optionMember(decl, f) {
    const group = decl.parent?.parent;
    const kind =
      group && (ts.isPropertyAssignment(group) || ts.isMethodDeclaration(group)) ? group.name.getText() : null;
    if (kind === 'computed') {
      return ts.isMethodDeclaration(decl) ? call(new Fn(decl, owner(decl, f)), []) : call(ev(decl.initializer, f), []);
    }
    let p = decl.parent;
    while (p && !isFn(p) && !ts.isObjectLiteralExpression(p)) {
      p = p.parent;
    }
    const data = ts.isPropertyAssignment(decl) && isInData(decl);
    if (data) {
      const o = owner(decl, f);
      return memoized(o.memo, decl, () => {
        x.touched++;
        const v = ev(decl.initializer, f);
        const name = 'this.' + decl.name.text;
        if (v instanceof Obj) {
          v.rx ||= [];
          v.rx.push({ decl: name, f: o });
          return v;
        }
        return isEmpty(v) ? loaded(v, [{ decl: name, f: o }], []) : v;
      });
    }
    return undefined;
  }
  function isInData(decl) {
    for (let p = decl.parent, n = 0; p && n < 6; p = p.parent, n++) {
      if (ts.isMethodDeclaration(p) || ts.isPropertyAssignment(p)) {
        return p.name.getText() === 'data';
      }
    }
    return false;
  }

  function prop(v, k) {
    if (v instanceof Ref) {
      if (k === 'value') {
        return v.get();
      }
      return prop(v.get(), k);
    }
    if (v instanceof Obj) {
      if (v.rx || v.state) {
        x.touched++;
      }
      const r = v.get(k);
      if (v.rx && isEmpty(r)) {
        return loaded(r, v.rx, [k]);
      }
      return r === undefined && k === 'value' && !v.m.has('value') && v.rx ? v : r;
    }
    if (v instanceof Unk) {
      return unkProp(v, k);
    }
    if (v instanceof Mix || v instanceof Maybe) {
      return k === 'length' ? other('length') : v;
    }
    if (k === 'length' && (typeof v === 'string' || Array.isArray(v))) {
      return Array.isArray(v) && v.some(fromApi) ? new Unk(originsOf(v)) : v.length;
    }
    return undefined;
  }
  function unkProp(v, k) {
    const root = v.os[0]?.k === 'resp' && !v.os[0].p.length;
    if (k === 'value') {
      return v;
    }
    if (root && /^(error|problem|errors)$/.test(k)) {
      return null;
    }
    if (root && /^(pending|loading|isLoading|isFetching)$/.test(k)) {
      return false;
    }
    if (root && /^(ok|success)$/.test(k)) {
      return true;
    }
    return new Unk(v.os.map((o) => ({ ...o, p: [...o.p, k] })));
  }

  /** 関数を呼び出した結果。 */
  function call(fn, args) {
    if (fn instanceof Ref) {
      return call(fn.get(), args);
    }
    if (!(fn instanceof Fn)) {
      return fn instanceof Unk ? new Unk([...fn.os, ...args.flatMap((a) => originsOf(a))].slice(0, 4)) : undefined;
    }
    if (fn.call) {
      return fn.call(args);
    }
    let n = 0;
    for (let q = fn.frame; q; q = q.up) {
      n += q.node === fn.node ? 1 : 0;
    }
    if (n > 2 || x.depth > 60 || !fn.node.body) {
      return other(fn.node.name?.getText?.() || '');
    }
    const f = new Frame(fn.node, fn.frame);
    fn.node.parameters.forEach((p, i) => {
      const v = p.dotDotDotToken ? args.slice(i) : args[i];
      f.b.set(p, v === undefined && p.initializer ? ev(p.initializer, f) : v);
    });
    x.depth++;
    const r = ts.isBlock(fn.node.body) ? run(fn.node.body.statements, f)?.v : ev(fn.node.body, f);
    x.depth--;
    return r;
  }

  /** 関数の本体。return に到達した場合は { v } を返す。 */
  function run(list, f) {
    for (const s of list) {
      const r = statement(s, f);
      if (r) {
        return r;
      }
    }
    return null;
  }
  function statement(s, f) {
    if (ts.isReturnStatement(s)) {
      return { v: s.expression ? ev(s.expression, f) : undefined };
    }
    if (ts.isBlock(s)) {
      return run(s.statements, f);
    }
    if (ts.isIfStatement(s)) {
      const c = truth(ev(s.expression, f));
      const t = c.v ? s.thenStatement : s.elseStatement;
      return t ? statement(t, f) : null;
    }
    if (ts.isTryStatement(s)) {
      return run(s.tryBlock.statements, f) || (s.finallyBlock ? run(s.finallyBlock.statements, f) : null);
    }
    if (ts.isSwitchStatement(s)) {
      const v = ev(s.expression, f);
      let on = false;
      const hit = (c) => ts.isCaseClause(c) && truth(equals(v, ev(c.expression, f))).v;
      const start = s.caseBlock.clauses.find(hit) || s.caseBlock.clauses.find((c) => ts.isDefaultClause(c));
      for (const c of s.caseBlock.clauses) {
        on ||= c === start;
        const r = on ? run(c.statements, f) : null;
        if (r) {
          return r;
        }
        if (on && c.statements.some((z) => ts.isBreakStatement(z))) {
          return null;
        }
      }
      return null;
    }
    if (ts.isForOfStatement(s) && s.statement.getText().includes('return')) {
      const d = ts.isVariableDeclarationList(s.initializer) && s.initializer.declarations[0];
      const l = ev(s.expression, f);
      for (const v of (Array.isArray(l) ? l : [elemOf(l)]).slice(0, 40)) {
        const q = new Frame(null, f);
        if (d) {
          q.b.set(d, v);
        }
        const r = statement(s.statement, q);
        if (r) {
          return r;
        }
      }
    }
    return null;
  }

  function equals(a, b) {
    a = a instanceof Ref ? a.get() : a;
    b = b instanceof Ref ? b.get() : b;
    if ([a, b].some((v) => v instanceof Unk || v instanceof Mix || v instanceof Maybe)) {
      return new Maybe(false, [...originsOf(a), ...originsOf(b)]);
    }
    if ([a, b].some(isLate)) {
      return new Maybe((a ?? null) === (b ?? null), [...originsOf(a), ...originsOf(b)]);
    }
    return (a ?? null) === (b ?? null);
  }

  // ---------- 式 ----------
  function ev(n, f) {
    if (!n) {
      return undefined;
    }
    if (++x.steps > x.limit || x.depth > 80) {
      x.over = true;
      return other(n.getText());
    }
    x.depth++;
    try {
      return expression(n, f);
    } finally {
      x.depth--;
    }
  }

  function expression(n, f) {
    const api = x.apiAt.get(n);
    if (api) {
      return new Unk([{ k: 'resp', m: api.m, u: api.u, p: [] }]);
    }
    switch (n.kind) {
      case SK.ParenthesizedExpression:
      case SK.AsExpression:
      case SK.NonNullExpression:
      case SK.SatisfiesExpression:
      case SK.TypeAssertionExpression:
      case SK.AwaitExpression:
        return ev(n.expression, f);
      case SK.StringLiteral:
      case SK.NoSubstitutionTemplateLiteral:
        return n.text;
      case SK.NumericLiteral:
        return Number(n.text);
      case SK.TrueKeyword:
        return true;
      case SK.FalseKeyword:
        return false;
      case SK.NullKeyword:
        return null;
      case SK.Identifier:
        return identifier(n, f);
      case SK.ThisKeyword:
        return f?.inst?.self ?? other('this');
      case SK.TemplateExpression:
        return concat([n.head.text, ...n.templateSpans.flatMap((s) => [ev(s.expression, f), s.literal.text])]);
      case SK.ArrowFunction:
      case SK.FunctionExpression:
        return new Fn(n, f);
      case SK.ArrayLiteralExpression:
        return n.elements.flatMap((e) => {
          if (!ts.isSpreadElement(e)) {
            return [ev(e, f)];
          }
          const v = plainRef(ev(e.expression, f));
          return Array.isArray(v) ? v : v instanceof Unk ? [elemOf(v)] : [];
        });
      case SK.ObjectLiteralExpression:
        return object(n, f);
      case SK.PropertyAccessExpression:
        return access(n, f);
      case SK.ElementAccessExpression:
        return isGlobal(n.expression) ? undefined : element(ev(n.expression, f), plainRef(ev(n.argumentExpression, f)));
      case SK.ConditionalExpression: {
        const c = truth(ev(n.condition, f));
        return ev(c.v ? n.whenTrue : n.whenFalse, f);
      }
      case SK.BinaryExpression:
        return binary(n, f);
      case SK.PrefixUnaryExpression: {
        const v = ev(n.operand, f);
        if (n.operator === SK.ExclamationToken) {
          const c = truth(v);
          return c.sure ? !c.v : new Maybe(!c.v, originsOf(v));
        }
        const p = plainRef(v);
        return p instanceof Unk ? p : n.operator === SK.MinusToken ? -p : +p;
      }
      case SK.TypeOfExpression: {
        const v = plainRef(ev(n.expression, f));
        return v instanceof Unk ? new Unk(v.os) : v instanceof Mix ? 'string' : v instanceof Fn ? 'function' : typeof v;
      }
      case SK.CallExpression:
        return callExpression(n, f);
      case SK.NewExpression:
        return create(n, f);
      case SK.VoidExpression:
        return undefined;
      default:
        return other(n.getText());
    }
  }
  const plainRef = (v) => (v instanceof Ref ? v.get() : v);

  function identifier(n, f) {
    if (n.text in RESERVED) {
      return RESERVED[n.text];
    }
    const inst = f?.inst;
    const d = symAt(n)?.valueDeclaration;
    if (inst?.options && inst.props.m.has(n.text)) {
      return inst.props.get(n.text);
    }
    if (d && !d.getSourceFile().fileName.startsWith('__')) {
      return declValue(d, f);
    }
    if (inst) {
      if (inst.props.m.has(n.text)) {
        return inst.props.get(n.text);
      }
      if (n.text === '$slots') {
        return slotsOf(inst);
      }
      if (n.text === '$route') {
        return x.route;
      }
      if (n.text === '$vuetify') {
        return new Obj([['display', display()]]);
      }
      if (n.text === '$props') {
        return inst.props;
      }
    }
    return new Unk([{ k: 'other', t: n.text, p: [] }]);
  }
  function slotsOf(inst) {
    return new Obj(Object.keys(inst.slots).map((k) => [k, true]));
  }
  x.slotsOf = slotsOf;

  function object(n, f) {
    const o = new Obj();
    for (const p of n.properties) {
      if (ts.isSpreadAssignment(p)) {
        const v = plainRef(ev(p.expression, f));
        if (v instanceof Obj) {
          for (const k of v.m.keys()) {
            o.m.set(k, new Lazy(() => prop(v, k)));
          }
        } else if (v instanceof Unk) {
          o.rest = v;
        }
        continue;
      }
      const k =
        p.name && ts.isComputedPropertyName(p.name) ? plain(ev(p.name.expression, f)) : (p.name?.text ?? undefined);
      if (k === undefined) {
        continue;
      }
      if (ts.isPropertyAssignment(p)) {
        o.m.set(String(k), new Lazy(() => ev(p.initializer, f)));
      } else if (ts.isShorthandPropertyAssignment(p)) {
        const d = symAt(p.name)?.valueDeclaration;
        o.m.set(k, new Lazy(() => (d ? declValue(d, f) : identifier(p.name, f))));
      } else if (ts.isMethodDeclaration(p)) {
        o.m.set(k, new Fn(p, f));
      } else if (ts.isGetAccessor(p)) {
        o.m.set(k, new Lazy(() => call(new Fn(p, f), [])));
      }
    }
    return o;
  }

  function access(n, f) {
    if (n.expression.kind === SK.ThisKeyword && f?.inst) {
      const { inst } = f;
      if (inst.props.m.has(n.name.text)) {
        return inst.props.get(n.name.text);
      }
      const d = symAt(n.name)?.valueDeclaration;
      return d ? declValue(d, f) : other(n.getText());
    }
    if (isGlobal(n.expression) && !WINDOW.test(n.name.text)) {
      return undefined;
    }
    const v = ev(n.expression, f);
    const r = prop(v, n.name.text);
    if (r === undefined && v instanceof Obj && v.rest) {
      return prop(v.rest, n.name.text);
    }
    return r;
  }

  /** window・globalThis を表す式か。 */
  function isGlobal(n) {
    while (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) {
      n = n.expression;
    }
    return ts.isIdentifier(n) && /^(globalThis|window)$/.test(n.text);
  }

  function element(v, k) {
    v = plainRef(v);
    const key = k instanceof Unk || k instanceof Mix || k instanceof Maybe ? undefined : k;
    if (key !== undefined && key !== null) {
      return Array.isArray(v) && typeof key === 'number' ? v[key] : prop(v, String(key));
    }
    // 実行時に決まるキー。見た目には先頭の値を使用する
    if (v instanceof Obj && v.m.size) {
      return new Unk(originsOf(k), v.get(v.m.keys().next().value));
    }
    return v instanceof Unk ? v : new Unk(originsOf(k));
  }

  function binary(n, f) {
    const op = n.operatorToken.kind;
    if (op === SK.EqualsToken) {
      return ev(n.right, f);
    }
    const a = plainRef(ev(n.left, f));
    if (op === SK.AmpersandAmpersandToken || op === SK.BarBarToken) {
      const c = truth(a);
      const and = op === SK.AmpersandAmpersandToken;
      if (c.sure) {
        return c.v === and ? ev(n.right, f) : a;
      }
      if (c.v !== and) {
        return a;
      }
      const b = ev(n.right, f);
      const r = truth(b);
      return r.sure && typeof b === 'boolean' ? new Maybe(r.v, originsOf(a)) : b;
    }
    if (op === SK.QuestionQuestionToken || op === SK.QuestionQuestionEqualsToken) {
      return a === null || a === undefined ? ev(n.right, f) : a;
    }
    const b = plainRef(ev(n.right, f));
    const os = [...originsOf(a), ...originsOf(b)];
    const unsure = [a, b].some((v) => v instanceof Unk || v instanceof Mix || v instanceof Maybe);
    switch (op) {
      case SK.EqualsEqualsEqualsToken:
      case SK.EqualsEqualsToken:
        return equals(a, b);
      case SK.ExclamationEqualsEqualsToken:
      case SK.ExclamationEqualsToken: {
        const e = equals(a, b);
        return e instanceof Maybe ? new Maybe(!e.v, e.os) : !e;
      }
      case SK.GreaterThanToken:
      case SK.GreaterThanEqualsToken:
        return unsure ? new Maybe(typeof b === 'number', os) : op === SK.GreaterThanToken ? a > b : a >= b;
      case SK.LessThanToken:
      case SK.LessThanEqualsToken:
        return unsure ? new Maybe(false, os) : op === SK.LessThanToken ? a < b : a <= b;
      case SK.InKeyword:
        return b instanceof Obj && typeof a === 'string' ? b.m.has(a) : new Maybe(true, os);
      case SK.InstanceOfKeyword:
        return new Maybe(false, os);
      case SK.PlusToken:
        return typeof a === 'string' || typeof b === 'string' || a instanceof Mix || b instanceof Mix
          ? concat([a, b])
          : unsure
            ? new Unk(os)
            : a + b;
      case SK.CommaToken:
        return b;
      default: {
        if (unsure) {
          return new Unk(os);
        }
        const r = {
          [SK.MinusToken]: a - b,
          [SK.AsteriskToken]: a * b,
          [SK.SlashToken]: a / b,
          [SK.PercentToken]: a % b,
        };
        return op in r ? r[op] : other(n.getText());
      }
    }
  }

  function callExpression(n, f) {
    const special = vueCall(x, n, f);
    if (special) {
      return special.v;
    }
    const args = () =>
      n.arguments.flatMap((a) => {
        if (!ts.isSpreadElement(a)) {
          return [ev(a, f)];
        }
        const v = plainRef(ev(a.expression, f));
        return Array.isArray(v) ? v : [v];
      });
    if (ts.isPropertyAccessExpression(n.expression)) {
      const name = n.expression.name.text;
      const base = n.expression.expression;
      if (ts.isIdentifier(base) && /^(Object|Array|String|Number|Math|JSON|Date|Promise)$/.test(base.text)) {
        return objectCall(x, base.text, name, args());
      }
      const o = n.expression.expression.kind === SK.ThisKeyword ? null : plainRef(ev(base, f));
      const fn = o === null ? access(n.expression, f) : o instanceof Obj ? prop(o, name) : undefined;
      if (fn instanceof Fn) {
        return call(fn, args());
      }
      if (fn instanceof Ref && fn.get() instanceof Fn) {
        return call(fn.get(), args());
      }
      if (Array.isArray(o) || o instanceof Unk || (o instanceof Obj && o.kind)) {
        return arrayCall(x, o, name, args());
      }
      if (typeof o === 'string' || typeof o === 'number' || o instanceof Mix) {
        return stringCall(x, o, name, args());
      }
      return fn === undefined && o === undefined
        ? undefined
        : new Unk(
            args()
              .flatMap((a) => originsOf(a))
              .slice(0, 4),
          );
    }
    const fn = ev(n.expression, f);
    const a = args();
    if (fn instanceof Fn) {
      return call(fn, a);
    }
    if (ts.isIdentifier(n.expression) && /^is(NaN|Finite)$/.test(n.expression.text)) {
      return objectCall(x, 'Number', n.expression.text, a);
    }
    if (ts.isIdentifier(n.expression) && /^(String|Number|Boolean|parseInt|parseFloat)$/.test(n.expression.text)) {
      const v = plainRef(a[0]);
      if (v instanceof Unk || v instanceof Mix) {
        return v;
      }
      return n.expression.text === 'Boolean'
        ? truth(v).v
        : n.expression.text === 'String'
          ? concat([v])
          : typeof v === 'object'
            ? Number.NaN
            : Number(v);
    }
    const os = a.flatMap((v) => originsOf(v));
    return os.length ? new Unk(os.slice(0, 4)) : other(n.getText());
  }

  function create(n, f) {
    const name = n.expression.getText();
    const v = n.arguments?.[0] ? plainRef(ev(n.arguments[0], f)) : undefined;
    if (name === 'Set' || name === 'Map') {
      const o = new Obj();
      o.kind = name;
      o.list = Array.isArray(v) ? v : v instanceof Unk ? [elemOf(v)] : [];
      return o;
    }
    if (name === 'Date') {
      return v === undefined
        ? new Unk([{ k: 'now', t: '現在日時', p: [] }])
        : v instanceof Unk
          ? v
          : v instanceof Mix
            ? new Unk(originsOf(v))
            : new Unk([], v);
    }
    return v instanceof Unk ? v : other(n.getText());
  }

  Object.assign(x, { ck, truth, equals, plainRef, owner, optionMember, raised, slotOf });
  return x;
}
