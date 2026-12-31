// GWT・SmartGWT の部品を、画面の再現に使用する要素の木に変換する。形式は src/front/screen/index.js の結果と同じ。
import { htmlKids } from './gwt-uibinder.js';
import { isInput, kindOf } from './gwt-widgets.js';

const MAX = 5000;
const sizeOf = (st) =>
  Object.entries(st || {})
    .filter(([, v]) => v !== undefined && v !== '' && v !== '*')
    .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}:${v}`)
    .join(';');
const plain = (t) =>
  typeof t === 'string'
    ? t
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
const one = (t) => (t === undefined || t === '' ? [] : t.x ? t.x : [t]);
const SCROLL = { overflow: 'auto' };

export class Tree {
  constructor(run) {
    this.run = run;
    this.env = run.env;
    this.count = 0;
    this.stat = { in: 0, tb: 0, bt: 0, out: 0 };
    this.on = new Set();
  }

  /** 部品の一覧（位置と条件の情報を含む）を、要素の一覧にする。 */
  list(l, fn = (k, n) => n) {
    // イベントの処理の後に表示する内容は、最初の内容と切り替えて表示する
    const alt = l.filter((k) => k.evt);
    let g = null;
    if (alt.length) {
      const first = alt[0].v.kids ? alt[0].v : null;
      const key = `evt:${first?.no ?? alt[0].l}`;
      const some = l.some((k) => !k.evt && k.one) || alt.some((k) => k.one);
      g = (k) =>
        some
          ? k.evt
            ? this.run.chain({ key, t: `${k.evt}の操作後`, f: first?.f, l: first?.l, d: 0 })
            : this.run.chain({ key, t: '最初の表示', f: first?.f, l: first?.l, i: 0 })
          : k.evt &&
            this.run.chain({ key: `${key}:${k.evt}`, t: `${k.evt}の操作後`, f: first?.f, l: k.l || first?.l, d: -1 });
      if (some) {
        this.run.chain({ key, t: '最初の表示', f: first?.f, l: first?.l, i: 0 });
      }
    }
    return l.flatMap((k) => {
      const n = fn(k, this.node(k.v, k));
      const w = [...(g ? [g(k)].filter(Boolean) : []), ...(k.w || []).map((c) => this.run.chain(c))];
      const r = k.r ? n.map((x) => (x.n ? { ...x, r: 1 } : x)) : n;
      return w.length ? this.when(r, w) : r;
    });
  }
  when(l, w) {
    return l.map((n) => {
      const e = typeof n === 'string' || !n.n ? { n: 'template', k: [n] } : n;
      return { ...e, w: [...w, ...(e.w || [])] };
    });
  }

  el(n, o, c, k = [], more = {}) {
    this.count++;
    const cls = [...(o?.own ? [] : [].concat(c || [])), ...(o?.c || [])].filter(Boolean).join(' ');
    const s = [sizeOf(o?.st), o?.css, sizeOf(more.st)].filter(Boolean).join(';');
    const a = { ...(o?.a || {}), ...(o?.p?.id ? { id: o.p.id } : {}), ...(more.a || {}) };
    const title = o?.p?.title;
    if (title && !o.sg) {
      a.title = title;
    }
    const e = {
      n,
      l: o?.l || 1,
      f: o?.f || 0,
      ...(cls ? { c: cls } : {}),
      ...(s ? { s } : {}),
      ...(Object.keys(a).length ? { a } : {}),
      ...(k.length ? { k } : {}),
    };
    const v = o && more.ev !== false ? this.events(o) : [];
    if (v.length) {
      e.v = v;
    }
    return e;
  }
  /** 位置や見た目だけの要素。 */
  box(o, c, k, st, n = 'div') {
    this.count++;
    // セルの中の表も配置の対象にするため、横の位置は align 属性で指定する
    const { 'text-align': al, ...rest } = n === 'td' ? st || {} : { ...st, 'text-align': undefined };
    const s = sizeOf(n === 'td' ? rest : st);
    return {
      n,
      l: o.l,
      f: o.f,
      ...(c ? { c } : {}),
      ...(s ? { s } : {}),
      ...(al ? { a: { align: al } } : {}),
      ...(k?.length ? { k } : {}),
    };
  }
  events(o) {
    return [...new Set([...o.ev, ...o.hs.map((h) => h.ev)].filter(Boolean))];
  }
  text(o, t = o.p.text) {
    if (t === undefined || t === '') {
      return [];
    }
    if (o.p.html && (typeof t !== 'string' || /[<&]/.test(t))) {
      return this.list(htmlKids(this.run, t, o));
    }
    return one(t);
  }

  node(o, k0) {
    if (o.txt !== undefined) {
      if (typeof o.txt !== 'string') {
        this.stat.out++;
      }
      return o.html ? this.list(htmlKids(this.run, o.txt, { f: 0, l: k0?.l || 1 })) : one(o.txt);
    }
    if (o.slot) {
      this.count++;
      return [{ n: 'span', l: k0?.l || 1, f: 0, c: 'gw-slot', k: [`${o.slot}（呼び出し元で指定する部品）`] }];
    }
    if (o.sep) {
      return [{ n: 'span', l: 1, f: 0, c: `gw-sep gw-${o.sep}` }];
    }
    if (!o.kids || this.on.has(o)) {
      return [];
    }
    if (this.count > MAX || this.run.chains.length > 1500) {
      this.over = true;
      return [];
    }
    this.on.add(o);
    const k = kindOf(o);
    let out = (this[`$${k}`] || this.$panel).call(this, o, k);
    this.on.delete(o);
    out = Array.isArray(out) ? out : [out];
    if (o.p.hidden) {
      out = this.when(out, [
        this.run.chain({ key: `hid:${o.no}`, t: '表示する（最初は非表示）', f: o.f, l: o.l, d: -1 }),
      ]);
    }
    return out;
  }
  kids(o) {
    return this.list(o.kids);
  }
  cls(o) {
    return o.sg ? `sg-${o.lib}` : /^com\/google\/gwt\//.test(o.pkg) ? `gwt-${o.lib}` : '';
  }

  // ---------- 配置 ----------

  $panel(o) {
    const st = o.p.abs ? { position: 'relative', ...(o.st.height ? {} : { 'min-height': '320px' }) } : {};
    const n = /^(FormPanel|Form)$/.test(o.lib) ? 'form' : /^(InlineHTMLPanel)$/.test(o.lib) ? 'span' : 'div';
    const c =
      /^(FlowPanel|HTMLPanel|SimplePanel|AbsolutePanel|LayoutPanel|RootPanel|RootLayoutPanel|Composite|ResizeComposite|FormPanel|FocusPanel|DeckPanel|DeckLayoutPanel|ComplexPanel|Widget|Canvas)$/.test(
        o.lib,
      )
        ? ''
        : this.cls(o);
    const scroll = /^Scroll/.test(o.lib) && o.st.height ? SCROLL : {};
    const deck = /^Deck/.test(o.lib);
    const l = this.list(o.kids, (k, x) => (k.st ? [this.box(o, 'gw-pos', x, k.st)] : x));
    if (o.lib === 'Composite' || o.lib === 'ResizeComposite') {
      // Composite は、中の部品だけを表示する
      const x = l.length === 1 && l[0].n ? l[0] : null;
      if (x) {
        x.c = [x.c, ...o.c].filter(Boolean).join(' ');
        const v = this.events(o);
        if (v.length) {
          x.v = [...new Set([...(x.v || []), ...v])];
        }
        return l;
      }
    }
    if (deck && o.kids.length > 1) {
      return this.el(n, o, c, this.pick(o, l, '表示する内容'));
    }
    const head = o.p.text ? [this.box(o, 'gw-head', this.text(o))] : [];
    return this.el(n, o, c, [...head, ...l], { st: { ...st, ...scroll } });
  }
  /** 複数の内容のうち、1つだけを表示する。 */
  pick(o, l, t, names = []) {
    const d = typeof o.p.sel === 'number' ? o.p.sel : 0;
    return l.map((x, i) => {
      const w = this.run.chain({
        key: `pick:${o.no}`,
        t: `${t} ${plain(names[i]) ? `「${plain(names[i])}」` : i + 1}`,
        i,
        d,
        f: o.f,
        l: o.l,
        sel: 1,
      });
      return this.when([x], [w])[0];
    });
  }
  $raw(o) {
    return this.el(o.raw || 'div', o, '', this.kids(o));
  }
  $vbox(o) {
    if (o.sg || !/^VerticalPanel$/.test(o.lib)) {
      return this.flex(o, 'column');
    }
    const st = o.p.align ? { 'text-align': o.p.align } : {};
    const rows = this.list(o.kids, (k, x) => [
      this.box(o, '', [this.box(o, '', x, { ...st, ...k.st }, 'td')], null, 'tr'),
    ]);
    return this.el('table', o, 'gwt-VerticalPanel', [this.box(o, '', rows, null, 'tbody')], {
      a: { cellspacing: String(o.p.gap || 0), cellpadding: '0' },
    });
  }
  $hbox(o) {
    if (o.sg || !/^HorizontalPanel$/.test(o.lib)) {
      return this.flex(o, 'row');
    }
    const st = o.p.valign ? { 'vertical-align': o.p.valign } : {};
    const cells = this.list(o.kids, (k, x) => [this.box(o, '', x, { ...st, ...k.st }, 'td')]);
    return this.el(
      'table',
      o,
      'gwt-HorizontalPanel',
      [this.box(o, '', [this.box(o, '', cells, null, 'tr')], null, 'tbody')],
      { a: { cellspacing: String(o.p.gap || 0), cellpadding: '0' } },
    );
  }
  flex(o, dir) {
    const base = o.sg ? `sg-${o.lib} sg-${dir}` : `gw-${dir}`;
    const st = {
      ...(o.p.gap ? { gap: `${o.p.gap}px` } : {}),
      ...(o.p.space ? { padding: `${o.p.space}px` } : {}),
      ...(o.p.align && dir === 'row'
        ? { 'justify-content': { left: 'flex-start', right: 'flex-end' }[o.p.align] || 'center' }
        : {}),
    };
    const l = this.list(o.kids, (k, x) => {
      const z = k.v.st?.[dir === 'row' ? 'width' : 'height'];
      return z === '*' || z === '100%' ? x.map((y) => (y.n ? { ...y, s: `${y.s || ''};flex:1 1 0` } : y)) : x;
    });
    const head = o.p.text && !o.sg ? [this.box(o, 'gw-head', this.text(o))] : [];
    return this.el('div', o, base, [...head, ...l], { st });
  }
  $spacer(o) {
    return this.el('span', o, /Separator|Resizer/.test(o.lib) ? 'gw-sep gw-line' : 'gw-sep gw-space');
  }
  /** 上下左右に配置するパネル。追加した順に、残りの領域を分割する。 */
  $dock(o) {
    const l = o.kids.filter((k) => k.at !== 'center' && k.at !== 'header');
    const mid = o.kids.filter((k) => !l.includes(k));
    const unit = 'px';
    let rest = [this.box(o, 'gw-center', this.list(mid))];
    for (const k of l.reverse()) {
      const v = /^(north|south)$/.test(k.at);
      const x = this.box(
        o,
        `gw-${k.at}`,
        this.list([k]),
        k.size ? { [v ? 'height' : 'width']: `${k.size}${unit}` } : {},
      );
      const g = this.box(o, 'gw-center', rest);
      const w = rest.length === 1 ? rest[0] : g;
      rest = [this.box(o, v ? 'gw-dock gw-column' : 'gw-dock gw-row', /^(north|west)$/.test(k.at) ? [x, w] : [w, x])];
    }
    return this.el('div', o, this.cls(o), rest);
  }
  $caption(o) {
    const t = o.kids.filter((k) => k.at === 'header');
    const h = t.length ? this.list(t) : this.text(o);
    return this.el('fieldset', o, this.cls(o), [
      ...(h.length ? [this.box(o, '', h, null, 'legend')] : []),
      ...this.list(o.kids.filter((k) => k.at !== 'header')),
    ]);
  }
  $disclosure(o) {
    const w = this.run.chain({ key: `open:${o.no}`, t: '開いた状態', f: o.f, l: o.l, d: o.p.open ? 0 : -1 });
    const hd = o.kids.filter((k) => k.at === 'header');
    const h = this.box(o, 'gw-disc header', [
      ...(hd.length ? this.list(hd) : [this.box(o, 'gw-tri', [], null, 'span'), ...this.text(o)]),
    ]);
    h.sw = w;
    return this.el('div', o, this.cls(o), [
      h,
      ...this.when([this.box(o, 'content', this.list(o.kids.filter((k) => k.at !== 'header')))], [w]),
    ]);
  }

  // ---------- タブなど ----------

  tabParts(o) {
    return o.kids
      .filter((k) => k.v.kids || k.v.txt !== undefined)
      .map((k) => {
        const t = kindOf(k.v) === 'tab' || (kindOf(k.v) === 'section' && o.kids.length);
        const hd = k.hd ?? (t || k.v.lib === 'ContentPanel' ? k.v.p.text : undefined);
        return {
          k,
          t: hd,
          hd: k.hdw ? this.node(k.hdw) : one(hd),
          body: t ? k.v.kids : k.v.txt !== undefined ? [] : [k],
        };
      });
  }
  $tabs(o) {
    const l = this.tabParts(o);
    if (!l.length) {
      return this.el('div', o, this.cls(o));
    }
    const names = l.map((x) => plain(x.t));
    const bar = [];
    const body = [];
    const cls = o.sg ? 'sg-tab' : 'gwt-TabBarItem';
    l.forEach((x, i) => {
      const [w] = this.pick(
        o,
        l.map(() => ''),
        'タブ',
        names,
      )[i].w;
      const tab = (on) => {
        const b = this.box(o, `${cls}${on ? ` ${cls}-selected` : ''}`, x.hd.length ? x.hd : [`タブ ${i + 1}`]);
        b.sw = w;
        return b;
      };
      bar.push(this.when([tab(true)], [w])[0], { ...tab(false), w: [[w[0], w[1], 1]] });
      const wrap = x.k.w?.length ? x.k.w.map((c) => this.run.chain(c)) : [];
      body.push(
        ...this.when([this.box(o, 'gw-tabbody', this.list(x.body.map((z) => ({ ...z, w: [] }))))], [w, ...wrap]),
      );
    });
    return this.el('div', o, this.cls(o), [
      this.box(o, o.sg ? 'sg-tabbar' : 'gwt-TabBar', bar),
      this.box(o, o.sg ? 'sg-tabpane' : 'gwt-TabPanelBottom', body),
    ]);
  }
  $tab(o) {
    return this.el('div', o, 'gw-tabbody', this.kids(o));
  }
  $stack(o) {
    const l = this.tabParts(o);
    const names = l.map((x) => plain(x.t));
    const out = l.flatMap((x, i) => {
      const h = this.box(o, o.sg ? 'sg-section' : 'gwt-StackPanelItem', x.hd);
      const b = this.box(o, 'gw-stackbody', this.list(x.body));
      if (o.sg) {
        return [h, b];
      }
      const [w] = this.pick(
        o,
        l.map(() => ''),
        '項目',
        names,
      )[i].w;
      h.sw = w;
      return [h, ...this.when([b], [w])];
    });
    return this.el('div', o, this.cls(o), out);
  }
  $section(o) {
    return this.el('div', o, '', [this.box(o, 'sg-section', this.text(o)), ...this.kids(o)]);
  }
  $menubar(o) {
    const sub = o.up && /^(menuitem|menubar|button)$/.test(kindOf(o.up));
    return this.el(
      'div',
      o,
      `${this.cls(o)} ${sub || (o.sg && o.lib === 'Menu') ? 'gw-menu' : 'gw-menubar'}`,
      this.kids(o),
    );
  }
  $menuitem(o) {
    const sub = o.kids;
    const e = this.el('div', o, 'gwt-MenuItem', this.text(o));
    if (!sub.length) {
      return e;
    }
    const w = this.run.chain({
      key: `menu:${o.no}`,
      t: `メニュー「${plain(o.p.text)}」を開いた状態`,
      f: o.f,
      l: o.l,
      d: -1,
    });
    e.sw = w;
    return this.box(o, 'gw-menubox', [e, ...this.when([this.box(o, 'gw-pop', this.list(sub))], [w])]);
  }
  $tree(o) {
    return this.el('div', o, this.cls(o), this.kids(o));
  }
  $treeitem(o) {
    const t = this.text(o);
    return this.el('div', o, 'gw-treeitem', [...(t.length ? [this.box(o, 'gwt-TreeItem', t)] : []), ...this.kids(o)]);
  }
  /** ダイアログ・ウィンドウ。 */
  $popup(o) {
    const hd = o.kids.filter((k) => k.at === 'header');
    const h = hd.length ? this.list(hd) : this.text(o);
    const bare = /^(Decorated)?Popup/.test(o.lib);
    return this.el('div', o, o.sg ? 'sg-Window' : `gw-dialog ${this.cls(o)}`, [
      ...(h.length || !bare ? [this.box(o, o.sg ? 'sg-wintitle' : 'Caption', h)] : []),
      this.box(o, 'gw-dialogbody', this.list(o.kids.filter((k) => k.at !== 'header'))),
    ]);
  }

  // ---------- 表 ----------

  $table(o) {
    const no = (r) => (typeof r === 'number' ? r : 1e6);
    const rows = [...(o.rows || [])].sort((a, b) => no(a[0]) - no(b[0]));
    this.stat.tb += rows.length > 1 && rows.some(([, r]) => r.r) ? 1 : 0;
    const wide = Math.max(
      0,
      ...rows.map(([, r]) => Math.max(-1, ...[...r.cells.keys()].filter((c) => typeof c === 'number')) + 1),
    );
    const size = Math.max(wide, o.p.size?.[1] || 0);
    const tr = rows.map(([, r]) => {
      const cells = [...r.cells].sort((a, b) => no(a[0]) - no(b[0]));
      const by = new Map(cells);
      const td = [];
      const nums = cells.filter(([c]) => typeof c === 'number');
      const last = nums.length ? nums.at(-1)[0] : -1;
      const skip = cells.some(([, c]) => c.cs);
      for (let i = 0; i <= (skip ? last : Math.max(last, size - 1)) && i < 60; i++) {
        td.push(by.get(i) || null);
      }
      cells.filter(([c]) => typeof c !== 'number').forEach(([, c]) => td.push(c));
      const e = this.box(
        o,
        r.c.join(' '),
        td.map((c, i) => {
          const d = this.box(
            o,
            c?.c.join(' '),
            c ? this.list(c.kids) : [],
            { ...(rows[0][1] === r && o.cols?.[i] ? { width: o.cols[i] } : {}), ...c?.st },
            'td',
          );
          if (c?.cs || c?.rs) {
            d.a = { ...d.a, ...(c.cs ? { colspan: String(c.cs) } : {}), ...(c.rs ? { rowspan: String(c.rs) } : {}) };
          }
          return d;
        }),
        null,
        'tr',
      );
      return r.r ? { ...e, r: 1 } : e;
    });
    return this.el('table', o, '', [this.box(o, '', tr, null, 'tbody')], {
      a: {
        ...(o.p.border ? { border: String(o.p.border) } : {}),
        ...(o.p.gap !== undefined ? { cellspacing: String(o.p.gap) } : {}),
        ...(o.p.pad !== undefined ? { cellpadding: String(o.p.pad) } : {}),
      },
    });
  }

  /** 一覧の部品。列の見出しと、見本の1行を表示する。 */
  $grid(o) {
    this.stat.tb++;
    const src = this.env.sourceOf(this.run, o);
    let cols = o.kids.filter((k) => k.v.kids);
    if (!cols.length && src?.fields) {
      cols = src.fields
        .filter((f) => !f.hidden)
        .map((f) => ({
          v: {
            ...o,
            no: `${o.no}:${f.name}`,
            kids: [],
            p: { name: f.name, text: f.title },
            st: {},
            c: [],
            hs: [],
            ev: [],
            ds: 1,
          },
        }));
    }
    const base = /^(DetailViewer)$/.test(o.lib);
    const head = [];
    const row = [];
    for (const k of cols) {
      const c = k.v;
      const f = src?.fields?.find((x) => x.name === c.p.name);
      const t = (k.hd || c.p.text) ?? f?.title ?? c.p.name ?? '';
      const w = [...(k.w || []).map((x) => this.run.chain(x))];
      const st = {
        ...(c.st.width && c.st.width !== '*' ? { width: c.st.width } : {}),
        ...(c.p.align ? { 'text-align': c.p.align } : {}),
      };
      const cell = this.columnCell(o, k, src);
      const [h, d] = [
        this.box(c, '', this.text({ ...c, p: { ...c.p, text: t, html: 1 } }), st, 'th'),
        this.box(c, '', cell, st, 'td'),
      ];
      const hid = c.p.hidden
        ? [this.run.chain({ key: `hid:${c.no}`, t: '表示する（最初は非表示）', f: c.f, l: c.l, d: -1 })]
        : [];
      const cond = [...w, ...hid];
      head.push(cond.length ? { ...h, w: cond } : h);
      row.push(cond.length ? { ...d, w: cond } : d);
    }
    if (!cols.length) {
      return this.el('div', o, `${this.cls(o)} gw-grid`, ['一覧']);
    }
    const g = (n, l, r) => this.box(o, '', l, null, n) && { ...this.box(o, '', l, null, n), ...(r ? { r: 1 } : {}) };
    const t = base
      ? head.map((h, i) => g('tr', [h, row[i]]))
      : [g('thead', [g('tr', head)]), g('tbody', [g('tr', row, 1)])];
    const e = this.el('div', o, `${this.cls(o)} gw-grid`, [{ ...this.box(o, '', t, null, 'table') }]);
    return e;
  }
  columnCell(o, k, src) {
    const c = k.v;
    const { run, env } = this;
    const lib = c.p.cell?.lib || '';
    let v;
    const m = c.cls && env.methodOf(c.cls, /^getValue$/);
    const data = src?.d ? { d: src.d } : null;
    if (m) {
      run.mode = 'main';
      const x = run.call(m.id, c, [data ?? undefined]);
      v = run.text(x);
      if (v === '') {
        const f = env.J.infos
          .get(m.id)
          ?.rets.map((r) => run.nameOf(r.e))
          .find(Boolean);
        v = f ? run.origin({ k: 'other', p: [], t: f }) : '';
      }
    } else if (c.p.vp?.prop) {
      v = data ? run.text(run.prop(data, c.p.vp.prop)) : run.origin({ k: 'other', p: [], t: c.p.vp.prop });
    } else if (c.p.name) {
      v = data ? run.text(run.prop(data, c.p.name)) : run.origin({ k: 'other', p: [], t: c.p.name });
    }
    if (typeof v !== 'string') {
      this.stat.out++;
    }
    const l = one(v);
    if (/^(Button|Action|ClickableText)\w*Cell$/.test(lib)) {
      return [{ ...this.el('button', c, 'gwt-Button', l.length ? l : ['操作']) }];
    }
    const edit = o.p.edit && c.p.edit !== false;
    const ty = c.p.type || '';
    if (/^(CheckboxCell)$/.test(lib) || /BOOLEAN/.test(ty)) {
      const e = this.box(c, '', [], null, 'input');
      e.a = { type: 'checkbox', ...(l.length ? { value: v } : {}) };
      e.i = { t: plain(k.hd || c.p.text), m: [c.key, `#${c.p.name}`].filter(Boolean) };
      return [e];
    }
    if (/^(EditText|TextInput|Selection|DatePicker)\w*Cell$/.test(lib) || edit) {
      this.stat.in++;
      const e = this.box(c, 'gw-edit', [], null, 'input');
      e.a = { type: 'text', value: v };
      e.i = { t: plain(k.hd || c.p.text), m: [c.key, c.p.name && `#${c.p.name}`].filter(Boolean) };
      return [e];
    }
    return l;
  }
  $pager(o) {
    return this.el('div', o, 'gw-pager', ['◀ 1-10 ▶']);
  }

  // ---------- 入力 ----------

  /** SmartGWT のフォーム。項目名と入力欄を、列の数に合わせて配置する。 */
  $form(o) {
    const src = this.env.sourceOf(this.run, o);
    let l = o.kids.filter((k) => k.v.kids);
    if (!l.length && src?.fields) {
      l = src.fields.filter((f) => !f.hidden).map((f) => ({ v: this.auto(o, f) }));
    }
    const n = +(o.p.numCols || 2);
    const top = /TOP/i.test(String(o.p.titleOrientation || ''));
    const rows = [[]];
    let at = 0;
    const next = () => {
      if (rows.at(-1).length) {
        rows.push([]);
      }
      at = 0;
    };
    for (const k of l) {
      const f = k.v;
      const kd = kindOf(f);
      if (kd === 'hidden') {
        continue;
      }
      const meta = src?.fields?.find((x) => x.name === f.p.name);
      if (meta) {
        f.p.text ??= meta.title;
        f.p.maxlength ??= meta.length;
        f.p.required ??= meta.required;
        f.p.options ??= meta.options;
        if (/^(TextItem|FormItem)$/.test(f.lib) && kd !== 'select' && !f.up?.auto) {
          f.p.vtype ??= meta.type;
        }
      }
      if (src?.d && f.p.value === undefined && f.p.name && isInput(f)) {
        f.p.value = this.run.text(this.run.prop({ d: src.d }, f.p.name));
      }
      const btn = kd === 'button';
      const wide = /^(title|spacer|caption)$/.test(kd);
      const has = !btn && !wide && !top && f.p.showTitle !== 0 && kd !== 'check' && kd !== 'radio';
      const req = f.p.colSpan === '*' ? n : +(f.p.colSpan || 0);
      const span = Math.min(n, Math.max(1, req || (wide ? n : 1)));
      const need = (has ? 1 : 0) + span;
      const start = f.p.startRow ?? btn;
      if (at + need > n || start || wide) {
        next();
      }
      const w = [...(k.w || []).map((x) => this.run.chain(x))];
      const body = this.node({ ...f, inForm: 1 });
      const td = (c, x, s) => {
        const e = { ...this.box(f, c, x, null, 'td'), ...(s > 1 ? { a: { colspan: String(s) } } : {}) };
        return w.length ? { ...e, w } : e;
      };
      if (has) {
        rows
          .at(-1)
          .push({
            ...td('sg-ftitle label', [...this.text(f), ...(f.p.text && !/[:：]$/.test(plain(f.p.text)) ? [' :'] : [])]),
          });
      } else if (!btn && !wide && !top && (kd === 'check' || kd === 'radio')) {
        rows.at(-1).push(td('', []));
        at++;
      }
      rows
        .at(-1)
        .push(
          td(
            'sg-fcell',
            top && f.p.text && kd !== 'check' && !btn && !wide
              ? [this.box(f, 'sg-ftitle label', this.text(f)), ...body]
              : body,
            span,
          ),
        );
      at += need;
      if ((f.p.endRow ?? btn) || at >= n) {
        next();
      }
    }
    const t = this.box(
      o,
      'sg-form',
      [
        this.box(
          o,
          '',
          rows.filter((r) => r.length).map((r) => this.box(o, '', r, null, 'tr')),
          null,
          'tbody',
        ),
      ],
      null,
      'table',
    );
    const g = o.p.isGroup || o.p.groupTitle;
    const e = this.el(g ? 'fieldset' : 'div', o, 'sg-DynamicForm', [
      ...(g && o.p.groupTitle ? [this.box(o, '', this.text(o, o.p.groupTitle), null, 'legend')] : []),
      t,
    ]);
    return e;
  }
  auto(o, f) {
    const lib =
      {
        boolean: 'CheckboxItem',
        date: 'DateItem',
        datetime: 'DateTimeItem',
        integer: 'IntegerItem',
        float: 'FloatItem',
        password: 'PasswordItem',
      }[f.type] || (f.options ? 'SelectItem' : 'TextItem');
    return {
      ...o,
      no: `${o.no}:${f.name}`,
      lib,
      kids: [],
      p: { name: f.name, text: f.title },
      st: {},
      c: [],
      hs: [],
      ev: [],
      key: null,
      up: { auto: 1 },
    };
  }
  $fieldlabel(o) {
    return this.el('div', o, 'gw-field', [this.box(o, 'label', this.text(o), null, 'label'), ...this.kids(o)]);
  }

  field(o, tag, a = {}) {
    this.stat.in++;
    const { p } = o;
    const { ui } = this.env;
    const keys = [o.key, p.name && `#${p.name}`, `${this.env.files[o.f]}:${o.l}`].filter(Boolean);
    const t = plain(p.text) || (o.key && ui[o.key]) || (p.name && ui[`#${p.name}`]) || plain(p.title) || '';
    const e = this.el(
      tag,
      { ...o, st: { ...o.st, ...(o.sg && o.st.width === '*' ? { width: '100%' } : {}) } },
      o.sg ? `sg-item sg-${o.lib}` : this.cls(o),
      [],
      {
        a: {
          ...(p.maxlength ? { maxlength: String(p.maxlength) } : {}),
          ...(p.size && typeof p.size === 'number' ? { [tag === 'textarea' ? 'cols' : 'size']: String(p.size) } : {}),
          ...(p.placeholder !== undefined ? { placeholder: p.placeholder } : {}),
          ...(p.disabled || p.edit === false ? { disabled: '' } : {}),
          ...(p.readonly ? { readonly: '' } : {}),
          ...(p.value !== undefined ? { value: p.value } : {}),
          ...(p.required ? { required: '' } : {}),
          ...a,
        },
      },
    );
    e.i = { t, m: keys, ...(p.required ? { q: 1 } : {}) };
    this.env.inputs.push({ e, o });
    return e;
  }
  $input(o) {
    const n =
      /^(Integer|Long|Double|Float|Number|Decimal|Big|Spinner|Currency|Slider|Int|Short)/.test(o.lib) ||
      /integer|float|sequence/.test(o.p.vtype || '');
    return this.field(o, 'input', { type: 'text', ...(n ? { 'data-kind': 'number' } : {}) });
  }
  $password(o) {
    return this.field(o, 'input', { type: 'password' });
  }
  $file(o) {
    return this.field(o, 'input', { type: 'file' });
  }
  $date(o) {
    const e = this.field(o, 'input', { type: 'text', 'data-kind': 'date' });
    return o.sg ? this.box(o, 'sg-date', [e, this.box(o, 'sg-cal', [], null, 'span')], null, 'span') : e;
  }
  $area(o) {
    return this.field(o, 'textarea', { ...(o.p.rows ? { rows: String(o.p.rows) } : {}) });
  }
  $select(o) {
    const e = this.field(o, 'select', { ...(o.p.rows ? { size: String(o.p.rows) } : {}) });
    const src = o.p.ds ? this.env.sourceOf(this.run, o) : null;
    const l =
      o.p.options ||
      (src?.d && (o.p.show || o.p.val)
        ? [{ t: this.run.text(this.run.prop({ d: src.d }, o.p.show || o.p.val)), r: 1 }]
        : []);
    e.k = l.map((x) => ({
      n: 'option',
      l: o.l,
      f: o.f,
      ...(x.r ? { r: 1 } : {}),
      a: { value: x.v ?? x.t },
      k: one(x.t),
    }));
    return e;
  }
  $radios(o) {
    const l = o.p.options || [];
    const e = this.field(o, 'span');
    e.a = {};
    e.n = 'radio-group';
    const v = l.map((x) =>
      this.box(
        o,
        'sg-radio',
        [{ n: 'input', l: o.l, f: o.f, a: { type: 'radio', name: `r${o.no}` } }, ...one(x.t)],
        null,
        'label',
      ),
    );
    // 選択肢を含めて1つの項目として扱う
    return { ...e, n: 'span', a: { 'data-kind': 'radio' }, opt: l.map((x) => ({ v: x.v ?? x.t, t: x.t })), k: v };
  }
  $check(o, k) {
    const e = this.field(o, 'input', {
      type: k === 'radio' ? 'radio' : 'checkbox',
      ...(o.p.checked ? { checked: '' } : {}),
      ...(k === 'radio' ? { name: o.p.group || `r${o.no}` } : {}),
    });
    if (o.p.text === undefined && !o.sg) {
      return e;
    }
    const s = {
      n: 'span',
      l: o.l,
      f: o.f,
      c: [o.sg ? 'sg-check' : this.cls(o), ...o.c].join(' '),
      k: [{ ...e, c: undefined, s: undefined }, this.box(o, '', this.text(o), null, 'label')],
    };
    return s;
  }
  $radio(o) {
    return this.$check(o, 'radio');
  }

  // ---------- 文字とボタン ----------

  $button(o) {
    this.stat.bt++;
    const t = this.text(o);
    const sub = o.kids.filter((k) => k.v.kids && kindOf(k.v) === 'menubar');
    const l = [...t, ...this.list(o.kids.filter((k) => !sub.includes(k)))];
    const e = this.el(
      'button',
      o,
      o.sg ? `sg-btn sg-${o.lib}` : this.cls(o),
      l.length ? l : one(o.p.title ?? (o.key && this.env.ui[o.key]) ?? '　'),
      {
        a: o.p.disabled ? { disabled: '' } : {},
      },
    );
    if (!sub.length) {
      return e;
    }
    const w = this.run.chain({
      key: `menu:${o.no}`,
      t: `メニュー「${plain(o.p.text)}」を開いた状態`,
      f: o.f,
      l: o.l,
      d: -1,
    });
    e.sw = w;
    return this.box(o, 'gw-menubox', [e, ...this.when([this.box(o, 'gw-pop', this.list(sub))], [w])]);
  }
  $link(o) {
    this.stat.bt++;
    return this.el('a', o, this.cls(o), [...this.text(o), ...this.kids(o)]);
  }
  $image(o) {
    return this.el('img', { ...o, st: {} }, this.cls(o), [], { a: { alt: plain(o.p.title) || o.p.alt || '画像' } });
  }
  $title(o) {
    return this.el(o.sg ? 'div' : 'h3', o, o.sg ? 'sg-header' : '', [
      ...this.text(o, o.p.value ?? o.p.text),
      ...this.kids(o),
    ]);
  }
  $static(o) {
    const v = one(o.p.value);
    if (typeof o.p.value === 'object') {
      this.stat.out++;
    }
    return this.el(
      'span',
      o,
      'sg-static',
      v.length ? v : o.p.text ? [this.run.origin({ k: 'other', p: [], t: plain(o.p.text) || '値' })] : [],
    );
  }
  $label(o) {
    const inl = /^(Inline|Text$|Span|HelpInline|NumberLabel|DateLabel|ValueLabel)/.test(o.lib);
    if (typeof o.p.text === 'object') {
      this.stat.out++;
    }
    return this.el(inl ? 'span' : 'div', o, this.cls(o), [...this.text(o), ...this.kids(o)]);
  }
  $hidden() {
    return [];
  }
}
for (const k of ['ds', 'dsf', 'cell', 'header', 'column']) {
  Tree.prototype[`$${k}`] = () => [];
}
