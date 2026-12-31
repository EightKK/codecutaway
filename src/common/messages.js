// 画面の文言のファイル（.properties）の読み取り。日本語を優先して、1つの言語の文言を選択する。

const LANG =
  'ja|en|zh|ko|fr|de|es|it|pt|ru|nl|sv|da|fi|no|nb|pl|cs|sk|hu|ro|bg|el|tr|uk|ar|he|iw|hi|th|vi|id|in|ms|ca|hr|sl|sr|lt|lv|et|fa|ka';
const SUFFIX = new RegExp(`[._-](${LANG})(?:[_-][A-Za-z]{2,4})*\\.[a-z0-9]+$`);
const FOLDER = new RegExp(`(?:^|/)(${LANG})(?:[_-][A-Za-z]{2,4})*(?:/|\\.[a-z0-9]+$)`);
/** 文言のファイルを格納するフォルダーと、その上位のフォルダー。 */
const ROOT = /^.*\/(?:i18n|locales?|lang|messages)\//;
/**
 * ファイルの言語。指定がない場合は空文字。
 * .properties は、パッケージの名前（it.example など）を言語と判定しないように、ファイル名だけで判定する。
 */
export const langOf = (path) =>
  SUFFIX.exec(path)?.[1] || (/\.properties$/.test(path) ? '' : FOLDER.exec(path.replace(ROOT, '/'))?.[1]) || '';
/** 言語の優先順位。日本語、言語の指定なし、そのほかの順。 */
export const rank = (lang) => (lang === 'ja' ? 2 : lang ? 0 : 1);

const unescape = (s) =>
  s.replace(/\\(?:u([\da-f]{4})|([\s\S]))/gi, (z, h, c) =>
    h ? String.fromCharCode(parseInt(h, 16)) : ({ n: '\n', t: '\t', r: '', f: '' }[c] ?? c),
  );
/** .properties の内容を、キーと文言の組にする。 */
export function parseProperties(text) {
  const m = new Map();
  for (const x of text.replace(/\\\r?\n[ \t]*/g, '').split(/\r?\n/)) {
    const q = /^\s*((?:\\.|[^#!\s:=\\])(?:\\.|[^\s:=\\])*)\s*[:=]?\s*(.*)$/.exec(x);
    if (q) {
      m.set(unescape(q[1]), unescape(q[2]));
    }
  }
  return m;
}

/** 引数を文言に反映する。{0}・{1,number} を、対応する引数に置き換える。 */
export const fill = (t, args) =>
  args.length ? t.replace(/''/g, "'").replace(/\{(\d+)(?:,[^{}]*)?\}/g, (z, i) => args[i] ?? z) : t;

/** モジュールのフォルダー。ソースのフォルダーより上の部分。 */
const moduleOf = (path) => path.replace(/(^|\/)(src|web|war|webapp|WebContent|WebRoot|WEB-INF|target)\/.*$/, '$1');
const common = (a, b) => {
  const [p, q] = [a.split('/'), b.split('/')];
  const i = p.findIndex((x, k) => x !== q[k]);
  return i < 0 ? p.length : i;
};

/**
 * 文言の一覧。複数のファイルに同じキーがある場合は、次の順に選択する。
 * 画面で指定したファイル、画面を表示する Action のクラスとパッケージのファイル、同じモジュールのファイル、日本語のファイル。
 */
export class Messages {
  constructor(files) {
    this.keys = new Map();
    this.names = new Map();
    /** faces-config.xml・struts-config.xml で付けた、文言のファイルの別名。設定ファイルごとに異なる場合がある。 */
    this.alias = new Map();
    /** 画面で指定しない場合に使用する、文言のファイルの名前。 */
    this.defaults = [];
    const classes = new Set(files.filter((f) => /\.java$/.test(f.path)).map((f) => f.path.replace(/\.java$/, '')));
    for (const f of files) {
      if (/(faces|struts)[^/]*\.xml$/i.test(f.path) && f.text) {
        this.readConfig(f.text);
      }
      if (
        !/\.properties$/.test(f.path) ||
        f.text === undefined ||
        /(^|\/)(application|log4j|gradle|maven|build|jdbc|db)[^/]*\.properties$/.test(f.path)
      ) {
        continue;
      }
      const base = f.path.replace(SUFFIX, '').replace(/\.properties$/, '');
      const b = {
        base,
        mod: moduleOf(f.path),
        rank: rank(langOf(f.path)),
        // Struts 2 の、クラスまたはパッケージの文言
        local: /(^|\/)package$/.test(base) || classes.has(base),
        map: parseProperties(f.text),
      };
      for (const k of b.map.keys()) {
        (this.keys.get(k) || this.keys.set(k, []).get(k)).push(b);
      }
      const n = base.split('/').pop();
      (this.names.get(n) || this.names.set(n, []).get(n)).push(b);
    }
  }

  readConfig(text) {
    for (const [, x] of text.matchAll(/<resource-bundle>([\s\S]*?)<\/resource-bundle>/g)) {
      const at = (t) => new RegExp(`<${t}>\\s*([^<]*?)\\s*</${t}>`).exec(x)?.[1];
      if (at('var') && at('base-name')) {
        this.addAlias(at('var'), at('base-name'));
      }
    }
    for (const [x] of text.matchAll(/<message-resources\b[^>]*>/g)) {
      const at = (t) => new RegExp(`\\b${t}\\s*=\\s*["']([^"']*)`).exec(x)?.[1];
      if (at('key') && at('parameter')) {
        this.addAlias(at('key'), at('parameter'));
      } else if (at('parameter')) {
        this.defaults.push(at('parameter'));
      }
    }
  }
  addAlias(k, name) {
    this.alias.set(k, [...new Set([...(this.alias.get(k) || []), name])]);
  }

  /** 名前（messages.lot など）に一致する文言のファイル。複数の名前を指定できる。 */
  named(name) {
    if (Array.isArray(name)) {
      return name.flatMap((x) => this.named(x));
    }
    const p = name
      .replace(/^classpath\*?:/, '')
      .replace(/\./g, '/')
      .replace(/^\/+/, '');
    return (this.names.get(p.split('/').pop()) || []).filter((b) => b.base === p || b.base.endsWith('/' + p));
  }

  /**
   * キーに対応する文言。where は、同じキーが複数ある場合に使用する情報を返す処理。
   * { page, bundle, near }（画面のパス、文言のファイルの名前、Action のクラス）を返す。
   */
  get(k, where = () => ({})) {
    let l = this.keys.get(k);
    if (!l) {
      return undefined;
    }
    if (l.length > 1) {
      const at = where();
      // 既定のファイルは、日本語または言語の指定がないものに限る。画面で指定したファイルは、言語にかかわらず優先する
      const own = new Set(at.bundle?.length ? this.named(at.bundle) : this.named(this.defaults).filter((b) => b.rank));
      const near = (b) =>
        Math.max(
          0,
          ...(at.near || []).map((c, i) => {
            if (b.base === c || b.base.endsWith('/' + c)) {
              return 1000 - i;
            }
            // package.properties は、クラスのパッケージと、その上位のパッケージの文言
            const d = b.base.replace(/\/?package$/, '');
            const pk = c.split('/').slice(0, -1);
            for (let n = b.local && d !== b.base ? pk.length : 0; n > 0; n--) {
              if (d === pk.slice(0, n).join('/') || d.endsWith('/' + pk.slice(0, n).join('/'))) {
                return n;
              }
            }
            return 0;
          }),
        );
      const mod = at.page === undefined ? '' : moduleOf(at.page);
      const score = (b) => {
        const n = near(b);
        return [own.has(b) ? 1 : 0, n, b.local && !n ? 0 : 1, common(b.mod, mod), b.rank];
      };
      const s = new Map(l.map((b) => [b, score(b)]));
      l = [...l].sort((a, b) => {
        const [p, q] = [s.get(a), s.get(b)];
        const i = p.findIndex((x, j) => x !== q[j]);
        return i < 0 ? 0 : q[i] - p[i];
      });
    }
    return l[0].map
      .get(k)
      .replace(/\s*\n\s*/g, ' ')
      .trim();
  }
}
