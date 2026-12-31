// アーカイブ（jar・war・ear）の展開と、読み込み済みのソースと重複するファイルの除外。
import { LIMIT, TooLarge, isArc, unzip } from './zip.js';

/** ソースにもアーカイブにも含まれるファイル。クラスファイルは対象にしない。 */
const WEB = /\.(jspx?|jspf|js|html?|xml|properties|sql)$/i;

const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** ファイル名ごとの索引。files は [{ path, buf }]。 */
function indexOf(files) {
  const m = new Map();
  for (const f of files) {
    if (WEB.test(f.path)) {
      const k = f.path.split('/').pop();
      (m.get(k) || m.set(k, []).get(k)).push(f);
    }
  }
  return m;
}

/**
 * 1つのアーカイブのファイルから、読み込み済みのファイルと重複するものを除く。
 * 半数を超えるファイルのパスと内容が一致する場合は、読み込み済みのソースをビルドしたものとみなし、パスが一致するファイルを除く。
 * それ以外のアーカイブは、別のアプリとして、すべてのファイルを読み込む。
 */
function withoutBuilt(list, groups) {
  const web = list.filter((x) => WEB.test(x.rel));
  for (const g of groups) {
    const same = new Set();
    let n = 0;
    for (const x of web) {
      const l = (g.get(x.rel.split('/').pop()) || []).filter((f) => ('/' + f.path).endsWith('/' + x.rel));
      if (l.length) {
        same.add(x);
        n += l.some((f) => sameBytes(new Uint8Array(f.buf), x.buf)) ? 1 : 0;
      }
    }
    if (n * 2 > web.length) {
      return list.filter((x) => !same.has(x));
    }
  }
  return list;
}

/** files のうち、アーカイブを展開する。返り値は、added：追加するファイル、bad：展開できないアーカイブ（「要確認」の項目）。 */
export async function expand(files, { say = () => {}, limit = LIMIT } = {}) {
  const left = { ...limit };
  const groups = [indexOf(files.filter((f) => !isArc(f.path)))];
  const added = [];
  const bad = [];
  const arcs = files.filter((f) => isArc(f.path)).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const a of arcs) {
    say(`${a.path.split('/').pop()} を展開中`);
    const out = [];
    try {
      await unzip(a.buf, a.path, left, out);
    } catch (e) {
      bad.push({
        k: 'parse',
        m:
          e instanceof TooLarge
            ? `アーカイブの展開を中止しました（${out.length.toLocaleString('ja-JP')} 件のファイルだけを解析）: ${e.message}`
            : `アーカイブを展開できません: ${e.message}`,
        f: a.path,
      });
    }
    const byArc = new Map();
    for (const x of out) {
      (byArc.get(x.arc) || byArc.set(x.arc, []).get(x.arc)).push(x);
    }
    for (const list of byArc.values()) {
      const l = withoutBuilt(list, groups);
      for (const x of l) {
        const buf = x.buf.buffer.slice(x.buf.byteOffset, x.buf.byteOffset + x.buf.byteLength);
        added.push({ path: x.path, mtime: 0, buf });
      }
      groups.push(indexOf(l.map((x) => ({ path: x.rel, buf: x.buf }))));
    }
  }
  return { added, bad };
}
