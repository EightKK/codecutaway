// フォルダの読み込みと、解析の開始。
import { otherLang, want } from '../common/filter.js';
import { app, asset, h } from './dom.js';
import { G, S } from './model.js';
import { getConf, keepRecent } from './recent.js';
import { show } from './shell.js';
import { start } from './start.js';

// ---------- 開始画面 ----------
export let picked = [];
/** picked を変更する（ほかのモジュールからは直接代入できないため）。 */
export function setPicked(value) {
  picked = value;
}
/** 解析に対応していない言語のファイルの件数。 */
export const other = (out, p) => {
  const l = otherLang(p);
  if (l) {
    (out.seen ||= {})[l] = (out.seen[l] || 0) + 1;
  }
};
/** 読み取れないフォルダを記録して、残りのフォルダの読み取りを続ける。選択したフォルダ自体を読み取れない場合は、エラーにする。 */
async function readDir(p, out, read) {
  try {
    await read();
  } catch (e) {
    if (!p) {
      throw e;
    }
    (out.unread ||= []).push(p + '/');
  }
}

export async function walkHandle(d, p, out) {
  const js = [];
  await readDir(p, out, async () => {
    for await (const [n, e] of d.entries()) {
      const q = p ? p + '/' + n : n;
      if (e.kind === 'directory') {
        if (want.dir(n, q)) {
          js.push(walkHandle(e, q, out));
        }
      } else if (want.file(q)) {
        out.push({ path: q, file: () => e.getFile() });
      } else {
        other(out, q);
      }
    }
  });
  await Promise.all(js);
}

export async function walkEntry(d, p, out) {
  const r = d.createReader();
  await readDir(p, out, async () => {
    for (;;) {
      const es = await new Promise((a, b) => r.readEntries(a, b));
      if (!es.length) {
        break;
      }
      for (const e of es) {
        const q = p ? p + '/' + e.name : e.name;
        if (e.isDirectory) {
          if (want.dir(e.name, q)) {
            await walkEntry(e, q, out);
          }
        } else if (want.file(q)) {
          out.push({ path: q, file: () => new Promise((a, b) => e.file(a, b)) });
        } else {
          other(out, q);
        }
      }
    }
  });
}

/** 選択したフォルダを追加する。同じフォルダの場合は置き換え、名前だけが同じ場合は番号を付ける。 */
export async function addPicked(name, files, hd) {
  const l = picked.slice();
  for (const [i, x] of l.entries()) {
    if (hd && x.hd && (await hd.isSameEntry(x.hd).catch(() => false))) {
      l[i] = { name: x.name, files, hd };
      setPicked(l);
      return;
    }
  }
  let nm = name;
  for (let i = 2; l.some((x) => x.name === nm); i++) {
    nm = `${name} (${i})`;
  }
  setPicked([...l, { name: nm, files, hd }]);
}

/** 解析したフォルダの情報が残っている場合は、設定を変更して解析し直せる。 */
export const canReanalyze = () => picked.length > 0 && picked.map((x) => x.name).join('・') === G?.r.name;
export function reanalyze(conf) {
  return analyze(conf, G.r.diag?.m || []);
}

/** conf0：「解析の設定」、prev：再解析の場合の、前回の診断の割合（比較して表示する）。 */
export async function analyze(conf0, prev) {
  const re = Array.isArray(prev);
  if (picked.every((x) => x.hd)) {
    keepRecent(picked.map((x) => x.hd)).catch(() => {});
  }
  const name = picked.map((x) => x.name).join('・');
  const multi = picked.length > 1;
  const conf = conf0?.calls ? conf0 : await getConf(name);
  const seen = {};
  const full = (x, p) => (multi ? x.name + '/' + p : p);
  const unread = picked.flatMap((x) => (x.files.unread || []).map((p) => full(x, p)));
  for (const x of picked) {
    for (const k in x.files.seen || {}) {
      seen[k] = (seen[k] || 0) + x.files.seen[k];
    }
  }
  const list = picked.flatMap((x) =>
    x.files.map((f) => ({ path: full(x, f.path), test: want.test(f.path), file: f.file })),
  );
  const tx = h('div', { role: 'status' });
  const bar = h('i');
  const b = h('div', { cls: 'b ind' }, bar);
  app.replaceChildren(
    h(
      'div',
      { cls: 'start' },
      h('div', { cls: 'in' }, h('div', { cls: 'prog' }, h('b', null, `「${name}」を解析しています。`), tx, b)),
    ),
  );
  const say = (s, p) => {
    tx.textContent = s + (p ? `（${Math.round(p * 100)}%）` : '');
    b.className = p ? 'b' : 'b ind';
    bar.style.width = p ? p * 100 + '%' : '';
  };
  try {
    const files = [];
    let k = 0;
    for (let i = 0; i < list.length; i += 100) {
      const c = await Promise.all(
        list.slice(i, i + 100).map(async (x) => {
          try {
            const f = await x.file();
            return { path: x.path, test: x.test, mtime: f.lastModified, buf: await f.arrayBuffer() };
          } catch {
            unread.push(x.path);
            return null;
          }
        }),
      );
      files.push(...c.filter(Boolean));
      k += c.length;
      say('ファイルを読み込み中', k / list.length);
    }
    say('解析の準備中');
    const [wk, tsWasm, javaWasm, pyWasm, pgWasm, lib] = await Promise.all(
      ['p-worker', 'p-ts', 'p-java', 'p-py', 'p-pg', 'p-lib'].map(asset),
    );
    const url = URL.createObjectURL(new Blob([wk], { type: 'text/javascript' }));
    let w = null;
    const r = await new Promise((ok, ng) => {
      w = new Worker(url);
      w.onmessage = (e) => {
        const m = e.data;
        if (m.t === 'p') {
          say(m.s, m.p);
        } else if (m.t === 'ok') {
          ok(m.r);
        } else {
          ng(new Error(m.m));
        }
      };
      w.onerror = (e) => ng(new Error(e.message || 'Web Worker を起動できません。'));
      w.postMessage(
        { files, tsWasm, javaWasm, pyWasm, pgWasm, tsLib: new TextDecoder().decode(lib), conf, seen, unread },
        [...files.map((f) => f.buf), tsWasm, javaWasm, pgWasm],
      );
    }).finally(() => {
      w?.terminate();
      URL.revokeObjectURL(url);
    });
    r.name = name;
    if (!r.nodes.length && !r.deps?.e.length) {
      const l = r.issues.slice(0, 10).map((x) => '\n' + (x.f ? `${x.f}${x.l ? ':' + x.l : ''}　` : '') + x.m);
      return start('解析の対象になるコードが見つかりません。選択したフォルダを確認してください。' + l.join(''));
    }
    S.prevDiag = re ? prev : null;
    S.note = !re && !!r.diag?.c.some((x) => x.s === 2);
    if (re) {
      S.tab = 'diag';
    }
    show(r);
  } catch (e) {
    start('解析に失敗しました。\n' + (e.stack || e));
  }
}
