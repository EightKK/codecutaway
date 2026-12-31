// バージョンとライセンスの表示。
import { $, b64, gunzip, h } from './dom.js';

/** 本体と、同梱ライブラリーのライセンスの本文を表示する。 */
async function licenseDialog() {
  const text = new TextDecoder().decode(await gunzip(b64($('p-notices').textContent)));
  const dialog = h(
    'dialog',
    { cls: 'lic' },
    h('h2', null, 'ライセンス'),
    h('pre', { tabindex: 0 }, text),
    h('div', { cls: 'act' }, h('button', { cls: 'btn', onclick: () => dialog.close() }, '閉じる')),
  );
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

/** バージョンと、ライセンスを表示するボタン。 */
export function licenseNote() {
  return h(
    'p',
    { cls: 'ver' },
    `CodeCutaway ${__VERSION__}（MIT ライセンス） `,
    h('button', { cls: 'btn', onclick: licenseDialog }, 'ライセンスを表示'),
  );
}
