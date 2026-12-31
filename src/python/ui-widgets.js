// Flet・Streamlit の画面の解析。
import { F } from './ast.js';
import { Cn, UNK, last } from './common.js';
import { hook } from './db-common.js';

/** API の引数と、リクエストの項目を対応付ける。 */
export function defineArguments(cx) {
  const { P, meta } = cx;

  /** API の引数と、リクエストの項目の対応。 */
  P.argx = (r) => {
    const f = r.u.f;
    const body = f.ps.filter((p) => {
      const t = p.an && P.annT(r.u.m, p.an);
      return t?.some((x) => x.k === 'inst' && x.c.data) && !meta(r.u, p)?.k?.match(/dep/);
    });
    const pre = Array(r.u.nc).fill(null);
    return [
      ...pre,
      ...f.ps.map((p) => {
        const q = meta(r.u, p);
        if (q?.k === 'dep' || q?.k === 'prov') {
          return null;
        }
        if (r.p.includes(`{${p.n}}`)) {
          return ['path', p.n];
        }
        if (body.includes(p)) {
          return ['body', body.length > 1 ? p.n : ''];
        }
        if (q) {
          return [
            {
              body: 'body',
              form: 'body',
              file: 'part',
              query: 'query',
              path: 'path',
              header: 'header',
              cookie: 'header',
            }[q.k] || 'query',
            q.al || p.n,
          ];
        }
        if (p.st === 2) {
          return ['body', ''];
        }
        if (p.st || /^(request|event|context|response|background_tasks|args|kwargs)$/.test(p.n)) {
          return null;
        }
        const t = p.an ? P.annT(r.u.m, p.an) : [];
        if (t.some((x) => x.k === 'xi')) {
          return null;
        }
        if (t.some((x) => x.k === 'inst' && !x.c.enum)) {
          return ['body', p.n];
        }
        if (t.some((x) => x.k === 'dct' || (x.k === 'lst' && x.l.some((y) => y.k === 'inst')))) {
          return ['body', ''];
        }
        return ['query', p.n];
      }),
    ];
  };
}

/** Flet の画面と操作を扱う。 */
export function defineFlet(cx) {
  const { P, T, mk, Tx, S1, live } = cx;

  // ---------- Flet ----------
  const CTL = /^(flet|flet_core|flet_material|flet_route)\b/;
  const isF = (v) =>
    v?.t.some((x) => x.k === 'ctl' || (x.k === 'xi' && CTL.test(x.p)) || (x.k === 'inst' && P.extBase(x.c, CTL)));
  const labOf = (A) => {
    for (const k of ['label', 'text', 'title', 'hint_text', 'tooltip', 'content', 'value', 'name']) {
      const v = A.kw.get(k);
      if (!v) {
        continue;
      }
      const s = S1(v) || v.t.find((x) => x.k === 'ctl')?.lab;
      if (s) {
        return s;
      }
    }
    const v = A.a[0];
    return (v && (S1(v) || v.t.find((x) => x.k === 'ctl')?.lab)) || '';
  };
  const icon = (n, m) => {
    const s = /\bicons?\.(\w+)/i.exec(Tx(m, F(n, 'arguments')));
    return s ? s[1].toLowerCase() : '';
  };
  const EVN = {
    click: 'クリック',
    change: '変更',
    submit: '確定',
    tap: 'タップ',
    long_press: '長押し',
    select: '選択',
    dismiss: '閉じる',
    focus: 'フォーカス',
    blur: 'フォーカス解除',
    route_change: '画面の切替',
    view_pop: '戻る',
    result: 'ファイルの選択',
    keyboard_event: 'キー操作',
    connect: '接続',
    disconnect: '切断',
    confirm: '確定',
    visible: '表示',
    resized: 'サイズ変更',
    resize: 'サイズ変更',
    hover: 'マウスオーバー',
    delete: '削除',
    scroll: 'スクロール',
    close: '閉じる',
  };
  const bindEv = (k, v, lab, l, c) => {
    const fs = v?.t.filter((x) => x.k === 'fn') || [];
    if (!fs.length) {
      return false;
    }
    for (const t of fs) {
      const u = P.unit(t.f, t.b?.c, t.hu);
      u.evh = 1;
      u.used = 1;
      const a0 = mk({ k: 'ses', n: '', lb: '操作' }, [T.other('fev', lab, { lab })]);
      const p = v.part;
      const A = {
        a: [...(p?.a || []), ...(u.f.ps.length > (p?.a.length || 0) ? [a0] : [])],
        kw: p?.kw || new Map(),
        ks: [],
      };
      P.bind(u, A);
      if (live()) {
        P.evs.push({ u: P.fr().u, t: u, k: EVN[k] || k, lab, l, c });
      }
    }
    return true;
  };
  hook(P, 'call', (c, b, name, A, n) => {
    const x = c.t.find((z) => (z.k === 'ext' || z.k === 'xi') && CTL.test(z.p));
    if (!x) {
      if (b && b.t.some((z) => z.k === 'fev')) {
        return mk(UNK);
      }
      return null;
    }
    const ln = last(x.p);
    const m = P.fr().m;
    const c1 = ln[0] === ln[0].toUpperCase() && x.k === 'ext' && !b?.t.some((z) => z.k === 'xi');
    if (live()) {
      P.flet.add(P.fr().u);
    }
    if (/^(app|run|app_async|run_async)$/.test(ln) && x.k === 'ext') {
      const v = A.kw.get('target') || A.kw.get('main') || A.a[0];
      for (const t of v?.t || []) {
        if (t.k === 'fn') {
          const u = P.unit(t.f, t.b?.c, t.hu);
          u.pg = 1;
          u.used = 1;
        }
      }
      return mk(UNK);
    }
    if (!c1) {
      return b && isF(b) ? mk(UNK, [T.xi('flet.x')]) : null;
    }
    const lab = labOf(A) || icon(n, m);
    if (ln === 'View') {
      const r = S1(A.kw.get('route') || (A.a[0] && S1(A.a[0]) !== null ? A.a[0] : null) || mk(UNK));
      if (live()) {
        P.views.push({ u: P.fr().u, r: r || '', l: n.l });
      }
    }
    for (const [k, v] of A.kw) {
      if (/^on_/.test(k)) {
        bindEv(k.slice(3), v, lab, n.l, ln);
      }
    }
    return mk({ k: 'wdg', n: lab || '入力項目' }, [T.other('ctl', ln + '|' + lab, { c: ln, lab })]);
  });
  hook(P, 'setCtl', (o, a, v, n) => {
    if (v.router) {
      for (const t of o.t) {
        if (t.k === 'inst') {
          (t.c.rtr ||= new Map()).set(a, v.router);
        }
      }
    }
    if (/^on_/.test(a) && v.t.some((x) => x.k === 'fn')) {
      if (isF(o)) {
        bindEv(
          a.slice(3),
          v,
          o.t.find((x) => x.k === 'ctl')?.lab || '',
          n.l,
          o.t.find((x) => x.k === 'ctl')?.c || 'Page',
        );
        return true;
      }
      if (o.t.some((x) => x.k === 'xi')) {
        for (const t of v.t) {
          if (t.k === 'fn') {
            const u = P.unit(t.f, t.b?.c, t.hu);
            u.en = /message|data|publish|receive/.test(a) ? 'メッセージ受信' : 'イベント';
          }
        }
        return true;
      }
    }
    if (a === 'title' && o.t.some((x) => x.k === 'xi' && /^flet.*Page$/.test(x.p))) {
      const s = S1(v);
      if (s && live()) {
        P.titles.set(P.fr().u, s);
      }
      return true;
    }
    return isF(o) && !o.t.some((x) => x.k === 'inst') ? true : null;
  });
  hook(P, 'attr', (b, a, n) => {
    const t = b.t.find((x) => x.k === 'ctl' || x.k === 'fev');
    if (t) {
      if (t.k === 'fev') {
        if (a === 'control' || a === 'page') {
          return mk(
            { k: 'wdg', n: t.lab || '入力項目' },
            a === 'page' ? [T.xi('flet.Page')] : [T.other('ctl', 'e|' + t.lab, { c: '', lab: t.lab })],
          );
        }
        return mk({ k: 'ses', n: a, lb: '操作' }, [T.str]);
      }
      if (/^(value|selected_index|selected|data|text)$/.test(a)) {
        return mk({ k: 'wdg', n: t.lab || '入力項目' }, [T.str]);
      }
      if (a === 'controls') {
        return mk(UNK, [T.xi('flet.controls')]);
      }
      return mk(UNK, [T.xi('flet.x')]);
    }
    const i = b.t.find((x) => x.k === 'inst');
    if (i?.c.rtr?.has(a)) {
      return mk(UNK, [T.xi('fastapi.APIRouter')], { router: i.c.rtr.get(a) });
    }
    if (i && a === 'page' && !i.c.av.get(a)?.length && P.extBase(i.c, CTL)) {
      return mk(UNK, [T.xi('flet.Page')]);
    }
    void n;
    return null;
  });
  Object.assign(cx, { CTL, EVN });
}

/** Streamlit の画面と操作を扱う。 */
export function defineStreamlit(cx) {
  const { P, T, mk, S1, live, EVN } = cx;

  // ---------- Streamlit ----------
  const ST = /^streamlit\b/;
  hook(P, 'call', (c, b, name, A, n) => {
    const x = c.t.find((z) => (z.k === 'ext' || z.k === 'xi') && ST.test(z.p));
    if (!x) {
      return null;
    }
    const ln = last(x.p);
    const lab = S1(A.a[0] || A.kw.get('label')) || '';
    const lv = live();
    const u = P.fr().u;
    if (lv) {
      P.sts.add(u);
    }
    if (/^(cache_data|cache_resource|experimental_memo|experimental_singleton|cache|fragment|dialog)$/.test(ln)) {
      return null;
    }
    for (const [k, v] of A.kw) {
      if (/^on_(click|change|submit)$/.test(k)) {
        const args = A.kw.get('args')?.items || [];
        for (const t of v.t) {
          if (t.k === 'fn') {
            const q = P.unit(t.f, t.b?.c, t.hu);
            q.used = 1;
            q.evh = 1;
            P.bind(q, { a: args, kw: A.kw.get('kwargs')?.kv || new Map(), ks: [] });
            if (lv) {
              P.evs.push({ u, t: q, k: EVN[k.slice(3)], lab, l: n.l, c: ln });
            }
          }
        }
      }
    }
    if (/^(title|set_page_config|header)$/.test(ln) && lv) {
      const s = S1(A.kw.get('page_title')) || lab;
      if (s && (!P.titles.has(u) || ln === 'title')) {
        P.titles.set(u, s);
      }
    }
    if (/^(button|form_submit_button|download_button|link_button|toggle|checkbox)$/.test(ln)) {
      if (lv && /button$/.test(ln)) {
        P.btns.push({ u, lab: lab || 'ボタン', l: n.l, n });
      }
      return mk({ k: 'wdg', n: lab }, [T.bool]);
    }
    if (
      /_input$|^(selectbox|multiselect|slider|radio|text_area|file_uploader|select_slider|chat_input|camera_input|number_input|data_editor)$/.test(
        ln,
      )
    ) {
      return mk(
        { k: 'wdg', n: lab || '入力項目' },
        /^(number_input|slider)$/.test(ln)
          ? [T.num]
          : /date|time/.test(ln)
            ? [T.dt]
            : ln === 'multiselect'
              ? [T.lst([T.str])]
              : ln === 'data_editor'
                ? A.a[0]?.t || []
                : /upload/.test(ln)
                  ? [T.xi('builtins.open')]
                  : [T.str],
        /upload/.test(ln) ? { path: mk({ k: 'ses', n: lab || 'アップロードしたファイル', lb: '画面' }) } : {},
      );
    }
    if (ln === 'columns' || ln === 'tabs') {
      return mk(UNK, [T.lst([T.xi('streamlit.x')])], { el: mk(UNK, [T.xi('streamlit.x')]) });
    }
    if (ln === 'connection') {
      return mk(UNK, [T.cur]);
    }
    return mk(UNK, [T.xi('streamlit.' + ln)]);
  });
  hook(P, 'attr', (b, a) => {
    const t = b.t.find((x) => (x.k === 'ext' || x.k === 'xi') && ST.test(x.p));
    if (!t) {
      return null;
    }
    if (/session_state$/.test(t.p)) {
      return mk({ k: 'ses', n: a, lb: 'セッション' }, P.uni(P.stS?.get(a) || []));
    }
    return null;
  });
  hook(P, 'setCtl', (o, a, v) => {
    if (!o.t.some((x) => /^streamlit\.session_state$/.test(x.p || ''))) {
      return null;
    }
    const m = (P.stS ||= new Map());
    const h = m.get(a) || [];
    const u = P.uni(h, v.t);
    if (u.length !== h.length) {
      m.set(a, u);
      P.touch();
    }
    return true;
  });
  cx.ST = ST;
}

/** そのほかの、後から実行する処理を扱う。 */
export function defineCallbacks(cx) {
  const { P, RT, CTL, ST } = cx;

  // ---------- その他の処理 ----------
  hook(P, 'cbArgs', (c, b, name) => {
    void c;
    if (/^(add_job|do|every)$/.test(name || '')) {
      return [];
    }
    return null;
  });
  const cb0 = P.callbacks;
  P.callbacks = (c, b, name, A, n) => {
    if (
      b &&
      /^(add_job|do|scheduled_job|schedule|call_repeatedly)$/.test(name || '') &&
      !c.t.some((x) => x.k === 'fn')
    ) {
      const v = A.a[0] || A.kw.get('func');
      for (const t of v?.t || []) {
        if (t.k === 'fn') {
          const u = P.unit(t.f, t.b?.c, t.hu);
          u.en = '定期処理';
          u.used = 1;
          P.bind(u, {
            a: A.kw.get('args')?.items || (name === 'do' ? A.a.slice(1) : []),
            kw: A.kw.get('kwargs')?.kv || new Map(),
            ks: [],
          });
        }
      }
      return;
    }
    if (
      b &&
      /^(connect|subscribe|message_callback_add|add_listener|register_callback|on)$/.test(name || '') &&
      b.t.some((x) => x.k === 'xi')
    ) {
      for (const v of A.a) {
        for (const t of v.t) {
          if (t.k === 'fn') {
            P.unit(t.f, t.b?.c, t.hu).en ||= 'イベント';
          }
        }
      }
    }
    cb0(c, b, name, A, n);
  };
  hook(P, 'bindEvent', (c, b, name, v, n) => {
    void v;
    void n;
    return (
      !!c.t.some((x) => (x.k === 'ext' || x.k === 'xi') && (CTL.test(x.p) || ST.test(x.p))) ||
      c.t.some((x) => x.k === 'ext' && RT.test(x.p))
    );
  });
  void Cn;
}
