// 画面を再現するときの、式の値の表し方。実行時に決まる値は、取得元を持つ Unk とする。

/** 実行時に決まる値。os は取得元の一覧、eg は見た目だけに使用する値の例。 */
export class Unk {
  constructor(os = [], eg) {
    this.os = os;
    this.eg = eg;
  }
}
/** 結果を推定した真偽値。画面には、推定した側を表示する。 */
export class Maybe {
  constructor(v, os = []) {
    this.v = v;
    this.os = os;
  }
}
/** 一部が実行時に決まる文字列。 */
export class Mix {
  constructor(a) {
    this.a = a;
  }
}
/** 関数。node と frame はソースの関数、call は組み込みの関数。 */
export class Fn {
  constructor(node, frame, call) {
    this.node = node;
    this.frame = frame;
    this.call = call;
  }
}
/** ref・computed。 */
export class Ref {
  constructor(get) {
    this.get = get;
  }
}
/** 必要になったときに求める値。 */
export class Lazy {
  constructor(get) {
    this.get = get;
  }
}
/** オブジェクト。rx は、後から代入した値を探すための情報。 */
export class Obj {
  constructor(entries = []) {
    this.m = new Map(entries);
  }
  get(k) {
    const v = this.m.get(k);
    if (!(v instanceof Lazy)) {
      return v;
    }
    this.m.set(k, undefined);
    const r = v.get();
    this.m.set(k, r);
    return r;
  }
}

/**
 * 部品の props。re は、状態（ref など）によって変わる値を求め直す方法。
 * 別のタブを選択した場合の表示を求めている間（x.alt がある間）は、保存した値を使用しない。
 */
export class Props extends Obj {
  constructor(x, re) {
    super();
    this.x = x;
    this.re = re;
  }
  get(k) {
    const r = this.re?.get(k);
    if (r) {
      this.x.touched++;
      if (this.x.alt) {
        return r.get();
      }
    }
    return super.get(k);
  }
}

export const other = (t) => new Unk([{ k: 'other', t: String(t).replace(/\s+/g, ' ').slice(0, 80), p: [] }]);

/** 値に含まれる、実行時に決まる値の取得元。 */
export function originsOf(v, d = 0) {
  if (v instanceof Ref) {
    return originsOf(v.get(), d);
  }
  if (v instanceof Unk || v instanceof Maybe) {
    return v.os;
  }
  if (d > 3) {
    return [];
  }
  if (v instanceof Mix) {
    return v.a.flatMap((x) => originsOf(x, d + 1));
  }
  if (Array.isArray(v)) {
    return v.slice(0, 3).flatMap((x) => originsOf(x, d + 1));
  }
  if (v instanceof Obj) {
    return [...v.m.keys()].slice(0, 12).flatMap((k) => originsOf(v.get(k), d + 1));
  }
  return [];
}
export const fromApi = (v) => originsOf(v).some((x) => x.k === 'resp');

/** 真偽の判定。sure は、結果が確定しているか。 */
export function truth(v) {
  if (v instanceof Ref) {
    return truth(v.get());
  }
  if (v instanceof Unk || v instanceof Mix) {
    return { v: true, sure: false };
  }
  if (v instanceof Maybe) {
    return { v: v.v, sure: false };
  }
  // 後から設定する API の応答は、最初は空のため、結果を推定とする
  return { v: !!v, sure: !isLate(v) };
}
/** API の応答を設定した、オブジェクトまたは一覧か。 */
export const isLate = (v) => (v instanceof Obj || Array.isArray(v)) && fromApi(v);

/** 初期値として何も入っていない値か。後から代入する値を探す対象になる。 */
export function isEmpty(v, d = 0) {
  return (
    v === null ||
    v === undefined ||
    v === '' ||
    (d > 0 && v === 0) ||
    Number.isNaN(v) ||
    (Array.isArray(v) && !v.length) ||
    (v instanceof Obj && d < 3 && [...v.m.keys()].every((k) => isEmpty(v.get(k), d + 1)))
  );
}

/** 文字列の連結。 */
export function concat(parts) {
  const a = [];
  for (let x of parts) {
    if (x instanceof Ref) {
      x = x.get();
    }
    if (x instanceof Mix) {
      a.push(...x.a);
    } else if (x instanceof Unk || x instanceof Maybe) {
      a.push(x);
    } else {
      a.push(Array.isArray(x) || x instanceof Obj || x instanceof Fn ? '' : String(x));
    }
  }
  const o = [];
  for (const x of a) {
    if (typeof x === 'string' && typeof o.at(-1) === 'string') {
      o[o.length - 1] += x;
    } else if (x !== '') {
      o.push(x);
    }
  }
  return !o.length ? '' : o.length === 1 && typeof o[0] === 'string' ? o[0] : new Mix(o);
}

/** 見た目に使用する値。実行時に決まる場合は、値の例を使用する。 */
export function plain(v) {
  if (v instanceof Ref) {
    return plain(v.get());
  }
  if (v instanceof Unk) {
    return v.eg === undefined ? undefined : plain(v.eg);
  }
  if (v instanceof Maybe) {
    return v.v;
  }
  if (v instanceof Mix) {
    return v.a.map((x) => plain(x) ?? '').join('');
  }
  return v;
}
