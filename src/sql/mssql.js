// SQL Server の DDL を、PostgreSQL の構文に変換する。
import { rawExpr } from './expr.js';

const MS = [
  /^[ \t]*go[ \t]*;?[ \t]*$/im,
  /\b(table|view|index|on)\s+(\S+\.)?\[/i,
  /\bsp_((add|update)extendedproperty|rename)\b/i,
  /\bidentity\s*\(\s*\d+\s*,/i,
  /\b(key|unique)\s+(non)?clustered\b|\b(non)?clustered\s+(columnstore\s+)?index\b/i,
  /\bvarchar\s*\(\s*max\s*\)/i,
  /\bcreate\s+or\s+alter\b/i,
];

/** SQL Server の DDL か。文字列とコメントの内容は、判定の対象にしない。 */
export const isMssql = (text) => {
  if (/\$\$|\blanguage\s+'?plpgsql/i.test(text)) {
    return false;
  }
  const code = text.replace(/'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g, (z) => (z[0] === "'" ? "''" : ' '));
  return MS.some((re) => re.test(code));
};

const spaces = (z) => z.replace(/[^\n]/g, ' ');
/** コメントを空白に、[名前] を小文字の "名前" に置き換える。文字の位置は変えない。 */
const clean = (s) =>
  s.replace(/N?'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\/|"[^"\n]*"|\[([^\]\n]+)\]/gi, (z, name) =>
    name !== undefined ? `"${name.replace(/"/g, ' ').toLowerCase()}"` : /^(--|\/\*)/.test(z) ? spaces(z) : z,
  );
/**
 * プログラムの SQL を変換する。[名前] を "名前" に置き換え、件数の指定（TOP）とロックの指定（NOLOCK など）を除く。
 * 配列の添字（a[1]、array[…]）は変更しない。
 */
export const fromMssql = (s) =>
  (/(^|[\s,(.=])\[[^\]\d'?]/.test(s) && !/\barray\s*\[/i.test(s) ? clean(s) : s)
    .replace(
      /(\bselect\s+(?:distinct\s+|all\s+)?)top\s*(?:\(\s*(?:\d+|\?)\s*\)|\d+|\?)(\s+percent\b)?(\s+with\s+ties\b)?/gi,
      '$1',
    )
    .replace(
      /\bwith\s*\(\s*(?:(?:nolock|rowlock|updlock|readpast|holdlock|tablockx?|readuncommitted)\s*,?\s*)+\)/gi,
      '',
    );
/** 文字列と名前の内容を「_」にする。括弧、カンマ、命令の位置を調べるために使用する。 */
const outline = (s) =>
  s.replace(/'(?:[^']|'')*'|"[^"\n]*"/g, (z) => z[0] + z.slice(1, -1).replace(/[^\n]/g, '_') + z[0]);

/** 開く括弧 i に対応する、閉じる括弧の位置。 */
function closeAt(o, i) {
  for (let d = 0; i < o.length; i++) {
    d += o[i] === '(' ? 1 : o[i] === ')' ? -1 : 0;
    if (!d) {
      return i;
    }
  }
  return o.length;
}

/** 括弧の外のカンマで分ける。 */
function split(s) {
  const o = outline(s);
  const l = [];
  let d = 0;
  let b = 0;
  for (let i = 0; i < o.length; i++) {
    d += o[i] === '(' ? 1 : o[i] === ')' ? -1 : 0;
    if (o[i] === ',' && !d) {
      l.push(s.slice(b, i));
      b = i + 1;
    }
  }
  return [...l, s.slice(b)].map((x) => x.trim()).filter(Boolean);
}

const ID = String.raw`(?:"[^"\n]*"|[\w$#@\u0080-\uffff]+)`;
const NAME = String.raw`${ID}(?:\s*\.\s*${ID}?)*`;
const re = (s) => new RegExp(s, 'i');
const id = (s) => `"${s.trim().replace(/^"|"$/g, '').trim().toLowerCase()}"`;
/** 「データベース.スキーマ.名前」から、スキーマと名前を取り出す。 */
const name = (s) => {
  const l = [...s.matchAll(new RegExp(ID, 'g'))].map((m) => id(m[0]));
  return l.slice(-2).join('.');
};
/** キーのカラム。並び順の指定を除く。 */
const keys = (s) =>
  `(${split(s.trim().slice(1, -1))
    .map((x) => id(re(`^${ID}`).exec(x)?.[0] || x))
    .join(', ')})`;

const REF = String.raw`references\s+(${NAME})\s*(\([^)]*\))?`;
const KEY = re(
  String.raw`^(?:constraint\s+(${ID})\s+)?(primary\s+key|unique|foreign\s+key)\s*(?:(?:non)?clustered\s*)?(\([^)]*\))\s*(?:${REF})?`,
);
/** カラムではない定義と、キー以外の制約。 */
const OTHER = re(
  String.raw`^(?:(?:constraint\s+${ID}\s+)?(?:check|default|primary\s+key|unique|foreign\s+key)\b|period\s+for\b|index\s+${ID}\s)`,
);

function key(x) {
  const m = KEY.exec(x);
  return m
    ? `${m[1] ? `constraint ${id(m[1])} ` : ''}${m[2]} ${keys(m[3])}${m[4] ? ` references ${name(m[4])} ${m[5] ? keys(m[5]) : ''}` : ''}`
    : null;
}

/** カラムの定義。型の名前は、SQL Server の表記のまま残す。 */
function column(x) {
  const calc = re(String.raw`^(${ID})\s+as\s*[("\w]`).exec(x);
  if (calc) {
    return `${id(calc[1])} "計算列" generated always as (1) stored`;
  }
  const m = re(String.raw`^(${ID})\s+(${NAME})\s*(\([^)]*\))?([\s\S]*)$`).exec(x);
  if (!m) {
    return null;
  }
  const type = name(m[2]).split('.').pop().slice(1, -1) + (m[3] || '').replace(/\s+/g, '').toLowerCase();
  const rest = outline(m[4]);
  const ref = re(REF).exec(m[4]);
  return [
    id(m[1]),
    `"${type}"`,
    /\bprimary\s+key\b/i.test(rest) ? 'primary key' : '',
    /\bunique\b/i.test(rest) ? 'unique' : '',
    /\bnot\s+null\b/i.test(rest) ? 'not null' : '',
    /\bidentity\b/i.test(rest) ? 'generated always as identity' : '',
    defaultOf(m[4]),
    checkOf(m[4]),
    ref ? `references ${name(ref[1])} ${ref[2] ? keys(ref[2]) : ''}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** 括弧で囲んだ式の全体。i は、開く括弧の位置。 */
const paren = (s, i) => s.slice(i, closeAt(outline(s), i) + 1);
/** 既定値。文字列、数値、または関数の呼び出し。 */
function defaultOf(s) {
  const m = /\bdefault\s*/i.exec(outline(s));
  if (!m) {
    return '';
  }
  const v = s.slice(m.index + m[0].length);
  const q = /^(?:N?'(?:[^']|'')*'|[-+]?[\w.$@"]+)?/i.exec(v)[0];
  return `default ${rawExpr(q + (v[q.length] === '(' ? paren(v, q.length) : ''))}`;
}
function checkOf(s) {
  const m = /\bcheck\s*(?:not\s+for\s+replication\s*)?\(/i.exec(outline(s));
  return m ? `check ${rawExpr(paren(s, m.index + m[0].length - 1))}` : '';
}
/** CHECK 制約の定義。 */
const check = (x) => {
  const m = re(String.raw`^(?:constraint\s+(${ID})\s+)?check\b`).exec(x);
  return m && `${m[1] ? `constraint ${id(m[1])} ` : ''}${checkOf(x)}`;
};
const item = (x) => key(x) || check(x) || (OTHER.test(x) ? null : column(x));

/** テーブルの変更。カラム・制約の追加と削除、カラムの型の変更を対象にする。 */
function alter(table, body) {
  const to = (x) => `alter table ${table} ${x}`;
  const drop = /^drop\s+([\s\S]+)$/i.exec(body);
  if (drop) {
    let kind = 'constraint';
    return split(drop[1]).map((x) => {
      const m = /^(?:(column|constraint)\s+)?(?:if\s+exists\s+)?([\s\S]+)$/i.exec(x);
      kind = m[1]?.toLowerCase() || kind;
      return to(`drop ${kind} ${id(re(`^${ID}`).exec(m[2])?.[0] || m[2])}`);
    });
  }
  const change = re(String.raw`^alter\s+column\s+(${ID}\s+(?!add\b|drop\b)[\s\S]+)$`).exec(body);
  if (change) {
    const c = column(change[1]);
    const [, name, type] = re(`^(${ID}) ("[^"]*")`).exec(c || '') || [];
    return name
      ? [
          to(`alter column ${name} type ${type}`),
          to(`alter column ${name} ${/\bnot\s+null\b/i.test(outline(change[1])) ? 'set' : 'drop'} not null`),
        ]
      : [];
  }
  const add = /^(?:with\s+(?:no)?check\s+)?add\s+([\s\S]+)$/i.exec(body);
  return split(add?.[1] || '').flatMap((x) => {
    const df = re(String.raw`^(?:constraint\s+${ID}\s+)?(default\b[\s\S]*?)\s+for\s+(${ID})\s*$`).exec(x);
    if (df) {
      return [to(`alter column ${id(df[2])} set ${defaultOf(df[1])}`)];
    }
    const k = key(x) || check(x);
    const c = !k && !OTHER.test(x) && column(x);
    return k ? [to(`add ${k}`)] : c ? [to(`add column ${c}`)] : [];
  });
}

/** sp_rename によるテーブル・カラム・インデックスの名前の変更。 */
function rename(args) {
  const l = split(args).map((x) => /'((?:[^']|'')*)'\s*$/.exec(x)?.[1] || '');
  const path = [...l[0].matchAll(/\[([^\]]+)\]|"([^"]+)"|([^.\s]+)/g)].map((m) => id(m[1] || m[2] || m[3]));
  const to = id(l[1] || '');
  if (!path.length || !l[1]) {
    return [];
  }
  if (/^column$/i.test(l[2] || '') && path.length > 1) {
    return [`alter table ${path.slice(0, -1).slice(-2).join('.')} rename column ${path.at(-1)} to ${to}`];
  }
  if (/^index$/i.test(l[2] || '')) {
    return [`alter index ${path.at(-1)} rename to ${to}`];
  }
  return /^(object)?$/i.test(l[2] || '') ? [`alter table ${path.slice(-2).join('.')} rename to ${to}`] : [];
}

/** 拡張プロパティの MS_Description を、論理名として使用する。 */
function property(args) {
  const l = split(args).map((x) => {
    const [, n, v] = /^(?:@(\w+)\s*=\s*)?([\s\S]*)$/.exec(x);
    const s = /^N?'([\s\S]*)'$/i.exec(v.trim());
    return [n?.toLowerCase(), s ? s[1] : v.trim()];
  });
  const order = ['name', 'value', 'level0type', 'level0name', 'level1type', 'level1name', 'level2type', 'level2name'];
  const p = Object.fromEntries(l.map(([n, v], i) => [n || order[i], v]));
  const kind = /^(table|view)$/i.exec(p.level1type || '')?.[0].toLowerCase();
  if (!/^MS_Description$/i.test(p.name || '') || !kind || !p.level1name) {
    return [];
  }
  const bare = (s) => id(s.replace(/^\[|\]$/g, ''));
  const table = [p.level0name && bare(p.level0name), bare(p.level1name)].filter(Boolean).join('.');
  const text = `'${p.value.replace(/\s*\n\s*/g, ' ')}'`;
  if (!p.level2type) {
    return [`comment on ${kind} ${table} is ${text}`];
  }
  return /^column$/i.test(p.level2type) && p.level2name
    ? [`comment on column ${table}.${bare(p.level2name)} is ${text}`]
    : [];
}

const HEAD = new RegExp(
  [
    String.raw`\bcreate\s+table\s+(?<table>${NAME})\s*\(`,
    String.raw`\balter\s+table\s+(?<alter>${NAME})\s+(?=with\s+(?:no)?check\s+add\b|add\b|drop\b|alter\s+column\b)`,
    String.raw`\bcreate\s+(?<unique>unique\s+)?(?:(?:non)?clustered\s+)?index\s+(?<index>${ID})\s+on\s+(?<on>${NAME})\s*\(`,
    String.raw`\bdrop\s+index\s+(?:if\s+exists\s+)?(?:(?<gone>${ID})\s+on\s+(?<from>${NAME})|(?<old>${NAME}))`,
    String.raw`\bexec(?:ute)?\s+(?:${ID}\s*\.\s*)*"?sp_rename"?\s+(?<rename>)`,
    String.raw`\bdrop\s+(?<drop>table|view)\s+(?:if\s+exists\s+)?(?<dropped>${NAME})`,
    String.raw`\bexec(?:ute)?\s+(?:${ID}\s*\.\s*)*"?sp_(?:add|update)extendedproperty"?\s+(?<property>)`,
  ].join('|'),
  'gi',
);
/** 次の文の先頭。「;」を省略した文を分けるために使用する。 */
const NEXT =
  /;|\n\s*(?=(?:create|alter|drop\s+(?!column|constraint)|exec|execute|insert|update|delete|use|set|print|if|begin|end|declare|grant|select|merge)\b)/gi;

/** ビューの問合せで使用することが多い、T-SQL に固有の構文を変換する。 */
const view = (sql) =>
  sql
    .replace(/\bwith\s+\(?\s*(schemabinding|nolock)\s*\)?/gi, spaces)
    .replace(
      /(\bselect\s+(?:distinct\s+)?)(top\s*(?:\(\s*\d+\s*\)|\d+)(?:\s+percent)?(?:\s+with\s+ties)?)/gi,
      (z, a, b) => a + spaces(b),
    )
    .replace(/\bisnull\s*\(/gi, 'coalesce(');

/** 1つのバッチ（GO で区切った範囲）の文を変換する。 */
function batch(text, line) {
  const s = clean(text);
  const o = outline(s);
  const program = /^\s*(?:create|alter|create\s+or\s+alter)\s+(view|proc|procedure|function|trigger)\b/i.exec(o);
  if (program) {
    const sql = s.replace(/^(\s*)(create\s+or\s+alter|alter)\b/i, '$1create');
    return [{ text: /^view$/i.test(program[1]) ? view(sql) : sql, line }];
  }
  const out = [];
  HEAD.lastIndex = 0;
  for (let m; (m = HEAD.exec(s));) {
    // 文字列の中の SQL は対象にしない
    if (!/\w/.test(o[m.index]) || o[m.index] === '_') {
      continue;
    }
    const g = m.groups;
    const b = m.index + m[0].length;
    NEXT.lastIndex = b;
    const e = g.table || g.index ? closeAt(o, b - 1) : (NEXT.exec(o)?.index ?? s.length);
    const body = s.slice(b, e).trim();
    const table = name(g.table || g.alter || g.on || g.dropped || '');
    let pg = [];
    if (g.table) {
      pg = /(^|\.)"#/.test(table)
        ? []
        : [`create table ${table} (${split(body).map(item).filter(Boolean).join(', ')})`];
    } else if (g.alter) {
      pg = alter(table, body);
    } else if (g.index) {
      pg = [`create ${g.unique ? 'unique ' : ''}index ${id(g.index)} on ${table} ${keys(`(${body})`)}`];
    } else if (g.drop) {
      pg = [`drop ${g.drop} ${table}`];
    } else if (g.gone) {
      pg = [`alter table ${name(g.from)} drop constraint ${id(g.gone)}`];
    } else if (g.old) {
      const l = name(g.old).split('.');
      pg = l.length > 1 ? [`alter table ${l[0]} drop constraint ${l[1]}`] : [];
    } else if (g.rename !== undefined) {
      pg = rename(body);
    } else {
      pg = property(body);
    }
    if (pg.length) {
      out.push({
        text: s.slice(m.index, g.table ? e + 1 : e),
        line: line + s.slice(0, m.index).split('\n').length - 1,
        pg,
      });
    }
    HEAD.lastIndex = Math.max(e, b);
  }
  return out;
}

/** ファイルの文を取り出す。pg は、PostgreSQL の構文に変換した文。 */
export function splitMssql(text) {
  const out = [];
  let line = 1;
  for (const [i, x] of text.split(/^([ \t]*go(?:[ \t]+\d+)?[ \t]*;?[ \t]*)$/im).entries()) {
    if (i % 2 === 0) {
      for (const y of batch(x, line)) {
        out.push(y);
      }
    }
    line += x.split('\n').length - 1;
  }
  return out;
}
