// Vue のテンプレートの展開。部品・スロット・条件・繰り返しを評価し、画面に表示する要素の木を作る。
import ts from 'typescript';
import { elemOf } from './builtins.js';
import { Frame } from './evaluate.js';
import { MODEL, PANES, TABS, fixedSlot, join, putTabs, setterOf } from './tabs.js';
import { Fn, Maybe, Mix, Obj, Props, Ref, Unk, concat, originsOf, plain, truth } from './values.js';

const camel = (s) => s.replace(/-(\w)/g, (z, c) => c.toUpperCase());
/** 子要素だけを表示する部品。 */
const THROUGH =
  /^(template|transition|transition-group|keep-alive|teleport|suspense|client-only|clientonly|nuxt-loading-indicator|v-locale-provider|v-theme-provider|v-defaults-provider)$/i;
const HTML =
  /^(a|abbr|address|article|aside|audio|b|blockquote|br|button|canvas|caption|cite|code|col|colgroup|dd|del|details|dfn|div|dl|dt|em|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|i|iframe|img|input|ins|kbd|label|legend|li|main|mark|meter|nav|ol|optgroup|option|output|p|picture|pre|progress|q|s|samp|section|select|small|source|span|strong|sub|summary|sup|svg|table|tbody|td|textarea|tfoot|th|thead|time|tr|u|ul|var|video|wbr|path|rect|circle|line|polyline|polygon|ellipse|g|defs|text|tspan|marker|use|pattern|clippath)$/i;
/** v-model を持つが、値を入力する欄ではない部品。 */
const FRAME =
  /(dialog|modal|menu|tabs?|tab-?view|window|drawer|snackbar|toast|sheet|overlay|popover|popup|expansion-?panels?|accordion|collapse|pagination|paginator|stepper|carousel|data-?table|tooltip|bottom-?navigation)$/i;
/** 普段は閉じている、ライブラリーの部品。 */
const OVERLAY =
  /(^|-)(dialog|modal|menu|snackbar|toast|bottom-sheet|popover|popconfirm|overlay|popup)$|^(el|a|n|p)-drawer$/;
/** ライブラリーを使用しないダイアログの、クラス名。 */
const MODAL = /(^|[\s_-])(modal|dialog|overlay|backdrop|popup)(?![a-z])/i;
const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
const DEPTH = 40;

/** 入力欄の数。 */
const inputsIn = (l) =>
  (l || []).reduce(
    (c, n) =>
      typeof n === 'object'
        ? c + (n.i ? 1 : 0) + inputsIn(n.k) + Object.values(n.sl || {}).reduce((q, s) => q + inputsIn(s), 0)
        : c,
    0,
  );

/** ダイアログだけを表示する内容か。 */
const isModal = (l) => {
  const o = l.filter((n) => typeof n !== 'string' || n.trim());
  return (
    o.length > 0 &&
    o.every(
      (n) =>
        n.n &&
        !n.lib &&
        (/dialog$/.test(n.a?.role) || n.n === 'dialog' || MODAL.test(typeof n.c === 'string' ? n.c : '')),
    )
  );
};

/** 実行時に決まる値（API の応答の項目など）を含むか。 */
const hasValue = (l) => JSON.stringify(l).includes('"o":[');

export function expander(cx, x) {
  const { sfc, prog, vpath, compOf, models } = cx;
  const infos = new Map();
  const spots = new Map();

  /** 生成したコードの位置に対応する、式と変数の宣言。 */
  function at(vf) {
    let m = spots.get(vf);
    if (m) {
      return m;
    }
    spots.set(vf, (m = { e: new Map(), d: new Map(), ev: new Map() }));
    const sf = prog.getSourceFile(vf);
    const from = sfc.get(vf).segs.tplStart;
    const w = (n) => {
      if (ts.isParenthesizedExpression(n)) {
        m.e.set(n.getStart(sf) + 1, n.expression);
      } else if (ts.isCallExpression(n) && n.expression.getText(sf) === '__iter') {
        m.e.set(n.expression.end + 1, n.arguments[0]);
      } else if (ts.isCallExpression(n) && n.expression.getText(sf) === '__ev') {
        m.ev.set(+n.arguments[0].text, n.arguments[1]);
      } else if (ts.isVariableDeclaration(n)) {
        m.d.set(n.name.getStart(sf), n);
      }
      if (n.end >= from) {
        ts.forEachChild(n, w);
      }
    };
    w(sf);
    return m;
  }

  /** 部品の props と v-model の名前。 */
  function infoOf(vf) {
    let o = infos.get(vf);
    if (o) {
      return o;
    }
    const sf = prog.getSourceFile(vf);
    const g = sfc.get(vf);
    o = { props: new Map(), defaults: null, models: new Set(), options: !!g.opt, inherit: true };
    infos.set(vf, o);
    const types = (call) => {
      try {
        for (const p of x.ck.getTypeAtLocation(call).getProperties()) {
          const d = p.valueDeclaration;
          const t = d && ts.isPropertySignature(d) && d.type ? d.type.getText() : '';
          o.props.set(p.name, { bool: /^(boolean)\b/.test(t) });
        }
      } catch {
        /* 型を特定できない props は、属性として扱う */
      }
    };
    const literal = (n) => {
      for (const p of n.properties || []) {
        const k = p.name?.text;
        if (k) {
          o.props.set(k, { bool: /^(\{[^]*type:\s*)?\[?Boolean/.test(p.initializer?.getText() || ''), def: defOf(p) });
        }
      }
      for (const e of n.elements || []) {
        if (ts.isStringLiteralLike(e)) {
          o.props.set(e.text, {});
        }
      }
    };
    const defOf = (p) =>
      p.initializer && ts.isObjectLiteralExpression(p.initializer)
        ? p.initializer.properties.find((q) => q.name?.text === 'default')
        : null;
    const w = (n) => {
      if (n.pos >= g.segs.tplStart) {
        return;
      }
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const name = n.expression.text;
        const a = n.arguments[0];
        if (name === 'defineProps') {
          if (a && (ts.isObjectLiteralExpression(a) || ts.isArrayLiteralExpression(a))) {
            literal(a);
          } else {
            types(n);
          }
        } else if (name === 'withDefaults') {
          o.defaults = n.arguments[1];
        } else if (name === 'defineModel') {
          const k = a && ts.isStringLiteralLike(a) ? a.text : 'modelValue';
          o.models.add(k);
          o.props.set(k, {});
        } else if (name === 'defineOptions') {
          o.inherit = !/inheritAttrs:\s*false/.test(n.getText());
        }
      }
      if (
        ts.isVariableDeclaration(n) &&
        ts.isObjectBindingPattern(n.name) &&
        /^defineProps\b/.test(n.initializer?.getText() || '')
      ) {
        o.pattern = n.name;
      }
      if (o.options && ts.isPropertyAssignment(n) && n.name.getText() === 'props' && !o.props.size) {
        literal(n.initializer);
      }
      ts.forEachChild(n, w);
    };
    w(sf);
    return o;
  }

  /**
   * 部品の1回の使用を表す情報。slots は渡されたスロット、chain は v-model の指定箇所、
   * re は状態によって変わる値を求め直す方法。
   */
  function instance(vf, attrs, slots, chain, re) {
    const info = infoOf(vf);
    const inst = { vf, slots, props: new Props(x, re), options: info.options, chain, frame: null };
    inst.frame = new Frame(prog.getSourceFile(vf), null, inst);
    const rest = new Map();
    for (const [k, v] of attrs) {
      const c = camel(k);
      if (info.props.has(c)) {
        inst.props.m.set(c, v === '' && info.props.get(c).bool ? true : v);
      } else {
        rest.set(k, v);
      }
    }
    const defaults = info.defaults ? x.plainRef(x.ev(info.defaults, inst.frame)) : null;
    for (const [k, p] of info.props) {
      if (inst.props.m.get(k) !== undefined) {
        continue;
      }
      let v = defaults instanceof Obj ? defaults.get(k) : undefined;
      if (p.def) {
        v = x.ev(p.def.initializer, inst.frame);
      }
      if (v instanceof Fn && (defaults || p.def)) {
        v = x.call(v, []);
      }
      inst.props.m.set(k, v === undefined && p.bool ? false : v);
    }
    return { inst, rest };
  }

  // ---------- 展開 ----------
  /** env：vf ファイル、f 変数の値、inst 部品、lab 祖先の項目名、row 表の1行、d 深さ */
  function component(vf, attrs, slots, env, chain = {}, re = null) {
    const g = sfc.get(vf);
    if (!g?.root || env.d > DEPTH) {
      return [];
    }
    const { inst, rest } = instance(vf, attrs, slots, chain, re);
    x.used.add(vf);
    const roots = g.root.children.filter((c) => c.type === 1);
    const single =
      infoOf(vf).inherit && roots.filter((c) => !c.props.some((p) => /^else/.test(p.name))).length === 1 ? rest : null;
    return children(g.root.children, {
      vf,
      f: inst.frame,
      inst,
      lab: env.lab,
      row: env.row,
      d: env.d + 1,
      page: env.page,
      extra: single,
      outer: env.vf,
    });
  }

  function children(list, env) {
    const out = [];
    let done = null;
    for (const c of list) {
      if (c.type === 2) {
        const t = c.content.replace(/\s+/g, ' ');
        if (t.trim() || (out.length && t)) {
          out.push(t);
        }
      } else if (c.type === 5) {
        out.push(...text(evalAt(c.content, env)));
      } else if (c.type === 1) {
        const cond = c.props.find((p) => p.type === 7 && /^(if|else-if|else)$/.test(p.name));
        if (!cond || cond.name === 'if') {
          done = cond ? { v: false } : null;
        }
        out.push(...conditional(c, cond, done, env));
      }
    }
    return out;
  }

  /**
   * v-if・v-else。状態によって表示が変わる場合は、すべての分岐を残し、分岐の番号を w に記録する。
   * x.chains の要素は、条件の一覧 c、最初に表示する分岐 d（表示しない場合は -1）、位置 f・l。
   */
  function conditional(c, cond, chain, env) {
    if (!cond) {
      return element(c, env);
    }
    if (chain.only) {
      return [];
    }
    const t0 = x.touched;
    const r = cond.name === 'else' ? { v: true, sure: true } : truth(evalAt(cond.exp, env));
    const fixed = r.sure && x.touched === t0;
    if (fixed && !r.v) {
      return [];
    }
    if (fixed && cond.name !== 'else') {
      chain.only = true;
      if (chain.id === undefined) {
        return element(c, env);
      }
    } else if (cond.name === 'else' && chain.id === undefined) {
      return element(c, env);
    }
    const test = cond.name === 'else' ? () => true : () => truth(evalAt(cond.exp, env)).v;
    const w = branch(chain, cond.exp?.content || 'それ以外', r.v && !chain.v, c.loc.start.line, env, test);
    const l = element(c, env);
    // 開閉の状態が実行時に決まるダイアログは、最初は閉じて表示する
    if (r.v && !r.sure && isModal(l)) {
      const g = x.chains[w[0]];
      g.d = g.d === w[1] ? -1 : g.d;
      return mark(l, w);
    }
    chain.v ||= r.v;
    prefer(chain, w[1], r, l);
    return mark(l, w);
  }
  /**
   * 実行時に決まる条件では、入力欄のある分岐を優先して表示する。
   * 「編集できません。」などのお知らせだけの分岐が、最初に表示されることを避ける。
   * 項目の値を表示する分岐（編集できない項目の表示など）は、そのまま表示する。
   */
  function prefer(chain, no, r, l) {
    const g = x.chains[chain.id];
    const inputs = inputsIn(l);
    if (g.d === no) {
      chain.weak = !r.sure && !inputs && !hasValue(l);
    } else if (chain.weak && inputs && r.v) {
      g.d = no;
      chain.weak = false;
    } else if (!r.sure && inputs > 1) {
      // どの分岐も表示しない場合に使用する候補
      g.or ??= no;
    }
  }
  /** 条件の分岐を1つ加える。test は、条件を求め直す方法。 */
  function branch(chain, text, on, line, env, test) {
    if (chain.id === undefined) {
      chain.id = x.chains.length;
      x.chains.push({ c: [], d: -1, f: x.fileNo(env.vf), l: line, t: [] });
    }
    const g = x.chains[chain.id];
    g.c.push(text.replace(/\s+/g, ' ').slice(0, 200));
    g.t.push(test);
    if (on) {
      g.d = g.c.length - 1;
    }
    return [chain.id, g.c.length - 1];
  }
  const mark = (l, w) =>
    l.map((n) => {
      const e = typeof n === 'string' || !n.n ? { n: 'template', k: [n] } : n;
      return { ...e, w: [...(e.w || []), w] };
    });

  function evalAt(exp, env) {
    const e = exp && at(env.vf).e.get(exp.gs);
    if (!e) {
      return undefined;
    }
    const v = x.ev(e, env.f);
    return v instanceof Ref ? v.get() : v;
  }

  /** 表示する文字列を、固定の文字列と、実行時に決まる値に分ける。 */
  function text(v) {
    if (v === undefined || v === null || v === '') {
      return [];
    }
    if (v instanceof Mix) {
      return v.a.flatMap((p) => text(p));
    }
    if (v instanceof Unk || v instanceof Maybe) {
      const o = x.origins(v.os);
      const eg = v instanceof Unk ? plain(v) : undefined;
      return [{ o, ...(typeof eg === 'string' && eg ? { t: eg } : {}) }];
    }
    if (Array.isArray(v) || v instanceof Obj || v instanceof Fn) {
      const os = originsOf(v);
      return os.length ? [{ o: x.origins(os.slice(0, 1)) }] : [];
    }
    return [String(v)];
  }

  function element(n, env) {
    if (x.count++ > x.max) {
      x.over = true;
      return [];
    }
    const loop = n.props.find((p) => p.type === 7 && p.name === 'for');
    if (!loop?.forParseResult?.source) {
      return single(n, env);
    }
    const r = loop.forParseResult;
    const src = evalAt(r.source, env);
    const list =
      src instanceof Obj
        ? (src.list ?? [...src.m.keys()].map((k) => [x.prop(src, k), k]))
        : Array.isArray(src)
          ? src
          : typeof src === 'number'
            ? Array.from({ length: src }, (z, i) => i + 1)
            : src instanceof Unk
              ? [elemOf(src)]
              : [];
    const pairs = src instanceof Obj && !src.list;
    const sample = src instanceof Unk || originsOf(src).some((o) => o.k === 'resp');
    const d = at(env.vf).d;
    return list.slice(0, 40).flatMap((v, i) => {
      const f = new Frame(null, env.f);
      const bind = (e, w) => e && d.get(e.gs) && f.b.set(d.get(e.gs), w);
      bind(r.value, pairs ? v[0] : v);
      bind(r.key, pairs ? v[1] : i);
      bind(r.index, i);
      const l = single(n, { ...env, f, extra: null });
      return sample && !i ? l.map((e) => (typeof e === 'object' && e.n ? { ...e, r: 1 } : e)) : l;
    });
  }

  /** 属性の値を評価する。 */
  function attributes(n, env) {
    const a = new Map();
    const cls = [];
    const css = [];
    const bind = [];
    const re = new Map();
    /** 値を評価する。状態によって変わる場合は、求め直す方法も登録する。 */
    const live = (k, exp) => {
      const t0 = x.touched;
      const v = evalAt(exp, env);
      if (x.touched > t0) {
        re.set(camel(k), { get: () => evalAt(exp, env), exp, env });
      }
      return v;
    };
    for (const p of n.props) {
      if (p.type === 6) {
        const v = p.value?.content ?? '';
        if (p.name === 'class') {
          cls.push(v);
        } else if (p.name === 'style') {
          css.push(v);
        } else {
          a.set(p.name, v);
        }
        continue;
      }
      if (p.name === 'model') {
        bind.push({ k: p.arg?.content || 'modelValue', exp: p.exp, line: p.loc.start.line });
        a.set(p.arg?.content || 'modelValue', live(p.arg?.content || 'modelValue', p.exp));
      } else if (p.name === 'bind') {
        const k = p.arg?.content;
        const v = k ? live(k, p.exp) : evalAt(p.exp, env);
        if (!k) {
          for (const [q, w] of v instanceof Obj ? [...v.m.keys()].map((z) => [z, x.prop(v, z)]) : []) {
            a.set(q, w);
          }
        } else if (k === 'class') {
          cls.push(classes(v));
        } else if (k === 'style') {
          css.push(styles(v));
        } else {
          if (/^(model-value|modelValue)$/.test(k)) {
            bind.push({ k: 'modelValue', exp: p.exp, line: p.loc.start.line });
          }
          a.set(k === 'model-value' ? 'modelValue' : k, v);
        }
      } else if (p.name === 'show') {
        const t0 = x.touched;
        const c = truth(evalAt(p.exp, env));
        if (!c.v || !c.sure || x.touched > t0) {
          a.set('$show', { t: p.exp.content, on: c.v, test: () => truth(evalAt(p.exp, env)).v });
        }
      } else if (p.name === 'text' || p.name === 'html') {
        a.set('$text', evalAt(p.exp, env));
      }
    }
    for (const [k, v] of env.extra || []) {
      if (k === '$class') {
        cls.push(v);
      } else if (k === '$style') {
        css.push(v);
      } else if (!a.has(k)) {
        a.set(k, v);
      }
    }
    return { a, cls: cls.join(' ').trim(), css: css.filter(Boolean).join(';'), bind, re };
  }
  function classes(v) {
    v = v instanceof Ref ? v.get() : v;
    if (v instanceof Mix || v instanceof Unk) {
      return String(plain(v) ?? '');
    }
    if (Array.isArray(v)) {
      return v.map(classes).join(' ');
    }
    if (v instanceof Obj) {
      return [...v.m.keys()].filter((k) => truth(x.prop(v, k)).v).join(' ');
    }
    return typeof v === 'string' ? v : '';
  }
  function styles(v) {
    v = v instanceof Ref ? v.get() : v;
    if (Array.isArray(v)) {
      return v.map(styles).filter(Boolean).join(';');
    }
    if (v instanceof Obj) {
      return [...v.m.keys()]
        .map((k) => [k, plain(x.prop(v, k))])
        .filter(([, w]) => typeof w === 'string' || typeof w === 'number')
        .map(([k, w]) => `${k.startsWith('--') ? k : k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}:${w}`)
        .join(';');
    }
    return typeof v === 'string' ? v : '';
  }

  /** v-model の指定箇所。部品を経由する場合は、外側の画面の箇所を先頭にする。 */
  function places(b, env) {
    const e = at(env.vf).e.get(b.exp?.gs);
    const here = `${vpath(env.vf)}:${b.line}`;
    const up = env.inst?.chain?.[rootModel(e, env)];
    return up ? [...up, here] : [here];
  }
  /** v-model の対象が、部品の v-model・props をそのまま渡したものであれば、その名前。 */
  function rootModel(e, env) {
    while (e && (ts.isPropertyAccessExpression(e) || ts.isNonNullExpression(e))) {
      if (ts.isPropertyAccessExpression(e) && /^(\$?props)$/.test(e.expression.getText())) {
        return e.name.text;
      }
      e = e.expression;
    }
    if (!e || !ts.isIdentifier(e)) {
      return null;
    }
    const d = cx.symAt(e)?.valueDeclaration;
    const i = d && ts.isVariableDeclaration(d) ? d.initializer : null;
    if (i && ts.isCallExpression(i) && i.expression.getText() === 'defineModel') {
      return i.arguments[0] && ts.isStringLiteralLike(i.arguments[0]) ? i.arguments[0].text : 'modelValue';
    }
    if (i && ts.isCallExpression(i) && i.expression.getText() === 'computed' && /\bset\b/.test(i.getText())) {
      return /props\.(\w+)/.exec(i.getText())?.[1] || null;
    }
    return env.inst?.props.m.has(e.text) && !d ? e.text : null;
  }

  function slotsOf(n, env) {
    const o = {};
    const put = (name, kids, dir) => {
      o[name] = { kids, env: { ...env, extra: null }, gs: dir?.exp?.gs };
    };
    const own = n.props.find((p) => p.type === 7 && p.name === 'slot');
    const rest = [];
    for (const c of n.children) {
      const s = c.type === 1 && c.tag === 'template' && c.props.find((p) => p.type === 7 && p.name === 'slot');
      if (!s) {
        rest.push(c);
        continue;
      }
      const cond = c.props.find((p) => p.type === 7 && p.name === 'if');
      if (cond && truth(evalAt(cond.exp, env)).sure && !truth(evalAt(cond.exp, env)).v) {
        continue;
      }
      put(slotName(s), c.children, s);
    }
    if (own) {
      put(slotName(own), n.children, own);
    } else if (rest.some((c) => c.type !== 2 || c.content.trim())) {
      put('default', rest, null);
    }
    return o;
  }
  const slotName = (s) => (s.arg?.content || 'default').replace(/^[`'"]|[`'"]$/g, '');

  /** スロットの内容を、渡す値を設定して展開する。 */
  function fill(s, value, env) {
    if (s.lib) {
      return s.lib(value);
    }
    const f = new Frame(null, s.env.f);
    const d = s.gs === undefined ? null : at(s.env.vf).d.get(s.gs);
    if (d) {
      f.b.set(d, value);
    }
    return children(s.kids, { ...s.env, f, d: env.d + 1, lab: env.lab.length ? env.lab : s.env.lab, row: value });
  }

  function single(n, env) {
    const tag = n.tag;
    if (THROUGH.test(tag)) {
      return children(n.children, { ...env, extra: null, d: env.d + 1 });
    }
    if (tag === 'slot') {
      return slot(n, env);
    }
    if (/^(nuxt-page|NuxtPage|router-view|RouterView)$/.test(tag)) {
      return env.page ? env.page({ ...env, page: null }) : [];
    }
    const { a, cls, css, bind, re } = attributes(n, env);
    if (/^(nuxt-layout|NuxtLayout)$/.test(tag)) {
      const l = x.layoutOf(a.get('name'));
      return l ? component(l, new Map(), slotsOf(n, env), env) : children(n.children, { ...env, extra: null });
    }
    const show = a.get('$show');
    a.delete('$show');
    const chain = Object.fromEntries(bind.map((b) => [camel(b.k), places(b, env)]));
    const vf = HTML.test(tag) ? null : compOf(env.vf, tag);
    const own = labelsOf(n, a, env);
    const inner = { ...env, extra: null, d: env.d + 1, lab: own ? [...env.lab, own] : env.lab };
    let out;
    if (vf && sfc.has(vf)) {
      const attrs = new Map(a);
      if (cls) {
        attrs.set('$class', cls);
      }
      if (css) {
        attrs.set('$style', css);
      }
      out = component(vf, attrs, slotsOf(n, inner), inner, chain, re).map((e) =>
        typeof e === 'object' && e.n ? { ...e, z: [...new Set([...(e.z || []), x.scope(env.vf)])] } : e,
      );
      if (n.events) {
        out = events(out, n, env);
      }
    } else {
      out = [leaf(n, tag, a, cls, css, bind, chain, own, inner, env, re)];
    }
    return show ? mark(out, branch({}, show.t, show.on, n.loc.start.line, env, show.test)) : out;
  }

  function events(l, n, env) {
    const ids = n.events.map((i) => sfc.get(env.vf).events[i].id).filter(Boolean);
    const i = l.findIndex((e) => typeof e === 'object' && e.n);
    return l.map((e, j) => (j === i && ids.length ? { ...e, v: [...(e.v || []), ...ids] } : e));
  }

  /** 項目名。label 属性、囲んでいる <label>、既存の解析で求めた項目名の順に使用する。 */
  function labelsOf(n, a, env) {
    const v = plain(concat([a.get('label') ?? a.get('aria-label') ?? (n.tag === 'label' ? '' : a.get('title')) ?? '']));
    if (v) {
      return String(v).trim();
    }
    if (n.tag === 'label') {
      const t = children(
        n.children.filter((c) => c.type === 2 || c.type === 5),
        { ...env, extra: null },
      );
      return t
        .map((p) => (typeof p === 'string' ? p : p.t || ''))
        .join('')
        .trim();
    }
    return '';
  }

  /** 部品のテンプレートの <slot>。 */
  function slot(n, env) {
    const { a } = attributes(n, { ...env, extra: null });
    const name = String(plain(a.get('name')) ?? 'default');
    const s = env.inst?.slots[name];
    if (!s) {
      return children(n.children, { ...env, extra: null, d: env.d + 1 });
    }
    a.delete('name');
    return fill(s, new Obj([...a].map(([k, v]) => [camel(k), v])), env);
  }

  /** HTML の要素と、ライブラリーの部品。 */
  function leaf(n, tag, a, cls, css, bind, chain, own, inner, env, re) {
    const lib = !HTML.test(tag);
    const o = { n: tag, l: n.loc.start.line, f: x.fileNo(env.vf), z: [x.scope(env.vf)] };
    if (env.outer && env.extra) {
      o.z.push(x.scope(env.outer));
    }
    if (lib) {
      o.lib = 1;
    }
    if (cls) {
      o.c = cls;
    }
    if (css) {
      o.s = css;
    }
    const kind = lib ? kebab(tag) : '';
    const tabs = TABS.test(kind) || PANES.test(kind);
    if (tabs) {
      inner.tabs = tabSlot(a, re, env);
    }
    const txt = a.get('$text');
    a.delete('$text');
    const at0 = {};
    const closed = OVERLAY.test(kind);
    for (const [k, v] of a) {
      // 開閉の状態が実行時に決まる場合は、最初は閉じて表示する
      const p = closed && /^(model-?value|visible)$/i.test(k) && !truth(v).sure ? false : pack(v);
      if (p !== undefined && (lib || !/^(key|ref|slot|to)$/.test(k) || (k === 'to' && lib))) {
        at0[camel(k)] = p;
      }
    }
    if (Object.keys(at0).length) {
      o.a = at0;
    }
    const model = FRAME.test(tag) ? null : bind.find((b) => camel(b.k) === 'modelValue') || bind[0];
    const native =
      /^(input|select|textarea)$/i.test(tag) && !/^(submit|button|reset|image)$/.test(plain(a.get('type')));
    if (model || native) {
      const b = model && chain[camel(model.k)];
      const known = b ? [...(models?.values() || [])].flat().find((z) => b.includes(`${z.f}:${z.l}`) && z.t)?.t : '';
      const up = [own, ...inner.lab.slice().reverse()].find(Boolean);
      o.i = { t: up || known || String(plain(a.get('placeholder')) ?? '') || '', ...(b ? { m: b } : {}) };
      if (!o.i.t && at0.id) {
        o.i.id = at0.id;
      }
      for (const k of Object.keys(at0)) {
        if (!lib && k === 'modelValue') {
          at0.value = at0.modelValue;
          delete at0.modelValue;
        }
      }
    }
    if (n.events) {
      Object.assign(o, events([o], n, env)[0]);
    }
    if (txt !== undefined) {
      o.k = text(txt);
    } else if (lib) {
      libSlots(o, n, tag, a, inner);
    } else {
      const k = children(n.children, inner);
      if (k.length) {
        o.k = k;
      }
    }
    if (tabs) {
      putTabs(x, o, kind, inner.tabs, kebab);
    } else {
      setter(o, n, env);
    }
    return o;
  }

  /** タブの部品で選択した値を保持する変数。指定がない部品（中身の一覧など）では、囲んでいる部品の変数を使用する。 */
  function tabSlot(a, re, env) {
    const k = [...re.keys()].find((q) => MODEL.test(q));
    const s = k && slotAt(re.get(k));
    return s || (k ? null : env.tabs) || fixedSlot(x, plain([...a].find(([q]) => MODEL.test(camel(q)))?.[1]));
  }
  /** 式が表す変数。部品の v-model・props の場合は、外側の部品で指定した変数をたどる。 */
  function slotAt({ exp, env, e: e0 }) {
    const e = e0 || at(env.vf).e.get(exp?.gs);
    if (!e) {
      return null;
    }
    const up =
      ts.isIdentifier(e) || /^(\$?props)\.\w+$/.test(e.getText()) ? env.inst?.props.re?.get(rootModel(e, env)) : null;
    return (up && slotAt(up)) || x.slotOf(e, env.f);
  }
  /** クリックで固定の値を設定する要素（@click="tab = 'list'" など）を、タブと同じように扱う。 */
  function setter(o, n, env) {
    for (const i of n.events || []) {
      if (!/^click/.test(sfc.get(env.vf).events[i].name)) {
        continue;
      }
      const r = setterOf(at(env.vf).ev.get(i), (e) => x.ev(e, env.f));
      const s = r && slotAt({ exp: null, env, e: r.to });
      if (s && !o.tg) {
        o.tg = [];
        join(x, s, o, r.v, 0);
      }
    }
  }

  /** ライブラリーの部品に渡したスロット。表の部品は、見出しと見本の1行に展開する。 */
  function libSlots(o, n, tag, a, env) {
    const slots = slotsOf(n, env);
    const cols = x.plainRef(a.get('headers') ?? a.get('columns'));
    const items = x.plainRef(a.get('items') ?? a.get('rows') ?? a.get('data') ?? a.get('dataSource') ?? a.get('value'));
    const item = Array.isArray(items) || items instanceof Unk ? elemOf(items) : new Unk([]);
    const table = /table|grid/i.test(tag);
    if (table && Array.isArray(cols)) {
      o.tb = tableOf(cols, item, slots, env);
      delete o.a?.headers;
      delete o.a?.columns;
      delete o.a?.items;
      delete o.a?.rows;
      for (const k of Object.keys(slots)) {
        if (/^(item|header|column|cell|body-cell|header-cell)[.-]/.test(k) || k === 'bodyCell') {
          delete slots[k];
        }
      }
    }
    // 列を子の部品で指定する表（Element Plus など）
    if (/column$/i.test(tag)) {
      const row = env.data ?? new Unk([]);
      const key = plain(a.get('prop') ?? a.get('field') ?? a.get('dataKey') ?? a.get('dataIndex'));
      const s = slots.default || slots.body;
      o.cell = s
        ? fill(
            s,
            new Obj([
              ['row', row],
              ['data', row],
              ['record', row],
              ['item', row],
              ['$index', 0],
              ['index', 0],
            ]),
            env,
          )
        : key
          ? text(x.prop(row, String(key)))
          : [];
      return;
    }
    const value = (name) => {
      const v = x.plainRef(a.get('modelValue'));
      const it = /^(item|option|selection|chip|no-data)/.test(name) ? item : undefined;
      return new Obj([
        ['item', it instanceof Unk || it instanceof Obj ? wrapItem(it) : new Unk([])],
        ['props', new Obj()],
        ['internalItem', new Unk([])],
        ['index', 0],
        ['isActive', new Obj([['value', false]])],
        ['isSelected', () => false],
        ['value', v],
        ['items', items],
        ['columns', cols],
      ]);
    };
    for (const [k, s] of Object.entries(slots)) {
      const l = fill(s, value(k), table && Array.isArray(items) ? { ...env, data: item } : { ...env, data: item });
      if (!l.length) {
        continue;
      }
      if (k === 'default') {
        o.k = l;
      } else {
        (o.sl ||= {})[k] = l;
      }
    }
  }
  const wrapItem = (v) => {
    if (v instanceof Unk) {
      return v;
    }
    const o = new Obj(v.m);
    if (!o.m.has('raw')) {
      o.m.set('raw', v);
    }
    return o;
  };

  function tableOf(cols, item, slots, env) {
    const h = [];
    const r = [];
    const add = (c) => {
      c = x.plainRef(c);
      if (!(c instanceof Obj)) {
        return;
      }
      const g = (...ks) => ks.map((k) => x.plainRef(x.prop(c, k))).find((v) => v !== undefined && v !== null);
      const sub = g('children');
      if (Array.isArray(sub)) {
        sub.forEach(add);
        return;
      }
      const key = String(plain(g('key', 'name', 'field', 'dataIndex', 'prop', 'value', 'id')) ?? '');
      const head = slots['header.' + key] || slots['header-cell-' + key];
      const col = {
        t: head ? fill(head, new Obj([['column', c]]), env) : text(g('title', 'label', 'header', 'text') ?? ''),
      };
      const al = plain(g('align'));
      const w = plain(g('width', 'minWidth'));
      if (al && al !== 'start') {
        col.al = String(al);
      }
      if (w !== undefined) {
        col.w = w;
      }
      h.push(col);
      const named = ['value', 'field', 'dataIndex', 'prop'].map((k) => plain(x.prop(c, k)));
      const field = named.find((v) => typeof v === 'string') ?? key;
      const value = field
        ? String(field)
            .split('.')
            .reduce((v, k) => x.prop(v, k), item)
        : undefined;
      const s = slots['item.' + key] || slots['body-cell-' + key] || slots['cell.' + key] || slots[key + '-data'];
      r.push(
        s
          ? fill(
              s,
              new Obj([
                ['item', item],
                ['row', item],
                ['record', item],
                ['value', value],
                ['index', 0],
                ['column', c],
              ]),
              { ...env, lab: [...env.lab, plainText(col.t)].filter(Boolean) },
            )
          : text(value),
      );
    };
    cols.slice(0, 80).forEach(add);
    return { h, r };
  }
  const plainText = (l) => l.map((p) => (typeof p === 'string' ? p : p.t || '')).join('');

  /** 部品に渡す値を、保存用の形式に変換する。 */
  function pack(v, d = 0) {
    if (v instanceof Ref) {
      return pack(v.get(), d);
    }
    if (v === undefined || v === null || v instanceof Fn) {
      return undefined;
    }
    if (v instanceof Maybe) {
      return v.v;
    }
    if (v instanceof Mix || v instanceof Unk) {
      const l = text(v);
      return l.length ? { x: l } : undefined;
    }
    if (Array.isArray(v)) {
      return d > 2 ? undefined : v.slice(0, 60).map((e) => pack(e, d + 1) ?? null);
    }
    if (v instanceof Obj) {
      if (d > 2) {
        return undefined;
      }
      const o = {};
      for (const k of [...v.m.keys()].slice(0, 12)) {
        const w = pack(x.prop(v, k), d + 1);
        if (w !== undefined) {
          o[k] = w;
        }
      }
      return o;
    }
    return typeof v === 'number' && Number.isNaN(v) ? undefined : v;
  }

  return { component, children, at, infoOf, instance };
}
