// バイトコードの命令ごとの処理。
import { parseDesc } from './classfile.js';
import { U, join, merge, setMergeCond, uni, wide } from './merge.js';

/** 命令を順に実行する。 */
export function runCode(mx) {
  const { e0 } = mx;

  while (mx.p < e0) {
    step(mx);
  }
}

/** 1つの命令を処理する。 */
function step(mx) {
  const { s0, lines, exc, loops, e0, gAdd, sw, tries, join2, snaps, meet, tagged, header, b1 } = mx;

  const pc = mx.p - s0;
  while (mx.lx + 1 < lines.length && lines[mx.lx + 1][0] <= pc) {
    mx.lx++;
    mx.line = lines[mx.lx][1];
  }
  setMergeCond(null);
  let ends = [];
  let cend = [];
  {
    const end = mx.regs.filter((r) => r.until <= pc);
    cend = end.filter((r) => r.c?.k === 'case');
    ends = end.filter((r) => r.at !== undefined && (r.els ? r.ft : r.c));
    if (mx.gact.some((g) => g.u <= pc)) {
      mx.gact = mx.gact.filter((g) => g.u > pc);
    }
    if (end.length) {
      mx.regs = mx.regs.filter((r) => r.until > pc);
      const body = end.filter((r) => !r.els && r.jc);
      if (body.length && mx.dead && mx.term && !exc.has(pc)) {
        const jc = body.length > 1 ? { k: 'or', a: body.map((r) => r.jc) } : body[0].jc;
        const ft = body.length > 1 ? { k: 'and', a: body.map((r) => r.c) } : body[0].c;
        if (mx.term.g > pc) {
          mx.regs.push({
            until: mx.term.g,
            c: jc,
            els: 1,
            ft,
            at: pc,
            then: Math.min(...body.map((r) => r.then ?? pc)),
          });
        } else if (mx.term.g != null) {
          const lp = loops.get(mx.term.g);
          const at0 = (r) => Math.min(...(r.fr || [pc]));
          const inn = body.filter((r) => at0(r) >= mx.term.g);
          const ct = lp ? inn.filter((r) => r.until <= lp.end) : [];
          for (const r of inn) {
            if (!ct.includes(r)) {
              r.loop = 1;
            }
          }
          if (ct.length) {
            mx.regs.push({ until: lp.end + 1, c: ct.length > 1 ? { k: 'or', a: ct.map((r) => r.jc) } : ct[0].jc });
          }
        } else if (mx.term.r) {
          mx.regs.push({ until: e0 - s0 + 1, c: jc });
        } else if (mx.term.t) {
          gAdd({ c: jc });
        }
      }
    }
    for (const q of sw) {
      if (q.at === pc) {
        mx.regs.push({ until: q.until || (mx.term?.g > pc ? mx.term.g : pc + 1), c: q.c });
      }
    }
  }
  if (exc.has(pc)) {
    mx.S = [{ t: 'exc', e: { k: 'ses', n: '', lb: '発生した例外' } }];
    mx.dead = false;
    let r = null;
    for (const t of tries) {
      if (t.h === pc && t.L) {
        const l = t.L.slice();
        for (const [j, xs] of t.st) {
          for (const x of xs) {
            l[j] = l[j] ? merge(l[j], x) : x;
          }
        }
        r = join2(r, { S: mx.S, L: l });
      }
    }
    if (r) {
      mx.L = r.L;
    }
  } else if (snaps.has(pc)) {
    const q = meet(snaps.get(pc), mx.dead ? null : tagged({ S: mx.S, L: mx.L }, cend), ends, pc);
    mx.S = q.S.slice();
    mx.L = q.L.slice();
    snaps.delete(pc);
    mx.dead = false;
  } else if (mx.dead) {
    mx.S = [];
    mx.dead = false;
  }
  header(pc);
  for (const t of tries) {
    if (t.a === pc) {
      t.L = mx.L.slice();
    }
  }
  setMergeCond(null);
  const op = b1(mx.p);
  const at = mx.p + 1;
  mx.len = 1;
  if (op <= 86) {
    stepLoad(mx, op, at, pc);
  } else if (op <= 95) {
    stepStack(mx, op);
  } else if (op <= 152) {
    stepArith(mx, op, at);
  } else if (op <= 177 || op === 198 || op === 199) {
    stepBranch(mx, op, pc, at);
  } else if (op <= 186) {
    stepMember(mx, op, at);
  } else {
    stepObject(mx, op, at, pc);
  }
  mx.p += mx.len;
}

/** インスタンス・配列の生成と、型の判定の命令を処理する。 */
function stepObject(mx, op, at, pc) {
  const { cp, b2, push, entOf, mk, pop, b1, store, i4, snap, back, m } = mx;

  if (op === 187) {
    const o = cp.cls(b2(at));
    push({ ...(entOf.has(o) ? { ...mk('L' + o + ';'), nr: 1 } : { t: 'L' + o + ';' }), e: { k: 'new', o, a: [] } });
    mx.len = 3;
  } else if (op === 188) {
    const z = pop();
    push({ t: '[', e: { k: 'arr', a: [], z: z?.e?.k === 'c' && z.e.v === 0 ? 1 : 0 } });
    mx.len = 2;
  } else if (op === 189) {
    const z = pop();
    push({
      t: '[L' + cp.cls(b2(at)) + ';',
      arr: 1,
      e: { k: 'arr', a: [], z: z?.e?.k === 'c' && z.e.v === 0 ? 1 : 0 },
    });
    mx.len = 3;
  } else if (op === 190) {
    const x = pop();
    push(x?.e ? { t: 'I', e: { k: 'x', o: '[', n: 'length', r: x.e, a: [] } } : U);
  } else if (op === 191) {
    pop();
    mx.dead = true;
    mx.term = { t: 1 };
  } else if (op === 192) {
    const x = pop();
    const xe = x.e;
    let n = cp.cls(b2(at));
    const t = n[0] === '[' ? n : 'L' + n + ';';
    const y = mk(t);
    push(
      y.K
        ? { ...y, e: xe, V: x.V, K: uni(y.K, x.K), nr: x.nr, lo: y.rec && !x.nr && !x.V?.size && !x.self ? 1 : 0 }
        : { ...x, u: undefined, t },
    );
    mx.len = 3;
  } else if (op === 193) {
    const x = pop();
    push({ t: 'Z', e: { k: 'is', o: cp.cls(b2(at)), a: x.e } });
    mx.len = 3;
  } else if (op === 194 || op === 195) {
    pop();
  } else if (op === 196) {
    const o2 = b1(at);
    const i = b2(at + 1);
    if (o2 === 132) {
      mx.len = 6;
    } else {
      mx.len = 4;
      if (o2 <= 25) {
        push(mx.L[i], o2 === 22 || o2 === 24);
      } else {
        store(i, pop(), o2 === 55 || o2 === 57);
      }
    }
  } else if (op === 197) {
    const n = b1(at + 2);
    for (let i = 0; i < n; i++) {
      pop();
    }
    push({ t: cp.cls(b2(at)) });
    mx.len = 4;
  } else if (op === 200) {
    const t = pc + i4(at);
    if (t > pc) {
      snap(t);
    } else {
      back(t);
    }
    mx.len = 5;
    mx.dead = true;
    mx.term = { g: t };
  } else {
    throw new Error('未対応の命令 ' + op + ' ' + m.id);
  }
}

/** フィールドの参照・代入と、メソッドの呼び出しの命令を処理する。 */
function stepMember(mx, op, at) {
  const {
    cp,
    b2,
    pop,
    colName,
    statV,
    info,
    push,
    tableOf,
    mk,
    C_,
    entOf,
    recCol,
    m,
    entFld,
    tyOf,
    di,
    self,
    c,
    strJ,
    statics,
    nowCs,
    flowTo,
    invoke,
    popArgs,
    targets,
    strSpec,
    pending,
    pushT,
  } = mx;

  if (op === 178 || op === 180) {
    const f = cp.ref(b2(at));
    mx.len = 3;
    const r = op === 180 ? pop() : null;
    const cn = colName.get(f.o + '.' + f.n);
    const sv = op === 178 && statV.get(f.o + '.' + f.n);
    if (sv) {
      if (sv.e?.k === 'q' && sv.C?.length === 1) {
        const q = { ...sv.C[0], l: mx.line, w: 0 };
        q.e = { k: 'q', t: q.t, c: q.c };
        info.cols.push(q);
        const pf = q.t ? undefined : [q];
        if (pf) {
          info.pf = join(info.pf, pf);
        }
        push({ ...sv, e: q.e, C: [q], pf });
      } else {
        push({ ...sv });
      }
      if (sv.tb) {
        info.tbs = join(info.tbs, sv.tb);
      }
    } else if (cn) {
      const tn = tableOf.get(f.o);
      info.cols.push({ t: tn, c: cn, l: mx.line, w: 0 });
      const q = info.cols[info.cols.length - 1];
      push({ t: f.d, e: { k: 'q', t: tn, c: cn }, C: [q], K: new Set(['C:' + tn + '.' + cn]) });
    } else {
      const x = mk(f.d);
      x.e =
        op === 178
          ? x.K && !x.rec
            ? { k: 'T', t: tableOf.get(x.tc) }
            : { k: 's', o: f.o, n: f.n }
          : { k: 'f', o: f.o, n: f.n, r: r?.e };
      if ((!x.K || x.rec) && (f.d[0] === 'L' || f.d[0] === '[') && C_.has(f.o)) {
        x.V = new Set(['F:' + f.o + '.' + f.n]);
      }
      const ef = op === 180 && entOf.size && !recCol.has(m.id) && entFld.get(f.o + '.' + f.n);
      if (ef) {
        x.e = { k: 'g', t: ef.t, c: ef.c, r: r?.e, p: ef.p };
        info.cols.push({ t: ef.t, c: ef.c, l: mx.line, w: 0 });
      }
      if (op === 180 || op === 178) {
        const fd = C_.get(f.o)?.fields.find((z) => z.n === f.n);
        const b = fd?.sig ? tyOf(fd.sig) : null;
        if (b?.ga) {
          x.ga = b.ga;
        }
        if (b?.rt) {
          x.rt = b.rt;
        }
        const ref =
          r?.self || op === 180
            ? di.refs.get((r?.self ? self || c.name : f.o) + '.' + f.n) || di.refs.get(f.o + '.' + f.n)
            : null;
        if (ref?.size === 1) {
          x.rt = [...ref][0];
        }
        if (b?.cl) {
          x.cl = b.cl;
          if (entOf.has(b.cl)) {
            x.K = new Set(['T:' + entOf.get(b.cl).t]);
            x.V = undefined;
          }
        } else if (b?.o && entOf.has(b.o)) {
          Object.assign(x, { ...mk('L' + b.o + ';'), e: x.e, V: x.V });
        }
      }
      push(x, wide(f.d));
    }
  } else if (op === 179 || op === 181) {
    const f = cp.ref(b2(at));
    mx.len = 3;
    const x = pop();
    const ow = op === 181 ? pop() : null;
    if (op === 179 && m.n === '<clinit>') {
      const k = f.o + '.' + f.n;
      if (strJ && x && x !== U && /^Lorg\/jooq\//.test(f.d) && (x.pf || x.tb || x.named)) {
        statV.set(k, x);
      }
      statics.set(k, statics.has(k) ? null : x.e);
    }
    if (op === 181 && ow?.e) {
      const ef = entFld.get(f.o + '.' + f.n);
      if (m.n === '<init>' && ow.self) {
        (info.flds[f.n] ||= []).push({ e: x.e, c: nowCs(), sq: mx.cx.sq++, ...(ef ? { t: ef.t, q: ef.c } : {}) });
      } else if (!recCol.has(m.id)) {
        info.muts.push(
          ef
            ? { r: ow.e, k: 'set', t: ef.t, q: ef.c, a: [x.e], l: mx.line, c: nowCs() }
            : { r: ow.e, k: 'fld', q: f.n, a: [x.e], l: mx.line, c: nowCs() },
        );
        if (ef && !ef.np) {
          info.cols.push({ t: ef.t, c: ef.c, l: mx.line, w: '*', ent: 1 });
          info.vals.push({ t: ef.t, q: ef.c, op: 'U', dirty: ow.e, e: x.e, l: mx.line, c: nowCs(), st: null });
        }
      }
    }
    if (C_.has(f.o)) {
      flowTo(x, 'F:' + f.o + '.' + f.n);
    }
  } else if (op >= 182 && op <= 185) {
    const r = cp.ref(b2(at));
    mx.len = op === 185 ? 5 : 3;
    invoke(op, r);
  } else if (op === 186) {
    const q = cp.c[b2(at)];
    const nt = cp.nt(q.b);
    const d = parseDesc(nt.d);
    const a = popArgs(d.a);
    mx.len = 5;
    const boot = c.boots[q.a];
    const recipe = boot.as.length && cp.c[boot.as[0]]?.t === 8 ? cp.c[cp.c[boot.as[0]].a] : null;
    if (nt.n === 'makeConcatWithConstants' && recipe != null) {
      let outs = [''];
      let k = 0;
      for (const ch of recipe) {
        if (ch === '\u0001') {
          const x = a[k++];
          const ss =
            x && x.K && !x.V
              ? [...x.K]
                  .filter((z) => z.startsWith('S:'))
                  .map((z) => z.slice(2))
                  .slice(0, 4)
              : [];
          const o2 = ss.length ? ss : ['{?}'];
          outs = outs.flatMap((o) => o2.map((z) => o + z)).slice(0, 12);
        } else {
          outs = outs.map((o) => o + ch);
        }
      }
      push({
        t: 'Ljava/lang/String;',
        e: { k: 'cat', r: recipe, a: a.map((x) => x?.e) },
        K: new Set(outs.map((o) => 'S:' + o)),
      });
    } else {
      let lam = null;
      let le = null;
      for (const h of boot.as) {
        if (cp.c[h]?.t === 15) {
          const rf = cp.ref(cp.c[h].a);
          const kind = cp.c[h].k;
          const opx = kind === 6 ? 184 : kind === 7 || kind === 8 ? 183 : kind === 9 ? 185 : 182;
          if (kind < 5) {
            continue;
          }
          le = {
            k: 'lam',
            id: null,
            it: d.r,
            cap: a.map((x) => x?.e),
            o: rf.o,
            n: rf.n,
            inst: opx !== 184 && kind !== 8 ? 1 : 0,
            nw: kind === 8 ? 1 : 0,
            cid: kind === 8 ? rf.o + '.<init>' + rf.d : null,
            g: recCol.get(rf.o + '.' + rf.n + rf.d),
          };
          const ts = (C_.has(rf.o) ? targets(rf.o, rf.n, rf.d, opx) : []).map((t) =>
            strSpec(t, opx !== 184 && kind !== 8 ? a.slice(1) : a),
          );
          if (ts.length) {
            lam = { ts, cap: a.length, inst: opx !== 184 && kind !== 8 };
            le.id = ts[0].id;
            {
              const el = { k: 'el', r: null };
              lam.el = el;
              const ar = a.slice(lam.inst && a.length ? 1 : 0).map((x) => x?.e);
              info.sites.push({
                ids: ts.map((t) => t.id),
                a: ar,
                el,
                r: lam.inst ? (a.length ? a[0]?.e : el) : null,
                l: mx.line,
                c: nowCs(),
                lam: 1,
              });
            }
            for (const t of ts) {
              info.calls.push({ id: t.id, l: mx.line, ref: 1, multi: ts.length > 1 });
              const off = lam.inst ? 1 : 0;
              a.slice(off).forEach((x, i) => flowTo(x, 'P:' + t.id + ':' + i));
            }
          } else if (!C_.has(rf.o) && kind !== 8) {
            lam = { ts: [], cap: a.length, inst: false, ext: { r: rf, op: opx, a, line: mx.line } };
            pending.push(lam.ext);
          }
        }
      }
      pushT(d.r, { t: d.r, lam, e: le || { k: '?' } });
    }
  }
}

/** 分岐・switch・戻り値の命令を処理する。 */
function stepBranch(mx, op, pc, at) {
  const { pop, i2, branch, jcond, snap, back, snaps, tagged, s0, i4, C_, strs, sw, info, D0, nowCs, flowTo, m } = mx;

  if (op <= 158 || op === 198 || op === 199) {
    const x = pop();
    const t = pc + i2(at);
    branch(pc, pc + 3, t, jcond(op, x));
    if (t > pc) {
      snap(t);
    } else {
      back(t);
    }
    mx.len = 3;
  } else if (op <= 166) {
    const y1 = pop();
    const x = pop();
    const t = pc + i2(at);
    branch(pc, pc + 3, t, jcond(op, x, y1));
    if (t > pc) {
      snap(t);
    } else {
      back(t);
    }
    mx.len = 3;
  } else if (op === 167) {
    const t = pc + i2(at);
    if (t > pc) {
      snap(t);
      const l = mx.regs.filter((r) => r.c?.k === 'case' && t >= r.until);
      if (l.length) {
        const q = snaps.get(t);
        q[q.length - 1] = tagged(q[q.length - 1], l);
      }
    } else {
      back(t);
    }
    mx.len = 3;
    mx.dead = true;
    mx.term = { g: t };
  } else if (op === 168) {
    // 古いコンパイラーの finally（jsr）。処理の後に戻るため、次の命令も続けて処理する
    const t = pc + i2(at);
    mx.S.push(U);
    if (t > pc) {
      snap(t);
    } else {
      back(t);
    }
    mx.S.pop();
    mx.len = 3;
  } else if (op === 169) {
    mx.len = 2;
    mx.dead = true;
    mx.term = { sw: 1 };
  } else if (op === 170 || op === 171) {
    const sx = pop();
    let q = at;
    while ((q - s0) % 4) {
      q++;
    }
    const lab = new Map();
    const lb = (v, t) => {
      (lab.get(t) || lab.set(t, []).get(t)).push(v);
    };
    const df = pc + i4(q);
    const ts = [df];
    q += 4;
    if (op === 170) {
      const lo = i4(q);
      const hi = i4(q + 4);
      q += 8;
      for (let i = lo; i <= hi; i++) {
        ts.push(pc + i4(q));
        lb(i, pc + i4(q));
        q += 4;
      }
    } else {
      const k = i4(q);
      q += 4;
      for (let i = 0; i < k; i++) {
        ts.push(pc + i4(q + 4));
        lb(i4(q), pc + i4(q + 4));
        q += 8;
      }
    }
    for (const t of new Set(ts)) {
      if (t > pc) {
        snap(t);
      }
    }
    {
      const u = [...new Set(ts)].filter((t) => t > pc).sort((a, b) => a - b);
      const many = [...lab.values()].flat();
      const names =
        sx.e?.en && sx.e.r
          ? C_.get(sx.e.en)
              .fields.filter((z) => z.acc & 0x4000)
              .map((z) => z.n)
          : null;
      const sm = !names && mx.ld?.p === pc && strs.get(mx.ld.j);
      const nm = (v) => (names ? (names[v] ?? v) : sm ? (sm.m[v] ?? v) : v);
      const se = names ? sx.e.r : sm && Object.keys(sm.m).length ? sm.r : sx.e;
      u.forEach((t, i) => {
        const vs = lab.get(t) || [];
        if (sx.e && u.length > 1) {
          sw.push({
            at: t,
            until: u[i + 1] || 0,
            c: {
              k: 'case',
              e: se,
              v: t === df ? null : vs.slice(0, 12).map(nm),
              x:
                t === df
                  ? many
                      .filter((v) => !vs.includes(v))
                      .slice(0, 12)
                      .map(nm)
                  : null,
            },
          });
        }
      });
    }
    mx.len = q - mx.p;
    mx.dead = true;
    mx.term = { sw: 1 };
  } else if (op <= 177) {
    if (op !== 177) {
      const x = pop();
      info.rets.push({ e: x.t === 'Z' || D0.r !== 'Z' ? x.e : x.e, c: nowCs() });
      if (op === 176) {
        flowTo(x, 'R:' + m.id);
      }
    }
    {
      const l = mx.regs.filter((x) => x.c);
      (info.gret ||= []).push(mx.gact);
      info.gcs = info.gret.length === 1 ? l.map((x) => ({ c: x.c })) : null;
    }
    mx.dead = true;
    mx.term = { r: 1 };
  }
}

/** 計算と型の変換の命令を処理する。 */
function stepArith(mx, op, at) {
  const { pop, push, b1, i1 } = mx;

  if (
    op <= 115 &&
    op >= 96 &&
    mx.S[mx.S.length - 1]?.e?.k === 'c' &&
    mx.S[mx.S.length - 2]?.e?.k === 'c' &&
    typeof mx.S[mx.S.length - 1].e.v === 'number' &&
    typeof mx.S[mx.S.length - 2].e.v === 'number' &&
    op % 4 === 0 &&
    op < 108
  ) {
    const y1 = pop().e.v;
    const y0 = pop().e.v;
    push({ t: 'I', e: { k: 'c', v: op === 96 ? y0 + y1 : op === 100 ? y0 - y1 : y0 * y1 } });
  } else if (op <= 115) {
    const y1 = pop();
    const y0 = pop();
    push(
      { t: 'I', e: { k: 'calc', n: ['+', '-', '*', '/', '%'][(op - 96) >> 2], a: [y0.e, y1.e] } },
      (op - 96) % 4 === 1 || (op - 96) % 4 === 3,
    );
  } else if (op <= 119) {
    const y0 = pop();
    push({ e: { k: 'calc', n: '-', a: [y0.e] } }, op === 117 || op === 119);
  } else if (op <= 131) {
    pop();
    pop();
    push(U, op % 2 === 1);
  } else if (op === 132) {
    const j = b1(at);
    const z = mx.L[j]?.e;
    mx.L[j] = {
      t: 'I',
      e:
        z?.k === 'c' && typeof z.v === 'number'
          ? { k: 'c', v: z.v + i1(at + 1) }
          : { k: 'calc', n: '+', a: [z, { k: 'c', v: i1(at + 1) }] },
    };
    mx.len = 3;
  } else if (op <= 147) {
    const y0 = pop();
    push({ t: 'I', e: y0.e }, [133, 135, 138, 140, 141, 143].includes(op));
  } else if (op <= 152) {
    const y1 = pop();
    const y0 = pop();
    push({ t: 'I', e: { k: 'calc', n: 'cmp', a: [y0.e, y1.e] } });
  }
}

/** 定数・変数の読み込みと、変数への保存の命令を処理する。 */
function stepLoad(mx, op, at, pc) {
  const { push, i1, i2, cp, b1, b2, entOf, pop, store, swm, info, nowCs } = mx;

  if (op === 0) {
    /* nop */
  } else if (op === 1) {
    push({ e: { k: 'c', v: null } });
  } else if (op <= 8) {
    push({ t: 'I', e: { k: 'c', v: op - 3 } });
  } else if (op <= 10) {
    push({ t: 'J', e: { k: 'c', v: op - 9 } }, true);
  } else if (op <= 13) {
    push({ t: 'F', e: { k: 'c', v: op - 11 } });
  } else if (op <= 15) {
    push({ t: 'D', e: { k: 'c', v: op - 14 } }, true);
  } else if (op === 16) {
    push({ t: 'I', e: { k: 'c', v: i1(at) } });
    mx.len = 2;
  } else if (op === 17) {
    push({ t: 'I', e: { k: 'c', v: i2(at) } });
    mx.len = 3;
  } else if (op === 18 || op === 19 || op === 20) {
    const q = cp.c[op === 18 ? b1(at) : b2(at)];
    mx.len = op === 18 ? 2 : 3;
    if (q && q.t === 8) {
      push({ t: 'Ljava/lang/String;', K: new Set(['S:' + cp.c[q.a]]), e: { k: 'c', v: cp.c[q.a] } });
    } else if (q && q.t === 7) {
      push({
        t: 'Ljava/lang/Class;',
        K: entOf.has(cp.c[q.a]) ? new Set(['T:' + entOf.get(cp.c[q.a]).t]) : undefined,
        cl: cp.c[q.a],
        e: { k: 'cls', o: cp.c[q.a] },
      });
    } else {
      push({ e: { k: 'c', v: q?.t === 3 ? q.v | 0 : q?.t === 5 ? Number(q.v) : (q?.v ?? null) } }, op === 20);
    }
  } else if (op <= 25) {
    if (op === 21) {
      mx.ld = { p: pc + 2, j: b1(at) };
    }
    push(mx.L[b1(at)], op === 22 || op === 24);
    mx.len = 2;
  } else if (op <= 45) {
    const k = (op - 26) >> 2;
    const i = (op - 26) & 3;
    if (!k) {
      mx.ld = { p: pc + 1, j: i };
    }
    push(mx.L[i], k === 1 || k === 3);
  } else if (op <= 53) {
    const ix = pop();
    const a = pop();
    const ae = { k: 'x', o: 'java/util/List', n: 'get', r: a.e, a: [ix.e] };
    if (op === 47 || op === 49) {
      push({ e: ae }, true);
    } else {
      push(op !== 50 ? { e: ae } : { e: ae, t: a.t && a.t[0] === '[' ? a.t.slice(1) : undefined, K: a.K, V: a.V });
    }
  } else if (op <= 58) {
    const w = op === 55 || op === 57;
    store(b1(at), pop(), w);
    mx.len = 2;
  } else if (op <= 78) {
    const k = (op - 59) >> 2;
    const i = (op - 59) & 3;
    store(i, pop(), k === 1 || k === 3);
  } else if (op <= 86) {
    const x = pop();
    const ix = pop();
    const a = pop();
    if (op === 79 && a.e?.k === 's' && /SwitchMap/.test(a.e.n) && ix.e?.r?.k === 's') {
      (swm.get(a.e.o + '.' + a.e.n) || swm.set(a.e.o + '.' + a.e.n, {}).get(a.e.o + '.' + a.e.n))[x.e?.v] = ix.e.r.n;
    }
    if (a.e?.k === 'arr' && ix.e?.k === 'c' && a.e.a.length < 200) {
      a.e.a.push(x.e);
    } else if (a.e && op !== 84 && op !== 85) {
      info.muts.push({ r: a.e, k: 'add', a: [x.e], l: mx.line, c: nowCs() });
    }
    if (op === 83 && a !== U && (x.K || x.V || x.lam || x.C)) {
      a.K = uni(a.K, x.K);
      a.V = uni(a.V, x.V);
      if (x.C) {
        a.C = [...(a.C || []), ...x.C];
      }
      if (x.pf) {
        a.pf = join(a.pf, x.pf);
      }
      if (x.tb) {
        a.tb = join(a.tb, x.tb);
      }
      a.n = (a.n || 0) + 1;
    }
  }
}

/** スタックの操作の命令を処理する。 */
function stepStack(mx, op) {
  const { popRaw } = mx;

  if (op === 87) {
    popRaw();
  } else if (op === 88) {
    popRaw();
    popRaw();
  } else if (op === 89) {
    const a = popRaw();
    mx.S.push(a, a);
  } else if (op === 90) {
    const a = popRaw();
    const b = popRaw();
    mx.S.push(a, b, a);
  } else if (op === 91) {
    const a = popRaw();
    const b = popRaw();
    const d = popRaw();
    mx.S.push(a, d, b, a);
  } else if (op === 92) {
    const a = popRaw();
    const b = popRaw();
    mx.S.push(b, a, b, a);
  } else if (op === 93) {
    const a = popRaw();
    const b = popRaw();
    const d = popRaw();
    mx.S.push(b, a, d, b, a);
  } else if (op === 94) {
    const a = popRaw();
    const b = popRaw();
    const d = popRaw();
    const e = popRaw();
    mx.S.push(b, a, e, d, b, a);
  } else if (op === 95) {
    const a = popRaw();
    const b = popRaw();
    mx.S.push(a, b);
  }
}

const LEN = (() => {
  const a = new Uint8Array(256).fill(1);
  for (const i of [16, 18, 21, 22, 23, 24, 25, 54, 55, 56, 57, 58, 169, 188]) {
    a[i] = 2;
  }
  for (const i of [
    17,
    19,
    20,
    132,
    ...Array.from({ length: 16 }, (_, k) => 153 + k),
    178,
    179,
    180,
    181,
    182,
    183,
    184,
    187,
    189,
    192,
    193,
    198,
    199,
  ]) {
    a[i] = 3;
  }
  a[185] = a[186] = a[200] = a[201] = 5;
  a[197] = 4;
  return a;
})();
export function oplen(v, p, s) {
  const op = v.getUint8(p);
  if (op === 196) {
    return v.getUint8(p + 1) === 132 ? 6 : 4;
  }
  if (op === 170 || op === 171) {
    let q = p + 1;
    while ((q - s) % 4) {
      q++;
    }
    q += 4;
    if (op === 170) {
      q += 8 + 4 * (v.getInt32(q + 4) - v.getInt32(q) + 1);
    } else {
      q += 4 + 8 * v.getInt32(q);
    }
    return q - p;
  }
  return LEN[op];
}
