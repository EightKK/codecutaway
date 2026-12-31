// メソッドの呼び出しと、テーブルの操作の登録。
import { litParam } from './common.js';
import { callbacks } from './pack.js';
import { sqlRefs } from '../sql/assigns.js';

/** メソッドの呼び出しの位置を求める。 */
export function collectSites(cx) {
  const { guard, classes, J, hostOf, host, J2, passed } = cx;

  for (const inf of J.infos.values()) {
    for (const w of inf.cws) {
      for (const x of J.solve(w.v).k) {
        if (x[0] === 'C') {
          passed.add(x.slice(2));
        }
      }
    }
  }
  const mById = new Map();
  for (const c of classes) {
    for (const m of c.methods) {
      mById.set(m.id, m);
    }
  }
  const lnOf = (id) => (mById.get(id)?.lines || []).map((x) => x[1]).filter(Boolean);
  const calledIds = new Set();
  for (const inf of J.infos.values()) {
    for (const c of inf.calls) {
      calledIds.add(c.id);
    }
  }
  const SYS = /^(pg_|information_schema)/i;
  guard('引数で渡す処理', null, () => callbacks(J, J2, host, hostOf, lnOf));
  Object.assign(cx, { lnOf, calledIds, SYS });
}

/** メソッドの呼び出しと、テーブルの操作を登録する。 */
export function linkMethods(cx) {
  const { J } = cx;

  for (const [id, inf] of J.infos) {
    linkMethod(cx, id, inf);
  }
}

/** 1つのメソッドの呼び出しと、テーブルの操作を登録する。 */
function linkMethod(cx, id, inf) {
  const {
    J2,
    lnOf,
    edges,
    J,
    tables,
    tableId,
    nIdx,
    SYS,
    issue,
    dbEdge,
    colAdd,
    colsOf,
    ddl,
    db,
    calledIds,
    passed,
    orm,
  } = cx;

  const n = J2(id);
  if (!n) {
    return;
  }
  /** 同じ名前のテーブルが複数のスキーマにあり、1つに決まらない場合に、「要確認」に表示する。 */
  const unclear = (t, l) => {
    const m = ddl.names.problem(t);
    if (m) {
      issue('table', m, { id: n.id, f: n.f, l });
    }
    return !!m;
  };
  try {
    if (inf.pr) {
      delete n.x;
    }
    if (inf.pr) {
      n.pc = [...new Set([...(n.pc || []), ...inf.pr])];
    }
    for (const [l, q] of inf.txl || []) {
      const ls = q ? lnOf(q) : [];
      (n.tt ||= []).push([Math.min(l, ...ls), Math.max(l, ...ls)]);
    }
    const seen = new Set();
    for (const c of inf.calls) {
      const t = J2(c.id);
      if (!t || t === n) {
        continue;
      }
      const k = t.id + ':' + c.l;
      if (seen.has(k)) {
        continue;
      }
      seen.add(k);
      edges.push({ s: n.id, t: t.id, k: 'call', l: c.l, c: c.multi ? 1 : 0 });
    }
    for (const o of inf.ops) {
      const { k, via } = J.solve(o.v);
      if (o.soft && !k.some((x) => x[0] === 'T')) {
        continue;
      }
      const T = new Set(k.filter((x) => x[0] === 'T').map((x) => x.slice(2)));
      const nm = k.filter((x) => x[0] === 'N' || (x[0] === 'S' && !T.size)).map((x) => x.slice(2));
      for (const q of nm) {
        if (q.includes('(')) {
          continue;
        }
        const b = q.toLowerCase().split('.').pop();
        const tid = tableId(q);
        if (tid) {
          T.add(nIdx.get(tid).n);
        } else if (!SYS.test(b) && !inf.with && !q.includes('{?}')) {
          if (!unclear(q, o.l)) {
            issue('table', `テーブル「${q}」の定義が見つかりません。WITH 句で付けた名前の可能性があります。`, {
              id: n.id,
              f: n.f,
              l: o.l,
            });
          }
        } else if (q.includes('{?}')) {
          issue('table', `実行時に決まるテーブル名です: ${q}`, { id: n.id, f: n.f, l: o.l });
        }
      }
      const some = T.size;
      for (const t of [...T]) {
        if (!tables.has(t.toLowerCase())) {
          unclear(t, o.l);
          T.delete(t);
        }
      }
      if (some && !T.size) {
        continue;
      }
      if (T.size) {
        cx.nOp++;
        const amb = via && T.size > 1;
        if (amb) {
          cx.nVia++;
        }
        (inf.dbs ||= []).push({
          l: o.l,
          op: o.op,
          e: amb ? o.v.e : null,
          c: o.c,
          n: n.id,
          t: [...T].map((t) => tables.get(t.toLowerCase())),
        });
        for (const t of T) {
          dbEdge(n, tables.get(t.toLowerCase()), o.op, o.l, amb || o.guess);
          if (o.ra) {
            colAdd(n, t, '*', 'R', o.l, amb);
          }
        }
      } else if (!k.length && !o.v.der) {
        issue('table', `${o.n} の対象のテーブルを特定できません。`, { id: n.id, f: n.f, l: o.l });
      }
    }
    for (const s of inf.sqls) {
      const { k, via } = J.solve(s.v);
      const ss = k.filter((x) => x[0] === 'S').map((x) => x.slice(2));
      if (!ss.length && !s.frag) {
        issue('sql', 'SQL の内容を特定できません。', { id: n.id, f: n.f, l: s.l });
      }
      for (const q0 of ss) {
        const q = litParam(q0);
        if (s.frag && !/\b(from|join|into|update)\b|\(/i.test(q)) {
          continue;
        }
        const r = sqlRefs(q, colsOf);
        for (const x of r.cols) {
          if (x.t && tables.has(x.t.toLowerCase())) {
            colAdd(n, x.t, x.c, x.op, s.l, !r.ok || (via && ss.length > 1));
          }
        }
        for (const x of r.refs) {
          const tid = tables.get(x.t.toLowerCase());
          if (tid) {
            (inf.dbs ||= []).push({ l: s.l, op: x.op, e: null, c: s.c, n: n.id, t: [tid] });
            dbEdge(n, tid, x.op, s.l, !r.ok || (via && ss.length > 1));
          } else {
            unclear(x.t, s.l);
          }
        }
        for (const f of r.funcs) {
          for (const x of ddl.funcs.get(f)?.refs || []) {
            (inf.dbs ||= []).push({ l: s.l, op: x.op, e: null, c: s.c, n: n.id, t: ['t:' + x.t] });
            dbEdge(n, 't:' + x.t, x.op, s.l, 0);
          }
        }
        if (!s.frag && (!r.ok || q.includes('{?}'))) {
          issue('sql', `SQL の一部が実行時に決まります: ${q.replace(/\s+/g, ' ').slice(0, 120)}`, {
            id: n.id,
            f: n.f,
            l: s.l,
          });
        }
      }
    }
    // カラムの操作。'*' は、同じメソッドの中での登録・更新に合わせる
    const wops = (t) => {
      const e = db.get(n.id + '\n' + tables.get(t.toLowerCase()));
      return e ? [...e.op].filter((x) => x === 'C' || x === 'U').join('') : '';
    };
    for (const c of inf.cols) {
      if (!c.t || !tables.has(c.t.toLowerCase())) {
        continue;
      }
      if (c.ent && c.w) {
        colAdd(n, c.t, c.c, c.nr ? 'C' : 'U', c.l, 1);
        continue;
      }
      if (c.w === '*') {
        if (c.pp && calledIds.has(id)) {
          continue;
        }
        const o = wops(c.t);
        colAdd(n, c.t, c.c, o || 'CU', c.l, o ? 0 : 1);
      } else if (c.w || !c.arg || !passed.has(c.t + '.' + c.c)) {
        colAdd(n, c.t, c.c, c.w || 'R', c.l, 0);
      }
    }
    for (const w of inf.cws) {
      const { k } = J.solve(w.v);
      const cs = k
        .filter((x) => x[0] === 'C')
        .map((x) => {
          const i = x.lastIndexOf('.');
          return [x.slice(2, i), x.slice(i + 1)];
        });
      const own = w.t
        ? new Set(
            J.solve(w.t)
              .k.filter((x) => x[0] === 'T')
              .map((x) => x.slice(2)),
          )
        : null;
      const hit = own?.size
        ? cs.flatMap(([t, c]) =>
            t === '*'
              ? [...own].filter((o) => (colsOf(o) || []).includes(c)).map((o) => [o, c])
              : own.has(t)
                ? [[t, c]]
                : [],
          )
        : cs.filter(([t]) => t !== '*');
      for (const [t, c] of hit) {
        const o = w.op === '*' ? wops(t) || 'CU' : w.op;
        colAdd(n, t, c, o, w.l, 0);
      }
      if (!hit.length && own?.size && !w.soft) {
        for (const t of own) {
          colAdd(n, t, '?', w.op === '*' ? wops(t) || 'CU' : w.op, w.l, 0);
        }
      }
    }
    for (const w of inf.unk) {
      for (const x of J.solve(w.v).k) {
        if (x[0] === 'T') {
          const t = x.slice(2);
          if (w.ent) {
            for (const E of orm.ent.values()) {
              if (E.t === t) {
                for (const c of new Set(E.cols.values())) {
                  colAdd(n, t, c, w.op, w.l, 0);
                }
              }
            }
            continue;
          }
          if (w.ex) {
            for (const c of (n._c?.get(tables.get(t.toLowerCase())) || new Map()).values()) {
              if (c[1].includes('C')) {
                colAdd(n, t, c[0], 'U', w.l, 0);
              }
            }
          } else {
            colAdd(n, t, '?', w.op === '*' ? wops(t) || 'CU' : w.op, w.l, 0);
          }
        }
      }
    }
  } catch (e) {
    issue('parse', `メソッドの呼び出しを解析できません: ${n.n}（${e?.message || e}）`, { id: n.id, f: n.f, l: n.l });
  }
}

/** カラムの操作を確定する。 */
export function finishColumns(cx) {
  const { nodes, nIdx, ddl, db, colAdd } = cx;

  // 登録・更新があるのにカラムを1つも特定できない場合は、特定できない操作として残す
  for (const e of db.values()) {
    const n = nIdx.get(e.s);
    const t = nIdx.get(e.t).n;
    const m = n._c?.get(e.t);
    for (const o of 'CU') {
      if (e.op.includes(o) && nIdx.get(e.t).vk !== 2 && ![...(m?.values() || [])].some((x) => x[1].includes(o))) {
        colAdd(n, t, '?', o, e.l, e.c);
      }
    }
  }
  for (const n of nodes) {
    if (n._c) {
      n.cs = [...n._c].map(([t, m]) => [t, [...m.values()]]);
      delete n._c;
    }
  }
  for (const t of ddl.tables.values()) {
    for (const g of t.trg || []) {
      const f = ddl.funcs.get(g.f);
      if (f?.nv && !g.io) {
        g.v = f.nv;
      }
      if (f?.nw?.length && !g.io) {
        g.w = f.nw.filter((c) => t.cols.some((x) => x.n === c));
      }
    }
  }
}
