// 差分比較の画面。
import { KINDS, NOTE, ST, compare, lineDiff } from './diff-compare.js';
import { b64, gunzip, h, num } from './dom.js';
import { addTargets } from './impact.js';
import { base, jp, kd, title } from './kinds.js';
import { layout } from './layout.js';
import { G, S, index } from './model.js';
import { go } from './navigate.js';
import { save } from './save.js';
import { openTab } from './shell.js';

function diffView(a, b) {
  const l = lineDiff(a, b);
  const near = l.map(() => false);
  l.forEach((x, i) => {
    if (x[0] !== ' ') {
      for (let j = Math.max(0, i - 3); j <= Math.min(l.length - 1, i + 3); j++) {
        near[j] = true;
      }
    }
  });
  const el = h('div', { cls: 'dfv' });
  let gap = false;
  l.forEach((x, i) => {
    if (!near[i]) {
      if (!gap) {
        el.append(h('div', { cls: 'gp' }, '…'));
      }
      gap = true;
      return;
    }
    gap = false;
    el.append(h('div', { cls: x[0] === '-' ? 'dl' : x[0] === '+' ? 'da' : '' }, h('i', null, x[0]), x[1]));
  });
  return el;
}

// ---------- 画面 ----------
/** 保存した解析結果の HTML から、解析結果を取り出す。 */
export async function readSaved(text) {
  const k = text.indexOf('id="p-data">');
  const e = text.indexOf('</script>', k);
  const t = k < 0 ? '' : text.slice(k + 12, e).trim();
  if (!t) {
    throw new Error('CodeCutaway で保存した HTML ファイルを選択してください。');
  }
  return JSON.parse(new TextDecoder().decode(await gunzip(b64(t))));
}

export function diffTab(bodyEl) {
  const dx = { bodyEl };
  if (diffLoad(dx)) {
    return;
  }
  diffRows(dx);
  diffDraw(dx);
  diffTools(dx);
}

/** 比較元の解析結果の読み込みを準備する。 */
function diffLoad(dx) {
  const { bodyEl } = dx;

  const q = (S.df ??= { k: null, st: '', f: '' });
  const R = G.diff;
  const re = () => diffTab(bodyEl);
  const file = h('input', {
    type: 'file',
    accept: '.html,.htm',
    id: 'basefile',
    style: 'display:none',
    onchange: () => file.files[0] && load(file.files[0]),
  });
  const load = async (f) => {
    const st = h('div', { role: 'status' });
    const g0 = G;
    bodyEl.replaceChildren(
      h(
        'div',
        { cls: 'full' },
        h(
          'div',
          { cls: 'prog', style: 'max-width:720px' },
          h('b', null, `「${f.name}」と比較しています。`),
          st,
          h('div', { cls: 'b ind' }, h('i')),
        ),
      ),
    );
    const step = async (s) => {
      st.textContent = s;
      await new Promise((r) => setTimeout(r, 0));
    };
    try {
      await step('比較元を読み込んでいます。');
      const r = await readSaved(await f.text());
      const A = index(r);
      const d = await compare(A, g0, step);
      g0.diff = { ...d, name: r.name, at: r.at, file: f.name, A };
      q.k = KINDS.find(([k]) => k !== 'aff' && d.D[k].length)?.[0] || null;
      q.st = '';
      q.f = '';
      g0.chg = d.changed;
      if (G === g0 && S.tab === 'diff') {
        re();
      }
    } catch (e) {
      if (G === g0 && S.tab === 'diff') {
        first(String(e.message || e));
      }
    }
  };
  const first = (err) => {
    const dz = h(
      'div',
      { cls: 'drop', style: 'max-width:720px' },
      h('button', { cls: 'btn pri', onclick: () => file.click() }, '比較元のファイルを選択'),
      h('p', null, '「解析結果を保存」で保存した HTML ファイルを選択するか、ここにドラッグしてください。'),
      err ? h('p', { cls: 'err' }, err) : null,
      file,
    );
    dz.ondragover = (e) => {
      e.preventDefault();
      dz.classList.add('ov');
    };
    dz.ondragleave = () => dz.classList.remove('ov');
    dz.ondrop = (e) => {
      e.preventDefault();
      dz.classList.remove('ov');
      const f = e.dataTransfer.files[0];
      if (f) {
        load(f);
      }
    };
    bodyEl.replaceChildren(
      h(
        'div',
        { cls: 'full' },
        h('h2', null, '前回の解析結果との比較'),
        h(
          'p',
          null,
          '保存した解析結果と現在の解析結果を比べ、追加・削除・変更した画面、API、メソッド、テーブル、カラムの操作、更新内容を一覧にします。変更の影響を受ける画面・API も表示します。',
        ),
        dz,
        h('h2', { style: 'margin-top:26px' }, '手順'),
        h(
          'ol',
          null,
          h(
            'li',
            null,
            '変更前のソースを解析し、「解析結果を保存」で保存します。「ソースコードを含める」を選択すると、処理の内容まで比較できます。',
          ),
          h('li', null, '変更後のソースを解析します。'),
          h('li', null, 'この画面で、手順 1 のファイルを選択します。'),
        ),
      ),
    );
  };
  if (!R) {
    first();
    return true;
  }
  const cnt = (k, s) => R.D[k].filter((x) => x.s === s).length;
  Object.assign(dx, { q, R, file, cnt });
  return false;
}

/** 差分の行の表示を準備する。 */
function diffRows(dx) {
  const { q, R } = dx;

  const tot = KINDS.reduce((a, [k]) => a + R.D[k].length, 0);
  const open = (k, s) => {
    q.k = k;
    q.st = s;
    dx.draw();
  };
  const list = h('div', { cls: 'dls' });
  const sum = h('div');
  dx.tm = undefined;
  const cellTxt = (t) =>
    String(t || '')
      .split('\n')
      .filter(Boolean)
      .map((x) => h('div', null, x));
  const line = (x, r) =>
    Array.isArray(x)
      ? h(
          'div',
          { cls: 'dx' },
          h('span', { cls: 'dt0' }, x[0]),
          x[3]
            ? [
                x[1] ? h('div', { cls: 'dl' }, h('i', null, '−'), h('div', null, cellTxt(x[1]))) : null,
                x[2] ? h('div', { cls: 'da' }, h('i', null, '+'), h('div', null, cellTxt(x[2]))) : null,
              ]
            : [
                h('div', { cls: 'dl' }, h('i', null, '−'), h('div', null, x[1] ? cellTxt(x[1]) : '（なし）')),
                h('div', { cls: 'da' }, h('i', null, '+'), h('div', null, x[2] ? cellTxt(x[2]) : '（なし）')),
              ],
        )
      : x
        ? h('div', { cls: 'dx' }, x)
        : null;
  const srcD = (r) => {
    const d = h('details', { cls: 'ds' }, h('summary', null, 'ソースの差分'));
    d.ontoggle = () => {
      if (d.childElementCount > 1) {
        return;
      }
      if (r.src === 2) {
        d.append(diffView(r.ta.replace(/\n{3,}/g, '\n\n'), r.tb.replace(/\n{3,}/g, '\n\n')));
        return;
      }
      const t = (g, n) =>
        g.r.files[n.f]
          .split('\n')
          .slice(n.l - 1, n.e)
          .join('\n');
      d.append(diffView(t(R.A, r.o), t(G, r.n)));
    };
    return d;
  };
  const rows = () => {
    const f = q.f.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return !q.k
      ? []
      : R.D[q.k].filter(
          (r) =>
            (!q.st || r.s === q.st) &&
            (!f.length ||
              (() => {
                const n = r.n || r.o;
                const z = [title(n), n.n, n.f, n.d, r.t, ...r.d.flat(), ...(r.li || [])].join(' ').toLowerCase();
                return f.every((w) => z.includes(w));
              })()),
        );
  };
  const loc = (n) => (n.f ? `${n.f}:${n.l}` : '');
  Object.assign(dx, { tot, open, list, sum, line, srcD, rows, loc });
}

/** 差分の一覧を表示する。 */
function diffDraw(dx) {
  const { q, cnt, tot, open, list, sum, line, srcD, rows, loc } = dx;

  const drawList = () => {
    const l = rows();
    const LIM = 300;
    list.replaceChildren(
      ...[
        q.k ? h('p', { cls: 'sub' }, NOTE[q.k]) : null,
        ...(l.length
          ? l.slice(0, LIM).map((r) => {
              const n = r.n || r.o;
              return h(
                'div',
                { cls: 'dr' },
                h('span', { cls: 'st ' + r.s }, ST[r.s]),
                h(
                  'div',
                  { cls: 'db' },
                  h(
                    'div',
                    { cls: 'dn' },
                    h('span', { cls: 'kd', style: `--c:var(--k-${kd(n)[1]})` }, kd(n)[0]),
                    ' ',
                    r.n && G.N.has(n.id)
                      ? h('button', { cls: 'lnk', title: loc(n), onclick: () => go(n.id) }, title(n))
                      : h('span', { title: loc(n) }, title(n)),
                    q.k === 'crud' || q.k === 'val' || q.k === 'aff'
                      ? h('small', null, jp(n))
                      : h('small', null, n.k === 'event' ? '' : base(n.f || '')),
                  ),
                  r.d.map((x) => line(x, r)),
                  r.src ? srcD(r) : null,
                  r.li
                    ? h(
                        'details',
                        { cls: 'ds' },
                        h('summary', null, '対象のメソッド・関数'),
                        h(
                          'ul',
                          null,
                          r.li.slice(0, 200).map((x) => h('li', null, x)),
                          r.li.length > 200 ? h('li', null, `他 ${num(r.li.length - 200)} 件`) : null,
                        ),
                      )
                    : null,
                ),
              );
            })
          : [h('div', { cls: 'empty' }, tot ? '条件に一致する差分はありません。' : '差分はありません。')]),
        l.length > LIM
          ? h('div', { cls: 'empty' }, `先頭の ${num(LIM)} 件を表示しています。CSV にはすべて出力します。`)
          : null,
      ].filter(Boolean),
    );
    list.scrollTop = 0;
  };
  const draw = () => {
    const cols = ['add', 'del', 'chg', 'aff'];
    sum.replaceChildren(
      h(
        'table',
        { cls: 't dsm' },
        h(
          'tr',
          null,
          h('th', null, '対象'),
          cols.map((c) => h('th', { cls: 'n' }, ST[c])),
        ),
        KINDS.map(([k, t]) =>
          h(
            'tr',
            { cls: q.k === k ? 'on' : '' },
            h('th', null, h('button', { cls: 'lnk', onclick: () => open(k, '') }, t)),
            cols.map((c) => {
              const v = cnt(k, c);
              return h(
                'td',
                { cls: 'n' },
                (c === 'aff') !== (k === 'aff')
                  ? ''
                  : v
                    ? h(
                        'button',
                        { cls: 'lnk' + (q.k === k && q.st === c ? ' cur' : ''), onclick: () => open(k, c) },
                        num(v),
                      )
                    : '0',
              );
            }),
          ),
        ),
      ),
    );
    drawList();
  };
  dx.draw = draw;
  dx.drawList = drawList;
}

/** CSV の出力と操作欄を準備する。 */
function diffTools(dx) {
  const { bodyEl, q, R, file, draw, list, sum, loc, drawList } = dx;

  const csv = () => {
    const z = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const o = [['対象', '区分', '種別', '名前', '説明', '項目', '変更前', '変更後', 'ファイル']];
    for (const [k, t] of KINDS) {
      for (const r of R.D[k]) {
        const n = r.n || r.o;
        const b = [t, ST[r.s], kd(n)[0], n.k === 'api' ? n.n : title(n), jp(n)];
        const D = r.d.filter(Boolean);
        for (const x of r.li ? [...D, ...r.li] : D.length ? D : ['']) {
          o.push([
            ...b,
            ...(Array.isArray(x) ? [x[0], x[1], x[2]] : [x === jp(n) || x === n.f ? '' : x, '', '']),
            loc(n),
          ]);
        }
      }
    }
    save(
      new Blob(['\ufeff' + o.map((l) => l.map(z).join(',')).join('\r\n')], { type: 'text/csv' }),
      `${G.r.name}_差分比較.csv`,
    );
  };
  const dt = (x) => new Date(x).toLocaleString('ja-JP');
  bodyEl.replaceChildren(
    h(
      'div',
      { cls: 'crud' },
      h(
        'div',
        { cls: 'bar' },
        h('span', { cls: 'focus' }, `比較元：${R.name}（${dt(R.at)}）`),
        h('span', { style: 'color:var(--tx2)' }, `現在：${G.r.name}（${dt(G.r.at)}）`),
        h('input', {
          type: 'search',
          cls: 'btn',
          placeholder: '差分を絞り込み',
          'aria-label': '差分を絞り込み',
          value: q.f,
          oninput: (e) => {
            q.f = e.target.value;
            clearTimeout(dx.tm);
            dx.tm = setTimeout(drawList, 200);
          },
        }),
        h('button', { cls: 'btn', onclick: csv }, 'CSV出力'),
        h(
          'button',
          {
            cls: 'btn',
            title: '追加・変更した要素を、影響調査の対象に追加します。',
            onclick: () => {
              addTargets([
                ...new Set(
                  ['fn', 'rest', 'tb', 'page', 'api'].flatMap((k) =>
                    R.D[k].filter((x) => x.n && x.s !== 'del' && G.N.has(x.n.id)).map((x) => x.n.id),
                  ),
                ),
              ]);
              openTab('imp');
            },
          },
          '変更した要素の影響調査',
        ),
        h('button', { cls: 'btn', onclick: () => file.click() }, '比較元を変更'),
        file,
        R.ver
          ? h(
              'span',
              { cls: 'gs', style: 'white-space:normal' },
              '比較元は、異なるバージョンの CodeCutaway の解析結果です。解析方法の違いによる差を含む場合があります。',
            )
          : null,
        R.src
          ? null
          : h(
              'span',
              { cls: 'gs', style: 'white-space:normal' },
              'ソースコードを含まない解析結果があるため、処理の変更は行数と複雑度で判定しています。クラス・部品の定義は比較していません。',
            ),
      ),
      layout('dfw', sum, list, null, 'lwDf'),
    ),
  );
  draw();
}
