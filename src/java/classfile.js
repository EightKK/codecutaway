// .class ファイルの読み取りと、メソッド内のデータの流れの解析。

const dec = new TextDecoder();
export function parseClass(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0) !== 0xcafebabe) {
    throw new Error('class ファイルではない');
  }
  let p = 8;
  const u1 = () => v.getUint8(p++);
  const u2 = () => {
    const x = v.getUint16(p);
    p += 2;
    return x;
  };
  const u4 = () => {
    const x = v.getUint32(p);
    p += 4;
    return x;
  };
  const n = u2();
  const c = new Array(n);
  for (let i = 1; i < n; i++) {
    const t = u1();
    if (t === 1) {
      const l = u2();
      c[i] = dec.decode(bytes.subarray(p, p + l));
      p += l;
    } else if (t === 3) {
      c[i] = { t, v: u4() };
    } else if (t === 4) {
      c[i] = { t, v: v.getFloat32(p) };
      p += 4;
    } else if (t === 5 || t === 6) {
      c[i] = { t, v: t === 5 ? Number(v.getBigInt64(p)) : v.getFloat64(p) };
      p += 8;
      i++;
    } else if (t === 7 || t === 8 || t === 16 || t === 19 || t === 20) {
      c[i] = { t, a: u2() };
    } else if (t === 15) {
      c[i] = { t, k: u1(), a: u2() };
    } else {
      c[i] = { t, a: u2(), b: u2() };
    }
  }
  const cls = (i) => (i ? c[c[i].a] : null);
  const cp = {
    c,
    cls,
    ref: (i) => {
      const nt = c[c[i].b];
      return { o: cls(c[i].a), n: c[nt.a], d: c[nt.b] };
    },
    nt: (i) => ({ n: c[c[i].a], d: c[c[i].b] }),
  };
  // 型を表す文字列（記述子と総称型）。文字列の定数は含めない
  const types = new Set();
  const type = (x) => {
    types.add(x);
    return x;
  };
  const elem = () => {
    const t = String.fromCharCode(u1());
    if (t === 'e') {
      type(c[u2()]);
      return c[u2()];
    }
    if (t === 'c') {
      return type(c[u2()]);
    }
    if (t === '@') {
      return anno();
    }
    if (t === '[') {
      const k = u2();
      const r = [];
      for (let i = 0; i < k; i++) {
        r.push(elem());
      }
      return r;
    }
    const x = c[u2()];
    return x && typeof x === 'object' ? x.v : x;
  };
  const anno = () => {
    const t = type(c[u2()]).slice(1, -1);
    const k = u2();
    const a = {};
    for (let i = 0; i < k; i++) {
      const q = c[u2()];
      a[q] = elem();
    }
    return { t, a };
  };
  const acc = u2();
  const name = cls(u2());
  const sup = cls(u2());
  const itf = [];
  for (let k = u2(); k--;) {
    itf.push(cls(u2()));
  }
  const out = { name, sup, itf, acc, cp, anns: [], types, boots: [], src: null, fields: [], methods: [] };
  /** 型に付けたアノテーションの、対象の位置を読み飛ばす。 */
  const skipTarget = () => {
    const skip = (n) => {
      p += n;
    };
    const t = u1();
    if (t === 0x40 || t === 0x41) {
      skip(u2() * 6);
    } else if (t < 0x02 || t === 0x16) {
      skip(1);
    } else if (t >= 0x47) {
      skip(3);
    } else if (t < 0x13 || t > 0x15) {
      skip(2);
    }
    skip(u1() * 2);
  };
  const attrs = (m) => {
    for (let k = u2(); k--;) {
      const a = c[u2()];
      const len = u4();
      const end = p + len;
      if (a === 'RuntimeVisibleAnnotations' || a === 'RuntimeInvisibleAnnotations') {
        for (let q = u2(); q--;) {
          m.anns.push(anno());
        }
      } else if (a === 'RuntimeVisibleParameterAnnotations') {
        m.pa = [];
        for (let q = u1(); q--;) {
          const l = [];
          for (let z = u2(); z--;) {
            l.push(anno());
          }
          m.pa.push(l);
        }
      } else if (a === 'RuntimeInvisibleParameterAnnotations') {
        for (let q = u1(); q--;) {
          for (let z = u2(); z--;) {
            anno();
          }
        }
      } else if (/^Runtime(In)?visibleTypeAnnotations$/i.test(a)) {
        for (let q = u2(); q--;) {
          skipTarget();
          anno();
        }
      } else if (a === 'AnnotationDefault') {
        elem();
      } else if (a === 'Record') {
        for (let q = u2(); q--;) {
          u2();
          type(c[u2()]);
          attrs({ anns: [], lines: [] });
        }
      } else if (a === 'SourceFile') {
        out.src = c[u2()];
      } else if (a === 'BootstrapMethods') {
        for (let q = u2(); q--;) {
          const h = u2();
          const as = [];
          for (let z = u2(); z--;) {
            as.push(u2());
          }
          out.boots.push({ h, as });
        }
      } else if (a === 'LineNumberTable') {
        for (let q = u2(); q--;) {
          const s = u2();
          const l = u2();
          m.lines.push([s, l]);
        }
      } else if (a === 'MethodParameters') {
        m.pn = [];
        for (let q = u1(); q--;) {
          m.pn.push(c[u2()] || '');
          u2();
        }
      } else if (a === 'LocalVariableTable') {
        m.lv = m.lv || [];
        for (let q = u2(); q--;) {
          const s = u2();
          u2();
          const nm = c[u2()];
          type(c[u2()]);
          m.lv.push([s, nm, u2()]);
        }
      } else if (a === 'LocalVariableTypeTable') {
        for (let q = u2(); q--;) {
          p += 6;
          type(c[u2()]);
          p += 2;
        }
      } else if (a === 'Signature') {
        m.sig = type(c[u2()]);
      } else if (a === 'Code') {
        u2();
        m.maxl = u2();
        const cl = u4();
        m.code = [p, p + cl];
        p += cl;
        m.exc = [];
        m.tr = [];
        for (let q = u2(); q--;) {
          const a = u2();
          const b = u2();
          const h = u2();
          u2();
          m.exc.push(h);
          if (h > a) {
            m.tr.push([a, b, h]);
          }
        }
        attrs(m);
      }
      p = end;
    }
  };
  for (let k = u2(); k--;) {
    const f = { acc: u2(), n: c[u2()], d: type(c[u2()]), anns: [], lines: [] };
    attrs(f);
    out.fields.push(f);
  }
  for (let k = u2(); k--;) {
    const m = { acc: u2(), n: c[u2()], d: type(c[u2()]), anns: [], lines: [], o: name };
    attrs(m);
    m.id = name + '.' + m.n + m.d;
    out.methods.push(m);
  }
  attrs(out);
  // 呼び出すメソッドと、使用するフィールドの型
  for (const x of c) {
    if (x?.t === 12) {
      type(c[x.b]);
    } else if (x?.t === 16) {
      type(c[x.a]);
    }
  }
  out.view = v;
  return out;
}

const descCache = new Map();
export function parseDesc(d) {
  let r = descCache.get(d);
  if (r) {
    return r;
  }
  const a = [];
  let i = 1;
  const one = () => {
    const s = i;
    while (d[i] === '[') {
      i++;
    }
    if (d[i] === 'L') {
      i = d.indexOf(';', i);
    }
    i++;
    return d.slice(s, i);
  };
  while (d[i] !== ')') {
    a.push(one());
  }
  i++;
  r = { a, r: d.slice(i) };
  descCache.set(d, r);
  return r;
}

/** 総称型の引数。例: Lx/Repo<Lcom/Owner;Ljava/lang/Long;>; */
export function sigTypes(sig) {
  let i = 0;
  const out = [];
  const formal = [];
  if (!sig) {
    return { formal, out };
  }
  const type = () => {
    while (sig[i] === '[') {
      i++;
    }
    if (sig[i] === 'T') {
      const e = sig.indexOf(';', i);
      const n = sig.slice(i + 1, e);
      i = e + 1;
      return { v: n };
    }
    if (sig[i] !== 'L') {
      i++;
      return { o: sig[i - 1] };
    }
    let n = '';
    i++;
    const a = [];
    while (sig[i] !== ';' && i < sig.length) {
      if (sig[i] === '<') {
        i++;
        while (sig[i] !== '>') {
          if ('*+-'.includes(sig[i])) {
            const w = sig[i++];
            if (w === '*') {
              a.push({ o: '*' });
              continue;
            }
          }
          a.push(type());
        }
        i++;
      } else {
        n += sig[i++] === '.' ? '$' : sig[i - 1];
      }
    }
    i++;
    return { o: n, a };
  };
  if (sig[0] === '<') {
    i = 1;
    while (sig[i] !== '>') {
      const e = sig.indexOf(':', i);
      formal.push(sig.slice(i, e));
      i = e;
      while (sig[i] === ':') {
        i++;
        if (sig[i] !== ':') {
          type();
        }
      }
    }
    i++;
  }
  if (sig[i] === '(') {
    return { formal, out };
  }
  while (i < sig.length) {
    out.push(type());
  }
  return { formal, out };
}
