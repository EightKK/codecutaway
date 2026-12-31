// jar・war・ear の読み取り。クラスファイルと、解析の対象のファイルだけを取り出す。
import { want } from './filter.js';

export const isArc = (p) => /\.(jar|war|ear)$/i.test(p);

/** 展開を中止する上限。解析の対象のファイルについて、すべてのアーカイブの合計を数える。 */
export const LIMIT = { bytes: 1024 ** 3, files: 200000 };

/** 上限に達した場合のエラー。 */
export class TooLarge extends Error {}

/** 圧縮を展開する。展開後のサイズが rest を超えた時点で中止する。 */
async function inflate(u, rest) {
  const s = new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const parts = [];
  let n = 0;
  for (const r = s.getReader(); ;) {
    const { done, value } = await r.read();
    if (done) {
      break;
    }
    n += value.length;
    if (n > rest) {
      await r.cancel().catch(() => {});
      throw new TooLarge('展開後のサイズが上限を超えています。');
    }
    parts.push(value);
  }
  const o = new Uint8Array(n);
  let p = 0;
  for (const x of parts) {
    o.set(x, p);
    p += x.length;
  }
  return o;
}

const LIBS =
  /^(org\/(springframework|apache|hibernate|aspectj|slf4j|jboss|w3c|xml|json|codehaus|eclipse|objectweb|yaml|glassfish|jooq|mybatis|postgresql|gwtproject)|com\/(google|sun|fasterxml|mysql|ibm\/(db2|as400)|smartgwt|zaxxer|mchange|oracle|microsoft)|javax|jakarta|java|sun|net\/sf|ch\/qos|io\/(netty|micrometer|swagger)|oracle\/(jdbc|sql)|antlr|freemarker|ognl|junit|kotlin|scala|groovy)\//;
/**
 * アーカイブを展開し、out に追加する。left は、残りの上限（LIMIT と同じ形式）で、展開した分を減らす。
 * out の要素は、path：アーカイブの名前を含むパス、arc：アーカイブのパス、rel：アーカイブの中のパス、buf：内容。
 */
export async function unzip(buf, path, left, out = [], depth = 0) {
  const b = new Uint8Array(buf);
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) {
    e--;
  }
  if (e < 0) {
    throw new Error('アーカイブの形式が正しくありません。');
  }
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const td = new TextDecoder();
  for (let i = 0; i < n && p + 46 <= b.length; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) {
      break;
    }
    const m = v.getUint16(p + 10, true);
    const cs = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true);
    const xl = v.getUint16(p + 30, true);
    const cl = v.getUint16(p + 32, true);
    const lo = v.getUint32(p + 42, true);
    const name = td.decode(b.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (name.endsWith('/')) {
      continue;
    }
    const take = async () => {
      const s = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true);
      const d = b.subarray(s, s + cs);
      if (left.files < 1) {
        throw new TooLarge('ファイルの件数が上限を超えています。');
      }
      if (m === 0 && d.length > left.bytes) {
        throw new TooLarge('展開後のサイズが上限を超えています。');
      }
      const r = m === 0 ? d.slice() : m === 8 ? await inflate(d, left.bytes) : null;
      left.files--;
      left.bytes -= r?.length || 0;
      return r;
    };
    if (isArc(name)) {
      if (depth < 2 && /\.(war)$|^[^/]+\.jar$/i.test(name)) {
        const d = await take();
        if (d) {
          await unzip(d, path + '/' + name, left, out, depth + 1);
        }
      }
      continue;
    }
    const own = /^(WEB-INF|BOOT-INF)\/classes\//.test(name);
    const rel = name.replace(/^(WEB-INF|BOOT-INF)\/classes\//, '');
    if (
      !own &&
      (/\.class$/.test(rel)
        ? LIBS.test(rel) || /^META-INF\//.test(rel)
        : /^META-INF\/(maven|resources\/webjars)\//.test(rel) || (/\.(js|sql)$/.test(rel) && LIBS.test(rel)))
    ) {
      continue;
    }
    if (
      !want.file(rel, true) ||
      !rel
        .split('/')
        .slice(0, -1)
        .every((d) => want.dir(d, d))
    ) {
      continue;
    }
    const d = await take();
    if (d) {
      out.push({ path: path + '/' + (/\.(jsp|html?|js)$/i.test(name) ? 'webapp/' : '') + rel, arc: path, rel, buf: d });
    }
  }
  return out;
}

/** 文字コードを判定して文字列にする。 */
export function decode(u) {
  const t = (c) => {
    try {
      return new TextDecoder(c, { fatal: true }).decode(u);
    } catch {
      return null;
    }
  };
  const a = t('utf-8');
  if (a !== null) {
    return a;
  }
  if ((u[0] === 0xff && u[1] === 0xfe) || (u[0] === 0xfe && u[1] === 0xff)) {
    return new TextDecoder(u[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(u);
  }
  const s = t('shift_jis');
  const e = t('euc-jp');
  const kana = (x) => (x.match(/[\uff61-\uff9f]/g) || []).length;
  if (s !== null && e !== null) {
    return kana(s) > kana(e) ? e : s;
  }
  return s ?? e ?? new TextDecoder().decode(u);
}
