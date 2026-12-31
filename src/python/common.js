// Python の解析で共通に使う、式の作成と判定。
import { blank as blank0 } from '../java/orm-link.js';

export const blank = () => ({ ...blank0(), qr: [] });
// ---------- 式と型 ----------
const JQ = 'org/jooq/DSLContext';
export const OBJ = 'Ljava/lang/Object;';
export const X = (n, r, a = []) => ({ k: 'x', o: JQ, n, r, a });

export const SQ = (n, a = [], r = null) => ({ k: 'x', o: 'sql', n, r, a });

export const Cn = (v) => ({ k: 'c', v });

export const TB = (t) => ({ k: 'T', t });

export const Qc = (t, c) => ({ k: 'q', t, c });

export const UNK = { k: '?' };

export const el = (r) => ({ k: 'el', r });

export const ix = (i, r) => ({ k: 'ix', i, r });

export const cmp = (o, a, b) => ({ k: 'cmp', o, a: [a, b] });

export const req = (s, ...p) => ({ k: 'rq', s, p: p.filter((x) => x !== '') });

export const last = (p) => (p || '').split('.').pop();

export function makeTypes() {
  const M = new Map();
  const ty = (k, key, o) => {
    const id = `${k}:${key}`;
    let x = M.get(id);
    if (!x) {
      M.set(id, (x = { ...o, k, id }));
    }
    return x;
  };
  const ids = (l) => {
    const s = l.map((x) => x?.id || '').join('|');
    return s.length > 400 ? s.slice(0, 400) : s;
  };
  const T = {
    str: ty('str', ''),
    num: ty('num', ''),
    bool: ty('bool', ''),
    none: ty('none', ''),
    dt: ty('dt', ''),
    cnd: ty('cnd', ''),
    row: ty('row', ''),
    cur: ty('cur', ''),
    mod: (m) => ty('mod', m.path, { m }),
    pkg: (d) => ty('pkg', d, { d }),
    ext: (p) => ty('ext', p, { p }),
    xi: (p) => ty('xi', p, { p }),
    cls: (c) => ty('cls', c.own, { c }),
    inst: (c, o = '') => ty('inst', c.own + ':' + o, { c, o }),
    fn: (f, b, hu) => ty('fn', f.key + '|' + (b?.id || '') + '|' + (hu?.key || ''), { f, b, hu }),
    lst: (l) => ty('lst', ids(l), { l }),
    dct: (l) => ty('dct', ids(l), { l }),
    tup: (l) => ty('tup', l.map(ids).join(','), { l }),
    rows: (l, tp, x) => ty('rows', l.map(ids).join(',') + (tp ? '+' : '') + (x || ''), { l, tp, x }),
    sa: (o) => ty('sa', JSON.stringify([o.op, o.ts, o.l.map(ids), o.x]), o),
    dj: (o) => ty('dj', JSON.stringify([o.m.own, o.md, o.f]), o),
    mgr: (m, h) => ty('mgr', m.own + '|' + (h?.own || ''), { m, h }),
    col: (t, c, m, p) => ty('col', t + '.' + c, { t, c, m, p }),
    tbl: (t) => ty('tbl', t, { t }),
    other: ty,
  };
  return T;
}

/** 型の候補をまとめる。候補が多い場合は、先に見つかったものを残す。 */
export const uni = (...ls) => {
  const o = [];
  for (const l of ls) {
    for (const x of l || []) {
      if (x && !o.includes(x)) {
        if (o.length < 6) {
          o.push(x);
        }
      }
    }
  }
  return o.length > 1
    ? o.filter(
        (x) =>
          !(x.k === 'inst' && x.o === '' && o.some((y) => y !== x && y.k === 'inst' && y.c === x.c)) &&
          !(x.k === 'lst' && !x.l.length && o.some((y) => y !== x && y.k === 'lst')),
      )
    : o;
};

/** 標準ライブラリーなど、同じ名前のファイルがあっても外部とみなすモジュール。 */
export const STD = new Set(
  'logging json types typing enum email http html string token calendar random select signal queue copy code test time datetime platform profile parser operator statistics secrets ssl socket site stat struct tempfile threading urllib uuid xml zipfile re os sys io abc ast asyncio base64 collections contextlib csv dataclasses decimal functools hashlib hmac inspect itertools math pathlib pickle shutil sqlite3 subprocess traceback unittest warnings weakref celery redis flask django fastapi sqlalchemy pydantic pandas numpy requests boto3 slack google openai jira pytest click typer rich starlette alembic'.split(
    ' ',
  ),
);
export const COMMON = new Set(
  'get set add pop update append extend remove insert clear copy keys values items count index sort reverse join split strip replace format encode decode read write close open run start stop send recv next filter map all any first last one save delete create list execute commit rollback flush refresh query fetchone fetchall find match search group lower upper title info debug warning error exception log json text dict result submit put post patch head options connect cursor begin exists validate parse load loads dump dumps show hide build render main setup init name value data id type size length path url status message content'.split(
    ' ',
  ),
);
export const PASS =
  /^(str|int|float|list|tuple|set|frozenset|dict|sorted|reversed|iter|bytes|Decimal|UUID|cast|deepcopy|copy|jsonable_encoder|SecretStr|EmailStr|Path|OrderedDict|gather|run|wait_for|shield|create_task|ensure_future|to_thread_result|mark_safe|escape|gettext|_|gettext_lazy|text|literal_column|literal|cycle|chain|islice|from_iterable)$/;
