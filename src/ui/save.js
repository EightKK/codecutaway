// 解析結果の保存。
import { PRISTINE, h } from './dom.js';
import { G } from './model.js';
import { withoutSource } from './strip.js';

// ---------- 保存 ----------
export function save(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export async function embed(r) {
  const z = new Response(
    new Blob([JSON.stringify(r, (k, v) => (k === '_s' ? undefined : v))])
      .stream()
      .pipeThrough(new CompressionStream('gzip')),
  );
  const packed = await z.blob();
  const u = await new Promise((ok, ng) => {
    const f = new FileReader();
    f.onerror = f.onabort = () => ng(f.error || new Error('データを読み取れません。'));
    f.onload = () => ok(f.result.split(',')[1]);
    f.readAsDataURL(packed);
  });
  const k = PRISTINE.indexOf('id="p-data">') + 12;
  const e = PRISTINE.indexOf('</script>', k);
  return PRISTINE.slice(0, k) + u + PRISTINE.slice(e);
}

export function saveDialog() {
  const c = h('input', { type: 'checkbox', checked: true });
  const err = h('p', { cls: 'err', role: 'alert', style: 'margin:8px 0 0' });
  const d = h(
    'dialog',
    null,
    h('h2', null, '解析結果の保存'),
    h(
      'p',
      { style: 'margin:0 0 10px' },
      '解析結果を含む HTML ファイルを保存します。開くだけで、同じ内容を閲覧できます。',
    ),
    h('label', null, c, ' ソースコードを含める'),
    h(
      'p',
      { cls: 'sub' },
      '選択を解除すると、ソースコードのほかに、SQL とコメントも除きます。メソッドの宣言、条件、値、テーブルの論理名、画面の構成とスタイルなどの解析結果は含まれます。',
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
          onclick: async (e) => {
            const b = e.target;
            b.disabled = true;
            err.textContent = '';
            try {
              const r = c.checked ? G.r : withoutSource(G.r);
              save(new Blob([await embed(r)], { type: 'text/html' }), `${G.r.name}_CodeCutaway.html`);
              d.close();
            } catch (x) {
              err.textContent = `解析結果を保存できません。「ソースコードを含める」の選択を解除すると、ファイルのサイズを小さくできます。（${x?.message || x}）`;
              b.disabled = false;
            }
          },
        },
        '保存',
      ),
    ),
  );
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
}
