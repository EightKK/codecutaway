// 解析結果の診断の画面と、「解析の設定」の入力。
import { cleanHost } from '../common/host.js';
import { canReanalyze, reanalyze } from './analyze.js';
import { more } from './detail.js';
import { h, num } from './dom.js';
import { base } from './kinds.js';
import { G, S } from './model.js';
import { go } from './navigate.js';
import { getConf, putConf } from './recent.js';
import { openTab } from './shell.js';

const ST = [
  ['良好', '✓', 'd0'],
  ['一部', '△', 'd1'],
  ['要確認', '!', 'd2'],
];
const SV = [
  ['参考', 'd0'],
  ['要確認', 'd1'],
  ['要対応', 'd2'],
];
const pct = (m) => (m.n / m.d) * 100;
const fmt = (v) => (v > 0 && v < 0.1 ? '0.1% 未満' : v > 99.9 && v < 100 ? '99.9% 以上' : v.toFixed(1) + '%');
const at = (r) => (r.f ? `${base(r.f)}:${r.l || 1}` : '');
/** 解析直後に、対応が必要な原因を知らせる文。 */
export const diagNote = () => {
  const c = G.r.diag?.c.filter((x) => x.s === 2) || [];
  return c.length
    ? c
        .map((x) => x.t + '。')
        .slice(0, 2)
        .join('') + (c.length > 2 ? `ほかに ${c.length - 2} 件あります。` : '')
    : '';
};

export function diagTab() {
  const D = G.r.diag;
  const el = h('div', { cls: 'full' });
  if (!D) {
    el.append(h('p', null, 'この解析結果には、診断の情報がありません。フォルダを再度解析してください。'));
    return el;
  }
  const P = new Map((S.prevDiag || []).map((m) => [m.k, m]));
  const cmp = D.m.some((m) => P.has(m.k));
  const cf = G.r.conf;
  const nc = (cf?.calls.length || 0) + (cf?.prefix.length || 0) + (cf?.hosts?.length || 0);
  el.append(
    h(
      'section',
      null,
      h('h2', null, 'つながった割合'),
      h(
        'p',
        null,
        '画面からテーブルまでの各段階で、ソースから特定できた割合です。割合が低い段階より後ろは、構造図・CRUD表・更新内容に表示されない処理があります。',
      ),
      h(
        'table',
        { cls: 't card dgt' },
        h(
          'tr',
          null,
          ['状態', '段階', '割合', ...(cmp ? ['前回'] : []), '件数', '補足'].map((x) => h('th', null, x)),
        ),
        D.m.map((m) => {
          const [t, ic, c] = ST[m.s];
          const v = pct(m);
          const p = P.get(m.k);
          return h(
            'tr',
            null,
            h('td', null, h('span', { cls: 'dgs ' + c }, h('span', { 'aria-hidden': 'true' }, ic), t)),
            h('td', null, m.t),
            h(
              'td',
              { style: 'white-space:nowrap' },
              h('span', { cls: 'dgb' }, h('i', { style: `width:${Math.max(m.n ? 1 : 0, v)}%` })),
              h('span', { cls: 'dgn' }, fmt(v)),
            ),
            cmp ? h('td', { cls: 'sub', style: 'white-space:nowrap' }, p ? fmt(pct(p)) : '') : null,
            h('td', { style: 'white-space:nowrap' }, `${num(m.n)} / ${num(m.d)}`),
            h('td', { cls: 'sub' }, m.note),
          );
        }),
      ),
    ),
  );
  const all = D.c.flatMap((c) => [
    ...(c.fns || []).map((f) => ({ fn: f.fn, u: f.a, m: '', base: '' })),
    ...(c.pre ? [{ from: c.pre.from, to: c.pre.to }] : []),
  ]);
  const card = (c) =>
    h(
      'div',
      { cls: 'card dgc' },
      h('div', { cls: 'dgh' }, h('span', { cls: 'dgs ' + SV[c.s][1] }, SV[c.s][0]), h('b', null, c.t)),
      h('p', null, c.d),
      h('p', null, h('b', null, '対処：'), c.a),
      c.fns
        ? h(
            'table',
            { cls: 't' },
            h(
              'tr',
              null,
              ['関数', 'URL の渡し方', '箇所', 'URL の例', ''].map((x) => h('th', null, x)),
            ),
            c.fns.map((f) =>
              h(
                'tr',
                null,
                h('td', null, h('code', null, f.fn)),
                h('td', null, how(f.a)),
                h('td', null, num(f.n)),
                h(
                  'td',
                  null,
                  f.ex
                    .slice(0, 3)
                    .map((e) => h('div', null, h('code', null, e.u), ' ', h('span', { cls: 'sub' }, at(e)))),
                ),
                h(
                  'td',
                  null,
                  h(
                    'button',
                    {
                      cls: 'btn',
                      'aria-label': `${f.fn} を設定に追加`,
                      onclick: () => confDialog({ calls: [{ fn: f.fn, u: f.a, m: '', base: '' }] }),
                    },
                    '設定に追加',
                  ),
                ),
              ),
            ),
          )
        : null,
      c.pre
        ? h(
            'div',
            null,
            h('div', { cls: 'sub' }, 'URL の例：' + c.pre.ex.join('、')),
            h(
              'button',
              {
                cls: 'btn',
                style: 'margin-top:8px',
                onclick: () => confDialog({ prefix: [{ from: c.pre.from, to: c.pre.to }] }),
              },
              '設定に追加',
            ),
          )
        : null,
      c.hosts
        ? h(
            'table',
            { cls: 't' },
            h(
              'tr',
              null,
              ['ホスト', 'リクエスト', 'URL の例', ''].map((x) => h('th', null, x)),
            ),
            c.hosts.map((x) =>
              h(
                'tr',
                null,
                h('td', null, h('code', null, x.h)),
                h('td', null, num(x.n)),
                h(
                  'td',
                  null,
                  x.ex.map((u) => h('div', null, h('code', null, u))),
                ),
                h(
                  'td',
                  null,
                  h(
                    'button',
                    {
                      cls: 'btn',
                      'aria-label': `${x.h} を設定に追加`,
                      onclick: () => confDialog({ hosts: [x.h] }),
                    },
                    '設定に追加',
                  ),
                ),
              ),
            ),
          )
        : null,
      c.rows?.length
        ? h(
            'details',
            null,
            h('summary', null, `該当箇所（${num(c.rows.length)} 件${c.rows.length >= 200 ? '以上' : ''}）`),
            more(
              c.rows,
              (r) =>
                h(
                  'li',
                  null,
                  h(
                    'span',
                    { style: 'min-width:0' },
                    r.id && G.N.has(r.id) ? h('button', { cls: 'lnk', onclick: () => go(r.id, r.l) }, r.m) : r.m,
                  ),
                  h('small', null, at(r)),
                ),
              20,
            ),
          )
        : null,
    );
  el.append(
    h(
      'section',
      null,
      h('h2', null, `原因と対処（${num(D.c.length)} 件）`),
      all.length > 1
        ? h(
            'p',
            null,
            h(
              'button',
              {
                cls: 'btn',
                onclick: () => confDialog({ calls: all.filter((x) => x.fn), prefix: all.filter((x) => !x.fn) }),
              },
              `候補をすべて設定に追加（${num(all.length)} 件）`,
            ),
          )
        : null,
      D.c.length ? D.c.map(card) : h('p', null, 'つながらない原因は見つかりませんでした。'),
    ),
  );
  el.append(
    h(
      'section',
      null,
      h('h2', null, '解析の設定'),
      h(
        'p',
        null,
        'API を呼び出す共通関数、URL の先頭の置き換え、自社のホストを指定して、解析し直します。設定は、フォルダの名前ごとにこのブラウザに保存します。',
      ),
      nc
        ? h(
            'p',
            null,
            `この解析結果に使用した設定：API を呼び出す関数 ${num(cf.calls.length)} 件、URL の先頭の置き換え ${num(cf.prefix.length)} 件、自社のホスト ${num(cf.hosts?.length || 0)} 件`,
          )
        : null,
      h('button', { cls: 'btn', onclick: () => confDialog() }, '解析の設定を開く'),
    ),
  );
  return el;
}

const how = (a) => (/^\d+$/.test(a) ? `${+a + 1} 番目の引数` : `引数のプロパティ「${a}」`);
/** 「解析の設定」。init の内容を、保存した設定に追加して表示する。 */
export async function confDialog(init = {}) {
  const name = G.r.name;
  const old = (await getConf(name)) || G.r.conf || { calls: [], prefix: [] };
  const C = {
    calls: old.calls.map((x) => ({ ...x })),
    prefix: old.prefix.map((x) => ({ ...x })),
    hosts: (old.hosts || []).map((x) => ({ h: x })),
  };
  for (const x of init.calls || []) {
    if (!C.calls.some((y) => y.fn === x.fn && y.u === x.u)) {
      C.calls.push(x);
    }
  }
  for (const x of init.prefix || []) {
    if (!C.prefix.some((y) => y.from === x.from && y.to === x.to)) {
      C.prefix.push(x);
    }
  }
  for (const x of init.hosts || []) {
    if (!C.hosts.some((y) => y.h === x)) {
      C.hosts.push({ h: x });
    }
  }
  const can = canReanalyze();
  const box = h('div');
  const err = h('p', { cls: 'err', role: 'alert', style: 'margin:8px 0 0' });
  const inp = (o, k, lb, ph, w) =>
    h('input', {
      type: 'text',
      cls: 'btn',
      style: `width:${w}`,
      'aria-label': lb,
      placeholder: ph,
      value: o[k] || '',
      oninput: (e) => {
        o[k] = e.target.value.trim();
      },
    });
  const del = (l, x, t) =>
    h(
      'button',
      {
        cls: 'btn',
        'aria-label': `${t}を削除`,
        onclick: () => {
          l.splice(l.indexOf(x), 1);
          draw();
        },
      },
      '削除',
    );
  const draw = () =>
    box.replaceChildren(
      ...[
        h('h3', null, 'API を呼び出す関数'),
        h(
          'p',
          { cls: 'sub' },
          '独自の共通関数で API を呼び出している場合に指定します。関数の名前は、ソースに書かれているとおり（例：callApi、http.send）に入力してください。',
        ),
        C.calls.length
          ? h(
              'table',
              { cls: 't' },
              h(
                'tr',
                null,
                ['関数の名前', 'URL の渡し方', 'HTTP メソッド', 'URL の前に付ける文字列', ''].map((x) =>
                  h('th', null, x),
                ),
              ),
              C.calls.map((x) => {
                const isP = !/^\d+$/.test(x.u);
                return h(
                  'tr',
                  null,
                  h('td', null, inp(x, 'fn', '関数の名前', 'callApi', '13em')),
                  h(
                    'td',
                    { style: 'white-space:nowrap' },
                    h(
                      'select',
                      {
                        cls: 'btn',
                        'aria-label': 'URL の渡し方',
                        onchange: (e) => {
                          x.u = e.target.value === 'p' ? 'url' : e.target.value;
                          draw();
                        },
                      },
                      [
                        ['0', '1 番目の引数'],
                        ['1', '2 番目の引数'],
                        ['2', '3 番目の引数'],
                        ['p', 'プロパティ'],
                      ].map(([v, t]) => h('option', { value: v, selected: isP ? v === 'p' : v === x.u }, t)),
                    ),
                    isP ? [' ', inp(x, 'u', 'プロパティの名前', 'url', '6em')] : null,
                  ),
                  h(
                    'td',
                    null,
                    h(
                      'select',
                      {
                        cls: 'btn',
                        'aria-label': 'HTTP メソッド',
                        onchange: (e) => {
                          x.m = e.target.value;
                        },
                      },
                      [['', '自動で判定'], ...['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => [m, m])].map(
                        ([v, t]) => h('option', { value: v, selected: (x.m || '') === v }, t),
                      ),
                    ),
                  ),
                  h('td', null, inp(x, 'base', 'URL の前に付ける文字列', '/api', '10em')),
                  h('td', null, del(C.calls, x, x.fn || '関数')),
                );
              }),
            )
          : null,
        h(
          'button',
          {
            cls: 'btn',
            style: 'margin:8px 0 0',
            onclick: () => {
              C.calls.push({ fn: '', u: '0', m: '', base: '' });
              draw();
              box.querySelectorAll('tr td:first-child input')[C.calls.length - 1]?.focus();
            },
          },
          '関数を追加',
        ),
        h('h3', null, 'URL の先頭の置き換え'),
        h(
          'p',
          { cls: 'sub' },
          '開発用のプロキシやゲートウェイで、画面の URL とサーバー側の URL が異なる場合に指定します。先頭を除く場合は、「置き換え後」を空欄にしてください。',
        ),
        C.prefix.length
          ? h(
              'table',
              { cls: 't' },
              h(
                'tr',
                null,
                ['画面側の URL の先頭', '置き換え後（サーバー側）', ''].map((x) => h('th', null, x)),
              ),
              C.prefix.map((x) =>
                h(
                  'tr',
                  null,
                  h('td', null, inp(x, 'from', '画面側の URL の先頭', '/prod-api', '20em')),
                  h('td', null, inp(x, 'to', '置き換え後', '空欄の場合は、先頭を除く', '20em')),
                  h('td', null, del(C.prefix, x, '置き換え')),
                ),
              ),
            )
          : null,
        h(
          'button',
          {
            cls: 'btn',
            style: 'margin:8px 0 0',
            onclick: () => {
              C.prefix.push({ from: '', to: '' });
              draw();
            },
          },
          '置き換えを追加',
        ),
        h('h3', null, '自社のホスト'),
        h(
          'p',
          { cls: 'sub' },
          '「https://」などで始まる URL は、外部のサービスの API として扱います。自社のサーバーの場合は、ホストを指定してください。「*.example.co.jp」のように、サブドメインをまとめて指定できます。localhost の指定は不要です。',
        ),
        C.hosts.length
          ? h(
              'table',
              { cls: 't' },
              h(
                'tr',
                null,
                ['ホスト', ''].map((x) => h('th', null, x)),
              ),
              C.hosts.map((x) =>
                h(
                  'tr',
                  null,
                  h('td', null, inp(x, 'h', '自社のホスト', 'api.example.co.jp', '20em')),
                  h('td', null, del(C.hosts, x, x.h || 'ホスト')),
                ),
              ),
            )
          : null,
        h(
          'button',
          {
            cls: 'btn',
            style: 'margin:8px 0 0',
            onclick: () => {
              C.hosts.push({ h: '' });
              draw();
            },
          },
          'ホストを追加',
        ),
      ].filter(Boolean),
    );
  const d = h(
    'dialog',
    { cls: 'cfd', 'aria-label': '解析の設定' },
    h('h2', null, `解析の設定（${name}）`),
    box,
    can
      ? null
      : h(
          'p',
          { cls: 'dgw' },
          'この画面には、解析したフォルダの情報がありません。設定を保存した後、「別のフォルダを解析」から同じフォルダを選択すると、設定を使用して解析します。',
        ),
    err,
    h(
      'div',
      { cls: 'act' },
      h('button', { cls: 'btn', onclick: () => d.close() }, '戻る'),
      h(
        'button',
        {
          cls: 'btn pri',
          onclick: async () => {
            const calls = C.calls.filter((x) => x.fn || x.base);
            const prefix = C.prefix
              .filter((x) => x.from || x.to)
              .map((x) => ({ from: slash(x.from), to: slash(x.to) }));
            if (calls.some((x) => !x.fn)) {
              err.textContent = '関数の名前を入力してください。';
              return;
            }
            if (calls.some((x) => !x.u)) {
              err.textContent = 'URL を渡すプロパティの名前を入力してください。';
              return;
            }
            const v = {
              calls: calls.map((x) => ({
                fn: x.fn.replace(/^this\./, '').replace(/\(.*$/, ''),
                u: x.u,
                m: x.m || '',
                base: x.base || '',
              })),
              prefix,
              hosts: [...new Set(C.hosts.map((x) => cleanHost(x.h)).filter(Boolean))],
            };
            const ok = await putConf(name, v);
            d.close();
            if (can) {
              reanalyze(v);
            } else {
              if (!ok) {
                G.r.conf = v;
              }
              openTab('diag');
            }
          },
        },
        can ? '保存して再解析' : '設定を保存',
      ),
    ),
  );
  draw();
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
}

const slash = (s) => {
  s = (s || '').trim().replace(/\/+$/, '');
  return s && !/^[/{]|^https?:/.test(s) ? '/' + s : s;
};
