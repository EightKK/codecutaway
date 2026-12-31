// AI 向けの出力の画面。出力する内容の選択・表示・コピー・保存を行う。
import { h, num } from './dom.js';
import { save } from './save.js';
import { copyText } from './tests.js';

export const selectField = (label, list, value, change) =>
  h(
    'label',
    null,
    label,
    h(
      'select',
      { onchange: (e) => change(e.target.value) },
      list.map(([v, t]) => h('option', { value: v, selected: value === v }, t)),
    ),
  );
export const checkField = (label, checked, change) =>
  h('label', null, h('input', { type: 'checkbox', checked, onchange: (e) => change(e.target.checked) }), label);
export const limitField = (o, run) =>
  selectField(
    '文字数の上限',
    [30000, 60000, 100000, 200000, 1000000].map((v) => [v, v === 1000000 ? 'なし' : num(v)]),
    o.max,
    (v) => {
      o.max = +v;
      run();
    },
  );

/**
 * 出力の画面を開く。fields は、選択欄の行の一覧を返す処理。引数 run は、出力を作成し直す処理で、run(true) は選択欄も表示し直す。
 * make は、{ text, drop } を返す処理。drop は、上限のため省略した内容の一覧。
 * make の引数 step は、進捗を表示する処理で、画面を閉じた場合と選択を変更した場合に false を返す。
 */
export function outputDialog({ title, lead, name, fields, make }) {
  const ta = h('textarea', { readonly: true, 'aria-label': '出力する内容', cls: 'aix' });
  const st = h('span', { cls: 'sub', role: 'status' });
  const opts = h('div');
  const cp = h('button', { cls: 'btn pri', onclick: () => copyText(ta.value, cp, 'コピー') }, 'コピー');
  const sv = h(
    'button',
    {
      cls: 'btn',
      onclick: () =>
        save(
          new Blob([ta.value], { type: 'text/markdown' }),
          `${name.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+/, '')}.md`,
        ),
    },
    '保存',
  );
  let turn = 0;
  const run = async (redraw) => {
    if (redraw === true) {
      draw();
    }
    const me = ++turn;
    const ok = () => me === turn && d.isConnected;
    const wait = () => new Promise((r) => setTimeout(r, 20));
    st.textContent = '作成中です。';
    cp.disabled = sv.disabled = true;
    await wait();
    if (!ok()) {
      return;
    }
    const r = await make(async (i, n) => {
      if (ok()) {
        st.textContent = `作成中です。${num(i)} / ${num(n)} 件`;
      }
      await wait();
      return ok();
    });
    if (!r || !ok()) {
      return;
    }
    ta.value = r.text;
    ta.scrollTop = 0;
    cp.disabled = sv.disabled = false;
    st.textContent =
      `${num(r.text.length)} 文字` +
      (r.drop.length ? `。上限を超えるため、${num(r.drop.length)} 件を省略しました。` : '');
  };
  const draw = () => opts.replaceChildren(...fields(run).map((l) => h('div', { cls: 'aio' }, l)));
  const d = h(
    'dialog',
    { cls: 'aid' },
    h('h2', null, title),
    h('p', { cls: 'sub' }, `${lead}社外のサービスに貼り付ける場合は、ソースコードの取り扱いの規則を確認してください。`),
    opts,
    ta,
    h(
      'div',
      { cls: 'act' },
      st,
      h('span', { cls: 'sp' }),
      h('button', { cls: 'btn', onclick: () => d.close() }, '閉じる'),
      sv,
      cp,
    ),
  );
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
  run(true);
}
