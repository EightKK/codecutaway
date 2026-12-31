// jar・war・ear の読み取り。クラスファイルと、解析の対象のファイルだけを取り出す。
import { want } from './filter.js';

export const isArc = (p) => /\.(jar|war|ear)$/i.test(p);

async function inflate(u) {
  const s = new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

const LIBS =
  /^(org\/(springframework|apache|hibernate|aspectj|slf4j|jboss|w3c|xml|json|codehaus|eclipse|objectweb|yaml|glassfish|jooq|mybatis|postgresql|gwtproject)|com\/(google|sun|fasterxml|mysql|ibm\/(db2|as400)|smartgwt|zaxxer|mchange|oracle|microsoft)|javax|jakarta|java|sun|net\/sf|ch\/qos|io\/(netty|micrometer|swagger)|oracle\/(jdbc|sql)|antlr|freemarker|ognl|junit|kotlin|scala|groovy)\//;
export async function unzip(buf, path, depth = 0) {
  const b = new Uint8Array(buf);
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  const out = [];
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
      return m === 0 ? d.slice() : m === 8 ? inflate(d) : null;
    };
    if (isArc(name)) {
      if (depth < 2 && /\.(war)$|^[^/]+\.jar$/i.test(name)) {
        const d = await take();
        if (d) {
          out.push(...(await unzip(d, path + '/' + name, depth + 1)));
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
      out.push({ path: path + '/' + (/\.(jsp|html?|js)$/i.test(name) ? 'webapp/' : '') + rel, buf: d });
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
