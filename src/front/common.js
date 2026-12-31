// Vue と TypeScript の解析で共通に使う定数と、型の補い。
import ts from 'typescript';

export const SK = ts.SyntaxKind;
/** Vuex の補助関数の型。名前の一覧を、そのまま関数の一覧として扱う。 */
export const VUEX = `
declare module 'vuex' {
  type F = (...a: any[]) => any;
  export function mapActions<K extends string>(a: readonly K[]): Record<K, F>; export function mapActions<T extends object>(a: T): { [K in keyof T]: F }; export function mapActions<K extends string>(n: string, a: readonly K[]): Record<K, F>; export function mapActions<T extends object>(n: string, a: T): { [K in keyof T]: F };
  export const mapMutations: typeof mapActions; export const mapGetters: typeof mapActions; export const mapState: typeof mapActions; export function useStore(...a: any[]): any; export function createStore(o: any): any; const Vuex: any; export default Vuex; export type Store<T> = any; export function createNamespacedHelpers(n: string): any;
}
declare module 'pinia' {
  export const defineStore: typeof __ds; export function storeToRefs<T>(s: T): T; export function createPinia(...a: any[]): any; export function setActivePinia(...a: any[]): any;
  export function mapActions<S, K extends keyof S>(u: (...a: any[]) => S, k: readonly K[]): Pick<S, K>; export function mapActions<S, T extends Record<string, keyof S>>(u: (...a: any[]) => S, k: T): { [P in keyof T]: S[T[P]] };
  export const mapState: typeof mapActions; export const mapWritableState: typeof mapActions; export const mapGetters: typeof mapActions; export function mapStores(...a: any[]): any;
}
declare module '@pinia/nuxt/dist/runtime/composables' { export const defineStore: typeof __ds; }
`;
// vue の型。export を含むファイルに書くと既存のモジュールの拡張とみなされて無効になるため、SHIM とは分ける。
export const VUE_SHIM = `
declare module 'vue' {
  interface R<T> { value: T }
  export type Ref<T = any> = R<T>; export type ShallowRef<T = any> = R<T>; export type ComputedRef<T = any> = R<T>; export type MaybeRef<T = any> = T | R<T>; export type MaybeRefOrGetter<T = any> = T | R<T> | (() => T);
  export function ref<T = any>(v?: T): R<T>; export function shallowRef<T = any>(v?: T): R<T>; export function computed<T>(f: (() => T) | { get(): T; set(v: T): void }): R<T>;
  export function reactive<T>(v: T): T; export function readonly<T>(v: T): T; export function markRaw<T>(v: T): T; export function toRaw<T>(v: T): T; export function unref<T>(v: T | R<T>): T; export function toValue<T>(v: T | R<T> | (() => T)): T;
  export function toRef(...a: any[]): R<any>; export function toRefs(v: any): any; export function inject<T = any>(k: any, d?: T): T; export function provide(...a: any[]): void;
  export function watch(...a: any[]): any; export function watchEffect(f: any, o?: any): any; export function nextTick(f?: any): Promise<void>;
  export function onMounted(f: any): void; export function onUnmounted(f: any): void; export function onBeforeUnmount(f: any): void; export function onBeforeMount(f: any): void; export function onUpdated(f: any): void; export function onActivated(f: any): void; export function onScopeDispose(f: any): void;
  export function useTemplateRef<T = any>(k: string): R<T>; export function defineComponent<T>(o: T): T; const Vue: any; export default Vue; export function defineAsyncComponent(f: any): any; export function h(...a: any[]): any; export function effectScope(...a: any[]): any; export function customRef(f: any): R<any>;
}
`;

export const SHIM = `
export {};
type RT<T> = import('vue').Ref<T>;
declare global {
  type Ref<T = any> = RT<T>; type ComputedRef<T = any> = RT<T>; type ShallowRef<T = any> = RT<T>;
  const ref: typeof import('vue').ref; const shallowRef: typeof import('vue').shallowRef; const computed: typeof import('vue').computed; const reactive: typeof import('vue').reactive; const readonly: typeof import('vue').readonly;
  const toRef: typeof import('vue').toRef; const toRefs: typeof import('vue').toRefs; const unref: typeof import('vue').unref; const toValue: typeof import('vue').toValue; const markRaw: typeof import('vue').markRaw; const inject: typeof import('vue').inject;
  function useState<T = any>(k: any, f?: () => T): RT<T>;
  function __ev(n: number, f: any): void; function __iter<T>(x: readonly T[] | Iterable<T> | null | undefined): T[];
  type __Co<C> = { [K in keyof C]: C[K] extends (...a: any[]) => infer R ? R : C[K] extends { get(...a: any[]): infer R } ? R : any };
  type __In<S, D, M, C, A> = S & D & M & __Co<C> & A & { [k: \`$\${string}\`]: any };
  function __o<S extends object = {}, D extends object = {}, M extends object = {}, C extends object = {}, A extends object = {}>(o: { setup?: (...a: any[]) => S; data?: ((...a: any[]) => D); asyncData?: (...a: any[]) => Promise<A> | A; methods?: M; computed?: C; [k: string]: any } & ThisType<__In<S, D, M, C, A>>): { __i: __In<S, D, M, C, A> };
  type __St<S, G, A> = S & __Co<G> & A & { [k: \`$\${string}\`]: any };
  function __ds<T extends object>(id: string, f: (...a: any[]) => T, o?: any): (...a: any[]) => T & { [k: \`$\${string}\`]: any };
  function __ds<S extends object = {}, G extends object = {}, A extends object = {}>(id: string, o: { state?: () => S; getters?: G & ThisType<__St<S, G, A>>; actions?: A & ThisType<__St<S, G, A>>; persist?: any; share?: any }): (...a: any[]) => __St<S, G, A>;
  function __ds<S extends object = {}, G extends object = {}, A extends object = {}>(o: { id: string; state?: () => S; getters?: G & ThisType<__St<S, G, A>>; actions?: A & ThisType<__St<S, G, A>>; persist?: any; share?: any }): (...a: any[]) => __St<S, G, A>;
  const defineStore: typeof __ds; function storeToRefs<T>(s: T): T;
  function defineModel<T = any>(...a: any[]): RT<T>; function withDefaults<T>(p: T, d: any): T; function defineProps<T = any>(...a: any[]): T;
}
`;

export const REACT = new Set([
  'ref',
  'shallowRef',
  'computed',
  'readonly',
  'reactive',
  'useState',
  'toRef',
  'markRaw',
  'unref',
  'toValue',
  'Object.freeze',
  'withDefaults',
  'defineComponent',
  'structuredClone',
]);
export const BOX = new Set(['ref', 'shallowRef', 'computed', 'useState', 'toRef']);
const EVN = {
  click: 'クリック',
  dblclick: 'ダブルクリック',
  submit: 'フォームの送信',
  change: '値の変更',
  input: '入力',
  'update:model-value': '値の変更',
  'update:modelValue': '値の変更',
  drop: 'ドロップ',
  contextmenu: '右クリック',
  focus: 'フォーカス',
  blur: 'フォーカス解除',
  keydown: 'キー入力',
  keyup: 'キー入力',
  scroll: 'スクロール',
  'click:row': '行のクリック',
  'click:clear': '入力のクリア',
  'click:close': '閉じる操作',
};
export const evName = (n) => {
  if (EVN[n]) {
    return EVN[n];
  }
  const [a, ...m] = n.split('.');
  if (/^key(down|up|press)$/.test(a) && m.length) {
    return m[0].replace(/^./, (x) => x.toUpperCase()) + 'キー';
  }
  return EVN[a] ? `${EVN[a]}（${m.join('.')}）` : `${n} イベント`;
};
export const pascal = (s) => s.replace(/(^|[-_/.])(\w)/g, (_, a, b) => b.toUpperCase()).replace(/[-_/.]/g, '');
export const dir = (p) => p.replace(/\/?[^/]*$/, '');
export const norm = (p) => {
  const o = [];
  for (const x of p.split('/')) {
    if (x === '..') {
      o.pop();
    } else if (x && x !== '.') {
      o.push(x);
    }
  }
  return o.join('/');
};
