// Python の DB アクセスの解析で共通に使う定数。

/** 複数の処理を順に試し、最初に得た結果を使う。 */
export const hook = (P, k, f) => {
  const o = P[k];
  P[k] = o ? (...a) => o(...a) ?? f(...a) : f;
};

export const SQLRE =
  /^\s*(?:--[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*\(?\s*(select|with|insert|update|delete|merge|replace|call|truncate|exec|refresh)\b/i;
export const EXE =
  /^(execute|executemany|execute_async|exec|scalar|scalars|scalar_one|scalar_one_or_none|fetch|fetchrow|fetchval|fetch_all|fetch_one|fetch_val|fetch_many|iterate|stream|stream_scalars|execute_query|execute_query_dict|raw|exec_driver_sql|copy_expert|execute_batch|execute_values|query|sql|read_sql|run_sql|select|select_all|select_one|insert|update|delete)$/;
export const ONE =
  /^(first|one|one_or_none|fetchone|scalar|scalar_one|scalar_one_or_none|fetchrow|fetch_one|fetchval|fetch_val|get|afirst|aget|last|latest|earliest|get_or_none|next)$/;
export const SCAL = /^(scalar|scalar_one|scalar_one_or_none|fetchval|fetch_val)$/;
export const snake = (n) =>
  n
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
export const LK = {
  exact: 'eq',
  iexact: 'eq',
  contains: 'contains',
  icontains: 'contains',
  startswith: 'like',
  istartswith: 'like',
  endswith: 'like',
  iendswith: 'like',
  gt: 'gt',
  gte: 'ge',
  lt: 'lt',
  lte: 'le',
  in: 'in',
  range: 'between',
  not: 'ne',
  not_in: 'notIn',
  regex: 'like',
  iregex: 'like',
  search: 'like',
};
