// 同じ URL の処理を分ける条件（@RequestMapping の params など）による、API の選択。

/** 条件を表す文字列。API の ID と名称に付ける。条件がない場合は空の文字列。 */
export function condText(c) {
  const rest = [
    ...c.headers,
    ...(c.consumes.length ? [`Content-Type=${c.consumes.join(',')}`] : []),
    ...(c.produces.length ? [`Accept=${c.produces.join(',')}`] : []),
  ];
  return (c.params.length ? '?' + c.params.join('&') : '') + (rest.length ? ` [${rest.join(' ')}]` : '');
}

/** リクエストのパラメーター。値を特定できない場合は null を入れる。open は、ほかのパラメーターがある可能性。 */
function paramsOf(url, h) {
  const qs = url.split('#')[0].split('?').slice(1).join('?');
  const m = new Map();
  const add = (k, v) => (m.get(k) || m.set(k, []).get(k)).push(v);
  // GET 以外では、フォームの項目もパラメーターになる
  let open = !/^(GET|HEAD)$/.test(h.m || 'GET');
  const dec = (s) => {
    try {
      return decodeURIComponent(s.replace(/\+/g, ' '));
    } catch {
      return s;
    }
  };
  for (const z of qs.split('&').filter(Boolean)) {
    const i = z.indexOf('=');
    const k = i < 0 ? z : z.slice(0, i);
    const v = i < 0 ? '' : z.slice(i + 1);
    if (/\{/.test(k)) {
      open = true;
    } else {
      add(dec(k), /\{/.test(v) ? null : dec(v));
    }
  }
  for (const [s, k, src] of h.rq || []) {
    if (!k) {
      open = true;
    } else if (s === 'query' && !m.has(k)) {
      for (const x of src.length ? src : [{}]) {
        add(k, x.k === 'const' ? x.t.replace(/^「([\s\S]*)」$/, '$1') : null);
      }
    }
  }
  return { m, open };
}

/** params の条件を満たすか。判定できない場合は null。 */
function holds(p, { m, open }) {
  const x = /^(!?)([^=!]+)(?:(!?)=([\s\S]*))?$/.exec(p);
  if (!x) {
    return null;
  }
  const [, no, k, ne, v] = x;
  const l = m.get(k);
  let r;
  if (!l) {
    r = open ? null : false;
  } else if (v === undefined) {
    r = true;
  } else {
    r = l.every((z) => z === v) ? true : l.some((z) => z === v || z === null) ? null : false;
  }
  return r === null || !(no || ne) ? r : !r;
}

/** 条件で処理を分ける API から、リクエストに当てはまるものを選択する。r は [API, 不確定か] の並び。 */
export function byCondition(r, url, h) {
  if (r.length < 2 || !r.some(([e]) => e.cond)) {
    return r;
  }
  const q = paramsOf(url, h);
  const l = r
    .map(([e, g]) => {
      const c = e.cond;
      const v = c ? c.params.map((p) => holds(p, q)) : [];
      const s = v.includes(false)
        ? false
        : v.includes(null) || (c && (c.headers.length || c.consumes.length || c.produces.length))
          ? null
          : true;
      return { e, g, s, n: c?.params.length || 0 };
    })
    .filter((x) => x.s !== false);
  if (!l.length) {
    return r.map(([e]) => [e, true]);
  }
  // 条件を満たす処理が複数ある場合は、条件の数が最も多い処理を呼び出す
  const top = Math.max(...l.filter((x) => x.s).map((x) => x.n), 0);
  const o = l.filter((x) => x.s === null || x.n === top);
  return o.map((x) => [x.e, x.g || o.length > 1]);
}
