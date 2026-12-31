// HQL・JPQL を SQL に変換する。
import { snake } from './orm.js';

// ---------- HQL・JPQL ----------
const HKW =
  /^(select|distinct|from|as|where|and|or|not|in|like|between|is|null|empty|member|of|join|left|right|inner|outer|cross|full|fetch|on|with|group|order|by|having|asc|desc|case|when|then|else|end|update|set|delete|insert|into|exists|all|any|some|new|object|count|sum|avg|min|max|elements|indices|limit|offset|union|nulls|first|last|escape|true|false|both|leading|trailing|versioned|values|treat|function|type|interval|current_timestamp|current_date|current_time)$/i;
/** HQL を SQL に変換する。エンティティは表、属性はカラムに置き換える。 */
export function hqlToSql(q, orm, dflt) {
  q = q
    .replace(/(=|<>|!=|<|>|\bin\s*\(|\blike)\s*('?)%?\{\?\}%?\2(?=\s|\)|,|$)/gi, '$1 :lit__')
    .replace(/\bin\s+([:?][\w.]*)/gi, 'in ($1)');
  if (dflt) {
    q = q.replace(/#\{#entityName\}/g, dflt.en);
  }
  q = q.replace(/:?#\{\s*#?([\w.[\]]+)[^}]*\}/g, (z, n) => ':' + n.replace(/\[\d+\]/g, ''));
  if (/^\s*from\b/i.test(q)) {
    q = 'select * ' + q;
  }
  q = q
    .replace(/%?(:[\w.]+|\?\d*)%/g, '$1')
    .replace(/%(:[\w.]+|\?\d+)/g, '$1')
    .replace(/\bjoin\s+fetch\b/gi, 'join')
    .replace(/\bfetch\s+all\s+properties\b/gi, '');
  const tk = [
    ...q.matchAll(
      /'(?:[^']|'')*'|:[\w.]+|\?\d*|[\w$\u0080-\uffff]+(?:\s*\.\s*[\w$\u0080-\uffff]+)*(?:\.\*)?|\d+(?:\.\d+)?|<>|<=|>=|!=|\|\||\S/g,
    ),
  ].map((m) => m[0].replace(/\s*\.\s*/g, '.'));
  const al = new Map();
  const out = [];
  let n = 0;
  const extra = [];
  const E = (s) => orm.bySimple.get(s) || (s.includes('.') ? orm.bySimple.get(s.split('.').pop()) : null);
  const prop = (e, p) => e?.props.find((x) => x.p === p);
  const single = () => {
    const l = new Set([...al.values()].filter(Boolean));
    return l.size === 1 ? [...al.entries()][0] : null;
  };
  // 別名を集める
  let main = null;
  for (let i = 0; i < tk.length; i++) {
    const w = tk[i].toLowerCase();
    if (/^(from|join|update|into|,)$/.test(w) || (w === 'delete' && !/^from$/i.test(tk[i + 1] || ''))) {
      let k = i + 1;
      while (/^(fetch|versioned|distinct)$/i.test(tk[k] || '')) {
        k++;
      }
      const s = tk[k];
      if (!s || !/^[\w$.\u0080-\uffff]+$/.test(s)) {
        continue;
      }
      if (w === ',' && !main) {
        continue;
      }
      let e = E(s);
      let nx = k + 1;
      if (/^as$/i.test(tk[nx] || '')) {
        nx++;
      }
      const a = tk[nx] && /^[\w$\u0080-\uffff]+$/.test(tk[nx]) && !HKW.test(tk[nx]) ? tk[nx] : null;
      if (HKW.test(s) && !e) {
        continue;
      }
      if (!e && s.includes('.')) {
        const [h, ...r] = s.split('.');
        let c = al.get(h);
        for (const x of r) {
          c = orm.ent.get(prop(c, x)?.to);
        }
        e = c || null;
      }
      if (e) {
        al.set(a || 'e_' + al.size, e);
        main ||= e;
      }
    }
  }
  if (!main) {
    return null;
  }
  const path = (s) => {
    const p = s.split('.');
    let e = al.get(p[0]);
    let a = p[0];
    if (!e) {
      const o = single();
      if (o && prop(o[1], p[0])) {
        e = o[1];
        a = o[0];
        p.unshift(a);
      } else {
        const h = [...al].find(([, x]) => x && prop(x, p[0]));
        if (h) {
          [a, e] = h;
          p.unshift(a);
        } else {
          return null;
        }
      }
    }
    if (p.length === 1) {
      return `"${a}".*`;
    }
    let i = 1;
    for (; i < p.length; i++) {
      const long = p.slice(i).join('.');
      const x = prop(e, long) || prop(e, p[i]);
      if (!x) {
        return `"${a}".` + snake(p[i]);
      }
      if (x.p === long || i === p.length - 1) {
        return x.c ? `"${a}"."${x.c}"` : `"${a}".${E1(e)}`;
      }
      const to = orm.ent.get(x.to);
      if (!to) {
        return x.c ? `"${a}"."${x.c}"` : null;
      }
      if (x.c && i === p.length - 2 && to.props.find((z) => z.p === p[i + 1])?.id) {
        return `"${a}"."${x.c}"`;
      }
      const j = 'j_' + a + '_' + p[i];
      if (!extra.some((z) => z[0] === j)) {
        extra.push([j, to]);
      }
      a = j;
      e = to;
    }
    return null;
  };
  const E1 = (e) => `"${e.id || 'id'}"`;
  let pos = -1;
  const params = [];
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i];
    const w = t.toLowerCase();
    const pv = (tk[i - 1] || '').toLowerCase();
    if (t[0] === "'") {
      out.push(t);
      continue;
    }
    if (t[0] === ':' || t[0] === '?') {
      params.push(t.length > 1 ? (t[0] === ':' ? t.slice(1) : +t.slice(1)) : ++n);
      out.push('?');
      continue;
    }
    if (w === 'fetch' || (w === 'new' && /^[\w$.]+$/.test(tk[i + 1] || '') && tk[i + 2] === '(')) {
      if (w === 'new') {
        i++;
      }
      continue;
    }
    if (/^(elements|indices|object|treat|type)$/.test(w) && tk[i + 1] === '(') {
      continue;
    }
    if (w === 'versioned') {
      continue;
    }
    if (w === 'member' || w === 'empty') {
      out.push(w === 'member' ? 'in' : 'null');
      if (w === 'member' && /^of$/i.test(tk[i + 1] || '')) {
        i++;
      }
      continue;
    }
    if (/^[\w$\u0080-\uffff]+(\.[\w$\u0080-\uffff]+)*(\.\*)?$/.test(t) && !/^\d/.test(t)) {
      const inFrom =
        /^(from|join|update|into|delete)$/.test(pv) || (pv === ',' && /^(from|join)$/.test(lastClause(out)));
      if (inFrom && (!HKW.test(t) || (E(t) && !/^by$/i.test(tk[i + 1] || '')))) {
        let e = E(t);
        if (!e && t.includes('.')) {
          const [h, ...r] = t.split('.');
          let c = al.get(h);
          let last = null;
          for (const x of r) {
            last = prop(c, x);
            c = orm.ent.get(last?.to);
          }
          e = c || null;
          if (!e && last?.jt) {
            out.push(last.jt);
            continue;
          }
        }
        if (e) {
          let nx = i + 1;
          if (/^as$/i.test(tk[nx] || '')) {
            nx++;
          }
          const has = tk[nx] && /^[\w$\u0080-\uffff]+$/.test(tk[nx]) && !HKW.test(tk[nx]);
          const a = has ? tk[nx] : [...al].find(([k, x]) => x === e && /^e_/.test(k))?.[0];
          if (pv === 'into') {
            out.push(`"${e.t}"`);
            continue;
          }
          if (pv === 'delete') {
            out.push('from');
          }
          out.push(`"${e.t}" ${a ? `"${a}"` : ''}`);
          i = has ? nx : i;
          const nn = (tk[i + 1] || '').toLowerCase();
          if (pv === 'join' && !/^(on|with)$/.test(nn)) {
            out.push('on true');
          }
          if (/^(from|update|delete|,)$/.test(pv) || pv === 'join') {
            pos = out.length;
          }
          continue;
        }
      }
      if (w === 'with' && pos >= 0) {
        out.push('on');
        continue;
      }
      if (HKW.test(t) && !(al.size && al.has(t))) {
        if (/^(where|group|order|having|set)$/.test(w)) {
          clause = w;
        }
        out.push(t);
        continue;
      }
      if (tk[i + 1] === '(') {
        out.push(t);
        continue;
      }
      if (pv === 'as') {
        out.push(t);
        continue;
      }
      const p = path(t);
      if (p) {
        out.push(
          /^update$/i.test(tk[0]) && clause === 'set' && (pv === 'set' || pv === ',') ? p.replace(/^"[^"]+"\./, '') : p,
        );
        continue;
      }
      if (/\./.test(t)) {
        out.push(`'${t.split('.').pop()}'`);
        continue;
      }
    }
    out.push(t);
  }
  if (extra.length && /^(update|delete)$/i.test(tk[0])) {
    const l = extra.map(([a, e]) => `"${e.t}" ${a}`).join(', ');
    const i = out.findIndex((z) => /^where$/i.test(z));
    out.splice(i < 0 ? out.length : i, 0, (/^update$/i.test(tk[0]) ? 'from ' : 'using ') + l);
  } else if (extra.length && pos >= 0) {
    out.splice(pos, 0, extra.map(([a, e]) => ` left join "${e.t}" ${a} on true `).join(''));
  }
  return { sql: out.join(' ').replace(/\(\s*\*\s*\)/g, '(*)'), params, main };
  var clause;
  function lastClause(l) {
    for (let i = l.length - 1; i >= 0; i--) {
      if (/^(from|join|where|set|select|group|order|on)$/i.test(l[i])) {
        return l[i].toLowerCase();
      }
    }
    return '';
  }
}
