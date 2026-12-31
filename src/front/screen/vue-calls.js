// Vue・Nuxt・vue-i18n の関数の評価。
import ts from 'typescript';
import { Fn, Lazy, Maybe, Mix, Obj, Ref, Unk, concat, isEmpty, originsOf, other, plain } from './values.js';

const NONE = { v: undefined };
const noop = () => new Fn(null, null, () => undefined);

/** Vue などの関数の場合は { v } を返す。該当しない場合は null。 */
export function vueCall(x, n, f) {
  if (!ts.isIdentifier(n.expression)) {
    return null;
  }
  const { ev, call, cx } = x;
  const name = n.expression.text;
  const [a0, a1] = n.arguments;
  const inst = f?.inst;
  const d = cx.symAt(n.expression)?.valueDeclaration;
  if (d && !d.getSourceFile().fileName.startsWith('__') && !/^(t|\$t)$/.test(name)) {
    return null;
  }
  switch (name) {
    case 'ref':
    case 'shallowRef':
    case 'customRef':
      return { v: state(x, () => (a0 ? ev(a0, f) : undefined)) };
    case 'useState': {
      const init = a1 || (a0 && cx.isFn(a0) ? a0 : null);
      return { v: state(x, () => (init ? call(ev(init, f), []) : undefined)) };
    }
    case 'useCookie':
    case 'useLocalStorage':
    case 'useSessionStorage':
      return { v: state(x, () => (a1 ? ev(a1, f) : undefined)) };
    case 'computed': {
      let v = ev(a0, f);
      if (v instanceof Obj) {
        v = x.prop(v, 'get');
      }
      let memo;
      return {
        v: new Ref(() => {
          if (!memo) {
            memo = { v: undefined, t: 0 };
            const t0 = x.touched;
            memo.v = x.plainRef(call(v, []));
            memo.t = x.touched > t0 ? 1 : 0;
          }
          x.touched += memo.t;
          return memo.v;
        }),
      };
    }
    case 'reactive':
    case 'shallowReactive': {
      const v = ev(a0, f);
      if (v instanceof Obj) {
        v.rx ||= [];
      }
      return { v };
    }
    case 'readonly':
    case 'shallowReadonly':
    case 'toRaw':
    case 'markRaw':
    case 'toRefs':
    case 'storeToRefs':
      return { v: ev(a0, f) };
    case 'unref':
    case 'toValue': {
      const v = x.plainRef(ev(a0, f));
      return { v: v instanceof Fn ? call(v, []) : v };
    }
    case 'toRef': {
      const v = ev(a0, f);
      return {
        v: a1 ? new Ref(() => x.prop(v, String(plain(ev(a1, f))))) : v instanceof Fn ? new Ref(() => call(v, [])) : v,
      };
    }
    case 'withDefaults':
      return { v: inst?.props ?? new Obj() };
    case 'defineProps':
      return { v: inst?.props ?? new Obj() };
    case 'defineModel': {
      const k = a0 && ts.isStringLiteralLike(a0) ? a0.text : 'modelValue';
      return { v: new Ref(() => inst?.props.get(k)) };
    }
    case 'defineEmits':
    case 'useRouter':
      return { v: noop() };
    case 'defineSlots':
    case 'useSlots':
      return { v: inst ? x.slotsOf(inst) : new Obj() };
    case 'useAttrs':
      return { v: new Obj() };
    case 'useDisplay':
      return { v: display() };
    case 'useRoute':
      return { v: x.route };
    case 'useI18n':
      return { v: i18n(x) };
    case 't':
    case '$t':
      return {
        v: call(
          i18n(x).get('t'),
          n.arguments.map((a) => ev(a, f)),
        ),
      };
    case '$d':
    case '$n':
      return { v: ev(a0, f) };
    case 'watch':
    case 'watchEffect':
    case 'onMounted':
    case 'onBeforeUnmount':
    case 'onUnmounted':
    case 'defineExpose':
    case 'defineOptions':
    case 'definePageMeta':
    case 'provide':
    case 'nextTick':
      return NONE;
    default:
      return null;
  }
}

/** 画面の幅の判定（Vuetify）。PC の幅で表示するものとする。 */
export const display = () =>
  new Obj([
    ...['mobile', 'xs', 'sm', 'md', 'xl', 'xxl', 'smAndDown', 'mdAndDown', 'xlAndUp'].map((k) => [k, false]),
    ...['lg', 'smAndUp', 'mdAndUp', 'lgAndUp', 'lgAndDown', 'xlAndDown'].map((k) => [k, true]),
    ['name', 'lg'],
    ['width', 1280],
    ['height', 800],
  ]);

/** ref。初期値が空の場合は、後から代入する API の応答などを値とする。 */
function state(x, init) {
  let memo;
  const r = new Ref(() => {
    x.touched++;
    if (!memo) {
      memo = { v: undefined };
      const v = x.plainRef(init());
      memo.v = v;
      if (v instanceof Obj) {
        v.rx ||= r.rx.slice();
      }
      memo.v = isEmpty(v) ? x.loaded(v, r.rx, []) : v;
    }
    return memo.v;
  });
  r.rx = [];
  return r;
}

/** 文言の引数を展開する。複数形の指定（「|」）は、最後の形を使用する。 */
function format(x, msg, arg) {
  const s = msg.includes(' | ') ? msg.split(' | ').at(-1) : msg;
  const o = x.plainRef(arg);
  return concat(
    s.split(/(\{[^{}]*\})/).map((p) => {
      const m = /^\{\s*'?([^{}']*)'?\s*\}$/.exec(p);
      if (!m) {
        return p;
      }
      if (/'/.test(p)) {
        return m[1];
      }
      const v = Array.isArray(o) ? o[+m[1]] : o instanceof Obj ? x.prop(o, m[1]) : o instanceof Unk ? o : undefined;
      return v === undefined || v === null ? '' : v;
    }),
  );
}
export function i18n(x) {
  if (x.i18n) {
    return x.i18n;
  }
  const msgs = x.cx.i18n || new Map();
  const t = (a) => {
    const k = x.plainRef(a[0]);
    if (typeof k === 'string') {
      const m = msgs.get(k);
      const alt = a.find((z, i) => i && typeof z === 'string');
      const arg = a.find((z, i) => i && (z instanceof Obj || Array.isArray(z) || z instanceof Unk || z instanceof Ref));
      return m === undefined ? (alt ?? k) : format(x, m, arg);
    }
    if (k instanceof Mix) {
      // 実行時に決まるキー。候補の文言のうち、先頭を見た目の例とする
      const l = x.cx.i18nOf(k.a.map((p) => (typeof p === 'string' ? p : '{x}')).join(''));
      return new Unk(originsOf(k), l[0]);
    }
    return k instanceof Unk ? k : other('文言');
  };
  const pass = new Fn(null, null, (a) => {
    const v = x.plainRef(a[0]);
    return typeof v === 'number' ? v.toLocaleString('ja-JP') : v;
  });
  const fn = new Fn(null, null, t);
  x.i18n = new Obj([
    ['t', fn],
    ['rt', fn],
    ['tm', fn],
    ['te', new Fn(null, null, (a) => (typeof a[0] === 'string' ? msgs.has(a[0]) : new Maybe(true)))],
    ['d', pass],
    ['n', pass],
    ['locale', new Ref(() => 'ja')],
    ['locales', new Ref(() => [])],
    ['setLocale', noop()],
    ['fallbackLocale', new Ref(() => 'ja')],
    ['messages', new Lazy(() => other('messages'))],
  ]);
  return x.i18n;
}
