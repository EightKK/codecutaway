// スキーマとテーブルの名前の対応。同じ名前のテーブルが複数のスキーマにある場合だけ、「スキーマ.名前」で区別する。

const low = (s) => String(s || '').toLowerCase();
/** 既定のスキーマ。名前だけで参照するテーブルは、このスキーマにあるとみなす。 */
export const isDefault = (s) => /^(|public|dbo)$/i.test(s || '');
const canon = (s) => (isDefault(s) ? '' : low(s));
/** 「データベース.スキーマ.名前」を、名前とスキーマに分ける。 */
export const splitName = (s) => {
  const l = String(s)
    .replace(/["`[\]]/g, '')
    .split('.');
  return { name: l.at(-1), schema: l.at(-2) || '' };
};

export class TableNames {
  /** 小文字の名前 → [{ schema, key }]。key は、解析結果で使用するテーブルの名前。 */
  #by = new Map();
  /** 登録した件数。構文解析の結果を再利用できるかの判定に使用する。 */
  size = 0;

  /**
   * テーブルの一覧を登録し、それぞれの key を返す。一覧の順序は結果に影響しない。
   * 登録済みのテーブルのどれに対応するかを特定できない場合は、登録せずに名前をそのまま返す。
   */
  defineAll(list) {
    const groups = new Map();
    for (const x of list) {
      const k = low(x.name);
      (groups.get(k) || groups.set(k, []).get(k)).push(x);
    }
    const out = new Map();
    for (const [k, group] of groups) {
      const old = this.#by.get(k) || [];
      const known = old.slice();
      const schemas = new Set(group.map((x) => canon(x.schema)));
      for (const x of group) {
        let e = old.find((z) => canon(z.schema) === canon(x.schema));
        // どちらかのスキーマが分からない場合は、1つしかない同名のテーブルとみなす
        if (!e && known.length === 1 && schemas.size === 1 && (!x.schema || !known[0].schema)) {
          e = known[0];
        }
        if (!e && !x.schema && known.length > 1) {
          out.set(x, x.name);
          continue;
        }
        if (!e) {
          const bare =
            !old.some((z) => z.key === x.name) && (!canon(x.schema) || (schemas.size === 1 && !known.length));
          e = { schema: x.schema || '', key: bare ? x.name : `${x.schema || 'public'}.${x.name}` };
          old.push(e);
          this.size++;
        }
        out.set(x, e.key);
      }
      this.#by.set(k, old);
    }
    return list.map((x) => out.get(x));
  }

  /** 参照に対応するテーブルの key。定義がない場合と、1つに決まらない場合は null。 */
  find(name, schema) {
    const l = this.#by.get(low(name));
    if (!l) {
      return null;
    }
    if (!schema) {
      return (l.length === 1 ? l[0] : l.find((x) => !canon(x.schema)))?.key ?? null;
    }
    const e = l.find((x) => canon(x.schema) === canon(schema));
    return (e || (l.length === 1 && !l[0].schema ? l[0] : null))?.key ?? null;
  }

  /** スキーマを指定した参照の、解析結果での名前。定義がない場合は、ほかのスキーマの同名のテーブルと区別する。 */
  ref(name, schema) {
    return this.find(name, schema) ?? (this.#by.has(low(name)) ? `${schema}.${name}` : name);
  }

  /** 参照に対応するテーブルを決められない理由。同じ名前のテーブルがない場合は null。 */
  problem(ref) {
    const { name, schema } = splitName(ref);
    const l = this.#by.get(low(name));
    if (!l) {
      return null;
    }
    return schema
      ? `テーブル「${ref}」の定義が見つかりません。同じ名前のテーブルが、ほかのスキーマにあります。`
      : `テーブル「${name}」は複数のスキーマにあるため、特定できません: ${l.map((x) => `${x.schema || 'public'}.${name}`).join('、')}`;
  }
}

/** 構文木のテーブルの参照を、key に置き換える。スキーマを指定した参照だけを対象にする。 */
export function qualify(ast, names) {
  const rels = [];
  const cols = [];
  const go = (x) => {
    if (!x || typeof x !== 'object') {
      return;
    }
    if (Array.isArray(x)) {
      x.forEach(go);
      return;
    }
    if (typeof x.relname === 'string' && x.schemaname) {
      rels.push(x);
    }
    if (x.ColumnRef?.fields?.length > 2) {
      cols.push(x.ColumnRef);
    }
    Object.values(x).forEach(go);
  };
  go(ast);
  const used = new Map(); // 別名のない参照の名前 → key
  for (const r of rels) {
    r.key = names.ref(r.relname, r.schemaname);
    if (!r.alias && r.key !== r.relname) {
      (used.get(r.relname) || used.set(r.relname, new Set()).get(r.relname)).add(r.key);
    }
  }
  const twice = (n) => used.get(n)?.size > 1;
  for (const r of rels) {
    const { key } = r;
    delete r.key;
    if (key !== r.relname) {
      r.alias ||= { aliasname: twice(r.relname) ? key : r.relname };
      r.relname = key;
    }
  }
  for (const c of cols) {
    const l = c.fields.map((f) => f.String?.sval);
    const [s, t] = l.slice(-3);
    if (t && twice(t)) {
      c.fields = [{ String: { sval: names.ref(t, s) } }, c.fields.at(-1)];
    }
  }
  return ast;
}
