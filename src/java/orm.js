// MyBatis・iBATIS・JPA・Hibernate・Spring Data・JDBC の対応付け。
import { kids, ln, parseXml, text, walk } from '../common/xml.js';
import { splitName } from '../sql/names.js';
import { sigTypes } from './classfile.js';

export const S = (o) => (o || '').split('/').pop().replace(/\$/g, '.');
const an = (a) => a.t.split('/').pop().replace(/\$/g, '.');
export const snake = (n) =>
  n
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();

const PERS = /^(javax|jakarta)\/persistence\//;
const DATA = /^org\/springframework\/data\/([\w/]*\/)?repository\/([\w/]*\/)?\w*Repository$/;
const MPLUS =
  /^com\/baomidou\/mybatisplus\/([\w/]*\/)?(BaseMapper|IService|ServiceImpl|IRepository|CrudRepository|AbstractRepository|Model)$|^com\/github\/yulichang\/base\/(MPJBaseMapper|MPJBaseService|MPJBaseServiceImpl)$/;
export const uncap = (s) => (!s ? '' : /^[A-Z]{2}/.test(s) ? s : s[0].toLowerCase() + s.slice(1));

const fieldType = (f) => {
  const t = sigTypes(f.sig || f.d).out[0];
  return t?.a?.length ? t.a[t.a.length - 1].o : t?.o;
};

/** エンティティ・リポジトリ・名前付きクエリを集める。 */
export function prepareOrm(classes, files, ddl, issue) {
  const cx = { classes, files, ddl, issue };
  collectEntities(cx);
  collectHibernateXml(cx);
  resolveFields(cx);
  return collectRepositories(cx);
}

/** エンティティのクラスを集める。 */
function collectEntities(cx) {
  const { classes, files, ddl, issue } = cx;

  const C = new Map(classes.map((c) => [c.name, c]));
  const ent = new Map();
  const bySimple = new Map();
  const named = new Map();
  const repo = new Map();
  const xmls = [];
  for (const f of files) {
    if (/\.xml$/.test(f.path)) {
      const head = f.text.slice(0, 4000);
      if (
        /<(mapper|sqlMap|sqlMapConfig|hibernate-mapping|entity-mappings|beans|web-app|struts-config|struts|module|ui:UiBinder|DataSource|tiles-definitions|decorators|sitemesh|form-validation|persistence|configuration)\b/.test(
          head,
        ) ||
        /\.(hbm|gwt|ui|ds)\.xml$/.test(f.path)
      ) {
        try {
          const r = parseXml(f.text);
          const root = kids(r)[0];
          if (root) {
            xmls.push({ f, root });
          }
        } catch (e) {
          issue('parse', `XML を解析できません: ${e.message}`, { f: f.path });
        }
      }
    }
  }
  const boot =
    classes.some((c) => c.anns.some((a) => /SpringBootApplication$/.test(a.t))) ||
    files.some((f) => /(^|\/)application[^/]*\.(ya?ml|properties)$/.test(f.path));
  const T = ddl.tables;
  const findT = (l, schema) => {
    for (const n of l) {
      if (n) {
        const r = splitName(n);
        const t = T.get(ddl.names.find(r.name, r.schema || schema));
        if (t) {
          return t;
        }
      }
    }
    return null;
  };
  const pick = (t, l) => {
    if (t) {
      for (const n of l) {
        if (n) {
          const c = t.cols.find((x) => x.n.toLowerCase() === n.replace(/["`]/g, '').toLowerCase());
          if (c) {
            return c.n;
          }
        }
      }
    }
    const n = l.find(Boolean);
    return n && n.replace(/["`]/g, '').toLowerCase();
  };
  /** 中間テーブルの名前。スキーマの指定がある場合は、同じ名前のテーブルと区別する。 */
  const nameIn = (x) => (x?.a.name && x.a.schema ? ddl.names.ref(x.a.name, x.a.schema) : x?.a.name);
  const nms = (n) => (boot ? [snake(n), n] : [n, snake(n)]);
  const chain = (c) => {
    const l = [];
    for (let k = c; k; k = C.get(k.sup)) {
      l.push(k);
    }
    return l;
  };
  const A = (x, re) => x.anns.find((a) => PERS.test(a.t) && re.test(an(a)));
  for (const c of classes) {
    const e =
      A(c, /^Entity$/) ||
      c.anns.find((a) => /^org\/springframework\/data\/relational\/core\/mapping\/Table$/.test(a.t)) ||
      c.anns.find((a) => /mybatisplus\/annotation\/TableName$/.test(a.t)) ||
      c.anns.find((a) => /^org\/springframework\/data\/mongodb\/core\/mapping\/Document$/.test(a.t));
    if (!e) {
      continue;
    }
    const up = chain(c)
      .reverse()
      .find((k) => A(k, /^Entity$/) && A(k, /^Inheritance$/));
    const single = up && !/JOINED|TABLE_PER/.test(String(A(up, /^Inheritance$/).a.strategy || ''));
    const src = single ? up : c;
    const mg = /mongodb/.test(e.t);
    const tn =
      (mg && (e.a.collection || e.a.value || uncap(S(c.name).split('.').pop()))) ||
      A(src, /^Table$/)?.a.name ||
      (/Entity$/.test(an(e)) && PERS.test(e.t) ? null : e.a.value) ||
      null;
    const en = (PERS.test(e.t) && e.a.name) || S(c.name).split('.').pop();
    const base = S(src.name).split('.').pop();
    ent.set(c.name, {
      cls: c.name,
      en,
      tn,
      sch: A(src, /^Table$/)?.a.schema || e.a.schema || '',
      cand: tn
        ? [tn, snake(tn)]
        : PERS.test(e.t) && A(src, /^Entity$/)?.a.name
          ? nms(A(src, /^Entity$/).a.name)
          : nms(base),
      props: [],
      file: null,
      np: /^(javax|jakarta)\/persistence\//.test(e.t) ? 0 : 1,
    });
  }
  Object.assign(cx, { C, ent, bySimple, named, repo, xmls, findT, pick, nms, chain, A, nameIn });
}

/** hbm.xml の対応を集める。 */
function collectHibernateXml(cx) {
  const { C, ent, named, xmls, nameIn } = cx;

  // hbm.xml
  for (const { f, root } of xmls) {
    if (ln(root) === 'hibernate-mapping') {
      const pk = root.a.package;
      const full = (n) => {
        const q = (n && !n.includes('.') && pk ? pk + '.' + n : n || '').replace(/\./g, '/');
        if (C.has(q)) {
          return q;
        }
        const i = q.lastIndexOf('/');
        return C.has(q.slice(0, i) + '$' + q.slice(i + 1)) ? q.slice(0, i) + '$' + q.slice(i + 1) : q;
      };
      const cl = (x, sup) => {
        const o = full(x.a.name || x.a['entity-name']);
        const E = {
          cls: o,
          en: x.a['entity-name'] || S(o).split('.').pop(),
          tn: x.a.table || sup?.tn,
          sch: x.a.schema || sup?.sch || root.a.schema || '',
          cand: [x.a.table || sup?.tn || S(o)],
          props: sup ? sup.props.slice() : [],
          hbm: f.path,
          l: x.l,
        };
        ent.set(o, E);
        const colA = (p) => p.a.column || kids(p, 'column')[0]?.a.name;
        const props = (y, pre) => {
          for (const p of kids(y)) {
            const n = ln(p);
            const nm = pre + (p.a.name || '');
            if (/^(id|property|version|timestamp|key-property)$/.test(n) && p.a.name) {
              E.props.push({ p: nm, l: [colA(p), p.a.name], id: n === 'id' || n === 'key-property' ? 1 : 0 });
            } else if (/^(many-to-one|key-many-to-one)$/.test(n) || (n === 'one-to-one' && p.a.name)) {
              E.props.push({
                p: nm,
                l: n === 'one-to-one' ? null : [colA(p), p.a.name],
                to: p.a.class ? full(p.a.class) : cx.fieldOf(o, p.a.name),
                as: 1,
                cas: p.a.cascade,
              });
            } else if (/^(set|list|bag|map|array|idbag)$/.test(n)) {
              const m = kids(p).find((z) => /^(one-to-many|many-to-many|composite-element|element)$/.test(ln(z)));
              E.props.push({
                p: nm,
                l: null,
                to: m?.a.class ? full(m.a.class) : null,
                as: 1,
                many: 1,
                cas: p.a.cascade,
                jt: nameIn({ a: { name: p.a.table, schema: p.a.schema } }),
              });
            } else if (/^(component|composite-id|properties|join|natural-id)$/.test(n)) {
              props(p, /^(component|composite-id)$/.test(n) && p.a.name ? nm + '.' : pre);
            } else if (/^(subclass|joined-subclass|union-subclass)$/.test(n)) {
              cl(p, { ...E, tn: p.a.table || E.tn });
            }
          }
        };
        props(x, '');
      };
      for (const x of kids(root)) {
        if (/^(class|subclass|joined-subclass|union-subclass)$/.test(ln(x))) {
          cl(x, x.a.extends ? ent.get(full(x.a.extends)) : null);
        }
      }
      for (const q of walk(root)) {
        if (/^(query|sql-query)$/.test(ln(q)) && q.a.name) {
          named.set(q.a.name, { q: text(q), nat: ln(q) === 'sql-query' ? 1 : 0, f: f.path, l: q.l });
        }
      }
    }
  }
}

/** エンティティの属性とカラムを対応付ける。 */
function resolveFields(cx) {
  const { classes, C, ent, bySimple, named, findT, pick, nms, chain, A, nameIn, ddl } = cx;
  cx.fieldOf = fieldOf;
  function fieldOf(o, n) {
    for (const k of chain(C.get(o))) {
      const f = k.fields.find((x) => x.n === n);
      if (f) {
        return fieldType(f);
      }
    }
    return null;
  }
  const lost = [];
  for (const E of ent.values()) {
    const t = findT(E.cand, E.sch);
    if (t) {
      E.t = t.name;
    } else {
      const r = splitName(E.cand[0]);
      lost.push([E, { name: r.name.toLowerCase(), schema: r.schema || E.sch }]);
    }
    E.tab = t;
  }
  ddl.names.defineAll(lost.map((x) => x[1])).forEach((key, i) => {
    lost[i][0].t = key;
  });
  for (const E of ent.values()) {
    bySimple.set(E.en, E);
    bySimple.set(E.cls.replace(/[/$]/g, '.'), E);
    if (!bySimple.has(S(E.cls))) {
      bySimple.set(S(E.cls), E);
    }
  }
  for (const E of ent.values()) {
    if (!E.hbm) {
      const c = C.get(E.cls);
      const over = new Map();
      const scan = (k, pre) => {
        for (const x of k.anns) {
          for (const o of an(x) === 'AttributeOverrides'
            ? [].concat(x.a.value)
            : an(x) === 'AttributeOverride'
              ? [x]
              : []) {
            over.set(pre + o.a.name, o.a.column?.a.name);
          }
        }
        for (const f of k.fields) {
          if (f.acc & 0x88) {
            continue;
          }
          const gn = f.n[0].toUpperCase() + f.n.slice(1);
          const g = k.methods.find((m) => (m.n === 'get' + gn || m.n === 'is' + gn) && /^\(\)/.test(m.d));
          const x = { anns: [...f.anns, ...(g?.anns || [])] };
          if (
            A(x, /^Transient$/) ||
            x.anns.some((a) => /annotation\/Transient$/.test(a.t)) ||
            x.anns.some((a) => /TableField$/.test(a.t) && a.a.exist === 0)
          ) {
            continue;
          }
          const col =
            A(x, /^Column$/)?.a.name ||
            x.anns.find((a) => /relational\/core\/mapping\/Column$|annotation\/Table(Field|Id)$/.test(a.t))?.a.value;
          const rel = x.anns.find(
            (a) => PERS.test(a.t) && /^(ManyToOne|OneToOne|OneToMany|ManyToMany|ElementCollection)$/.test(an(a)),
          );
          const doc =
            x.anns
              .map((a) =>
                /\/Comment$/.test(a.t)
                  ? a.a.value
                  : /\/(ApiModelProperty)$/.test(a.t)
                    ? a.a.value
                    : /\/Schema$/.test(a.t)
                      ? a.a.description || a.a.title
                      : null,
              )
              .find(Boolean) || '';
          if (rel) {
            const n = an(rel);
            const mb = rel.a.mappedBy;
            const jc = A(x, /^JoinColumns?$/);
            const jn = jc?.a.name || jc?.a.value?.[0]?.a?.name;
            const own = /ToOne$/.test(n) && !mb && !A(x, /^PrimaryKeyJoinColumn$/);
            E.props.push({
              p: pre + f.n,
              l: own ? [jn, f.n + '_id', snake(f.n) + '_id', f.n] : null,
              to: fieldType(f),
              as: 1,
              many: /ToMany$|Element/.test(n) ? 1 : 0,
              cas: [].concat(rel.a.cascade || []).join(),
              jt: nameIn(A(x, /^JoinTable$/)) || nameIn(A(x, /^CollectionTable$/)),
              jm: n === 'ManyToMany' && !mb,
              doc,
            });
            continue;
          }
          const emb = f.d[0] === 'L' && C.get(f.d.slice(1, -1));
          if (emb && (A(x, /^Embedded(Id)?$/) || A(emb, /^Embeddable$/))) {
            for (const o of x.anns) {
              for (const q of an(o) === 'AttributeOverrides'
                ? [].concat(o.a.value)
                : an(o) === 'AttributeOverride'
                  ? [o]
                  : []) {
                over.set(pre + f.n + '.' + q.a.name, q.a.column?.a.name);
              }
            }
            scan(emb, pre + f.n + '.');
            continue;
          }
          E.props.push({
            p: pre + f.n,
            l: [over.get(pre + f.n) || over.get(f.n) || col, ...(col ? [snake(col)] : []), ...nms(f.n)],
            id: A(x, /^(Id|EmbeddedId)$/) || x.anns.some((a) => /data\/annotation\/Id$|TableId$/.test(a.t)) ? 1 : 0,
            gen: A(x, /^GeneratedValue$/) ? 1 : 0,
            doc,
          });
        }
      };
      for (const k of chain(c).reverse()) {
        if (k === c || A(k, /^(Entity|MappedSuperclass)$/) || k.anns.some((a) => PERS.test(a.t))) {
          scan(k, '');
        }
      }
    }
    const own = !E.tab;
    if (own) {
      E.def = { name: E.t, comment: '', cols: [] };
    }
    E.cols = new Map();
    for (const p of E.props) {
      if (p.l) {
        const n = pick(E.tab, p.l);
        if (!n) {
          continue;
        }
        E.cols.set(p.p, n);
        p.c = n;
        if (own && !E.def.cols.some((x) => x.n === n)) {
          E.def.cols.push({ n, ty: '', c: p.doc || '', pk: p.id ? 1 : undefined });
        }
        if (p.doc && E.tab) {
          const c = E.tab.cols.find((x) => x.n === n);
          if (c && !c.c) {
            c.c = p.doc;
          }
        }
      }
    }
    E.id = E.props.find((p) => p.id)?.c;
    if (own) {
      const d = C.get(E.cls)?.anns.find((a) => /annotations\/(Comment|Table)$/.test(a.t));
      E.def.comment = d?.a.value || d?.a.comment || '';
    }
  }
  for (const c of classes) {
    for (const a of c.anns) {
      for (const q of /^Named(Native)?Quer(y|ies)$/.test(an(a))
        ? [].concat(/ies$/.test(an(a)) ? a.a.value || [] : a)
        : []) {
        named.set(q.a.name, { q: q.a.query, nat: /Native/.test(an(q)) ? 1 : 0, cls: c.name });
      }
    }
  }
}

/** Spring Data のリポジトリを集め、結果をまとめる。 */
function collectRepositories(cx) {
  const { classes, C, ent, bySimple, named, repo, xmls, findT, pick, chain } = cx;

  // Spring Data のリポジトリ
  const ro = (c, g = 0) => {
    if (repo.has(c.name)) {
      return repo.get(c.name);
    }
    if (g > 8) {
      return null;
    }
    const s = sigTypes(c.sig);
    for (const x of s.out) {
      if (DATA.test(x.o) || MPLUS.test(x.o)) {
        const a = x.a[/ServiceImpl$|CrudRepository$/.test(x.o) && MPLUS.test(x.o) ? 1 : 0];
        return { e: a?.o || null, v: a?.v ? s.formal.indexOf(a.v) : -1, mp: MPLUS.test(x.o) };
      }
      const p = C.get(x.o);
      if (p && (p.acc & 0x200 || c.sup === x.o)) {
        const r = ro(p, g + 1);
        if (r) {
          const a = r.v >= 0 ? x.a[r.v] : null;
          return { ...r, e: a?.o || r.e, v: a?.v ? s.formal.indexOf(a.v) : -1 };
        }
      }
    }
    for (const i of c.itf) {
      if (DATA.test(i)) {
        return { e: null, v: -1 };
      }
    }
    const rd = c.anns.find((a) => /RepositoryDefinition$/.test(a.t));
    return rd ? { e: String(rd.a.domainClass || '').replace(/^L|;$/g, ''), v: -1 } : null;
  };
  for (const c of classes) {
    if (c.acc & 0x200) {
      const r = ro(c);
      if (r) {
        repo.set(c.name, r);
      }
    } else if (C.has(c.sup) || MPLUS.test(c.sup) || c.itf.some((i) => C.has(i) || MPLUS.test(i))) {
      const r = ro(c);
      if (r?.mp) {
        repo.set(c.name, r);
      }
    }
  }
  return { C, ent, bySimple, named, repo, xmls, pick, findT, chain };
}
