// DDL の式（既定値、CHECK 制約）の文字列。比較できるように、書き方の違いをそろえる。

const names = (l) => (l || []).map((x) => x.String?.sval ?? '').filter(Boolean);
/** PostgreSQL の構文で解析できない式を、文字列のまま渡すための型の名前。 */
export const RAW = '式';
/** 文字列の外の空白と大文字・小文字をそろえ、全体を囲む括弧を除く。 */
export function rawText(s) {
  let t = s
    .replace(/N?('(?:[^']|'')*')|"([^"]*)"|\s+|[^'"\s]+/gi, (z, q, n) =>
      q ? q : n !== undefined ? n : /^\s/.test(z) ? ' ' : z.toLowerCase(),
    )
    .trim();
  while (t[0] === '(' && closes(t)) {
    t = t.slice(1, -1).trim();
  }
  return t.replace(/ ?([(),=<>+*/]) ?/g, '$1');
}
const closes = (t) => {
  const o = t.replace(/'(?:[^']|'')*'/g, (z) => '_'.repeat(z.length));
  let d = 0;
  for (let i = 0; i < o.length; i++) {
    d += o[i] === '(' ? 1 : o[i] === ')' ? -1 : 0;
    if (!d) {
      return i === o.length - 1;
    }
  }
  return false;
};
/** 式を、PostgreSQL の構文に埋め込む。 */
export const rawExpr = (s) => `('${rawText(s).replace(/'/g, "''")}'::"${RAW}")`;

const quote = (s) => `'${s.replace(/'/g, "''")}'`;
const typeOf = (t) =>
  names(t?.names)
    .filter((x) => x !== 'pg_catalog')
    .join('.') + (t?.arrayBounds ? '[]' : '');

export function exprText(n) {
  if (!n) {
    return '';
  }
  const list = (l) => (l || []).map(exprText).join(', ');
  const [k] = Object.keys(n);
  const v = n[k];
  switch (k) {
    case 'A_Const':
      return v.isnull
        ? 'null'
        : v.sval
          ? quote(v.sval.sval ?? '')
          : v.ival
            ? String(v.ival.ival ?? 0)
            : v.fval
              ? v.fval.fval
              : v.boolval
                ? String(!!v.boolval.boolval)
                : 'null';
    case 'ColumnRef':
      return names(v.fields).pop() || '*';
    case 'TypeCast': {
      const t = typeOf(v.typeName);
      return t === RAW ? v.arg.A_Const?.sval?.sval || '' : `${exprText(v.arg)}::${t}`;
    }
    case 'FuncCall':
      return `${names(v.funcname)
        .filter((x) => x !== 'pg_catalog')
        .join('.')}(${v.agg_star ? '*' : list(v.args)})`;
    case 'SQLValueFunction':
      return v.op.replace(/^SVFOP_/, '').toLowerCase();
    case 'List':
      return `(${list(v.items)})`;
    case 'A_ArrayExpr':
      return `array[${list(v.elements)}]`;
    case 'BoolExpr':
      return v.boolop === 'NOT_EXPR'
        ? `not (${exprText(v.args[0])})`
        : v.args
            .map((x) => (x.BoolExpr ? `(${exprText(x)})` : exprText(x)))
            .join(v.boolop === 'OR_EXPR' ? ' or ' : ' and ');
    case 'NullTest':
      return `${exprText(v.arg)} is ${v.nulltesttype === 'IS_NULL' ? '' : 'not '}null`;
    case 'CoalesceExpr':
      return `coalesce(${list(v.args)})`;
    case 'A_Expr': {
      const o = names(v.name).pop();
      const side = (x) => (x?.A_Expr || x?.BoolExpr ? `(${exprText(x)})` : exprText(x));
      const op =
        {
          AEXPR_IN: o === '<>' ? 'not in' : 'in',
          AEXPR_LIKE: o === '!~~' ? 'not like' : 'like',
          AEXPR_ILIKE: o === '!~~*' ? 'not ilike' : 'ilike',
          AEXPR_BETWEEN: 'between',
          AEXPR_NOT_BETWEEN: 'not between',
          AEXPR_DISTINCT: 'is distinct from',
          AEXPR_NOT_DISTINCT: 'is not distinct from',
          AEXPR_OP_ANY: `${o} any`,
          AEXPR_OP_ALL: `${o} all`,
        }[v.kind] || o;
      const r = /BETWEEN/.test(v.kind) ? (v.rexpr?.List?.items || []).map(side).join(' and ') : side(v.rexpr);
      return `${v.lexpr ? side(v.lexpr) + ' ' : ''}${op} ${r}`;
    }
    default:
      // 表示用の書き方がない構文は、構文木をそのまま使用して、変更だけを検出できるようにする
      return JSON.stringify(n, (key, x) => (/^(location|list_start|list_end|stmt_len)$/.test(key) ? undefined : x));
  }
}
