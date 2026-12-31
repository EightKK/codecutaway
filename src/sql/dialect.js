// MySQL・Oracle・Db2 の SQL と DDL を、PostgreSQL の構文に変換する。変換できない場合は null を返す。
import { rawExpr } from './expr.js';

/**
 * SQL ではない、SQL*Plus と psql のコマンドの行。文末の「;」がないため、除かないと次の文とつながる。
 * SQL の SET は複数行に分けて書く場合があるため、値の代入（=）を含む行は対象にしない。
 */
export const CLIENT_COMMAND =
  /^[ \t]*(?:(?:rem|remark|prompt)(?![\w$])[^\n]*|set[ \t]+[^;=(@\n]*|(?:spool|whenever|exit|quit|connect|disconnect|define|undefine|accept|column|variable|clear|show|host|pause)\b[^;\n]*|@@?[\w./~&\\:$-]+[^;=\n]*|\\[a-z!?][^\n]*)(?=\n|$)/i;

const KW = /\b(select|insert|update|delete|merge|from|where|values|with)\b/i;
/** 文字列・コメント・引用符付きの名前を退避して、残りの部分だけを書き換える。 */
function outside(sql, fn) {
  const keep = [];
  const s = sql
    .replace(
      /\bn?q'(?:\[([\s\S]*?)\]|\{([\s\S]*?)\}|\(([\s\S]*?)\)|<([\s\S]*?)>|(\S)([\s\S]*?)\5)'/gi,
      (z, a, b, c, d, e, f) => `'${(a ?? b ?? c ?? d ?? f ?? '').replace(/'/g, "''")}'`,
    )
    .replace(/'(?:[^']|'')*'|"[^"]*"|--[^\n]*|\/\*[\s\S]*?\*\//g, (z) => {
      if (z[0] === '-' || z[0] === '/') {
        return ' ' + z.replace(/[^\n]/g, '');
      }
      if (z[0] === '"' && /^"[A-Z][A-Z0-9_]*"$/.test(z)) {
        return /^"(USER|ORDER|GROUP|TABLE|COLUMN|DESC|ASC|LIMIT|OFFSET|END|CASE|WHEN|CHECK|ALL|AND|OR|NOT|FROM|SELECT|WHERE|TO|IN|IS|AS|ON)"$/.test(
          z,
        )
          ? (keep.push(z.toLowerCase()), `\u0002${keep.length - 1}\u0002`)
          : z.slice(1, -1).toLowerCase();
      }
      keep.push(z);
      return `\u0002${keep.length - 1}\u0002`;
    });
  return fn(s).replace(/\u0002(\d+)\u0002/g, (_, i) => keep[i]);
}

/** 対応する閉じ括弧の位置。 */
const close = (s, i) => {
  let d = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === '(') {
      d++;
    } else if (s[k] === ')' && !--d) {
      return k;
    }
  }
  return s.length;
};
/** 深さ 0 の位置で、式 re が最初に一致する位置。 */
const top = (s, re, from = 0) => {
  let d = 0;
  for (let k = from; k < s.length; k++) {
    const c = s[k];
    if (c === '(') {
      d++;
    } else if (c === ')') {
      d--;
    } else if (!d && !/[\w$]/.test(s[k - 1] || ' ')) {
      const m = re.exec(s.slice(k, k + 60));
      if (m && m.index === 0) {
        return k;
      }
    }
  }
  return -1;
};
/** MySQL の構文を PostgreSQL の構文に変換する。該当する構文がない場合は、元の SQL を返す。 */
export function myToPg(sql) {
  const tick = /`/.test(sql);
  let q = sql.replace(/`([^`]*)`/g, (z, n) =>
    /^[a-z_][\w$]*$/.test(n) &&
    !/^(user|order|group|table|column|desc|asc|limit|offset|end|case|when|check|all|and|or|not|from|select|where|to|in|is|as|on|key|primary|references|unique|default|analyze|array|both|cast|collate|constraint|do|else|for|foreign|grant|having|into|leading|new|old|only|placing|returning|some|then|trailing|union|using|window|with)$/.test(
      n,
    )
      ? n
      : `"${n}"`,
  );
  const mark =
    tick ||
    /\b(ignore|duplicate\s+key|regexp|rlike|separator|limit|interval|force\s+index|use\s+index|lock\s+in|straight_join|div|convert|unsigned|signed|replace\s+into|sql_calc_found_rows|update|delete|insert\s+into\s+\S+\s+set|if|binary)\b|<=>|:=|&&/i.test(
      q,
    );
  if (!mark) {
    return sql;
  }
  q = q.replace(/\bb'([01]+)'/gi, (z, n) => String(parseInt(n, 2)));
  // 二重引用符の文字列（比較・引数・値の位置）
  q = q.replace(/((?:=|<>|!=|<|>|\(|,|\blike|\bthen|\belse|\bregexp)\s*)"([^"]*)"/gi, (z, a, b) =>
    tick || /[^\w]|^$/.test(b) || !/[(,]\s*$/.test(a) ? `${a}'${b.replace(/'/g, "''")}'` : z,
  );
  return outside(q, (s) => {
    s = s
      .replace(/;\s*$/, '')
      .replace(/#[^\n{]*$/gm, ' ')
      .replace(/^(\s*insert)\s+(?:(?:ignore|low_priority|delayed|high_priority)\s+)+(?:into\s+)?/i, '$1 into ')
      .replace(/^(\s*)replace\s+(?:into\s+)?(?=[\w".\u0002]+\s*(?:\(|values|select|set))/i, '$1insert into ')
      .replace(/^(\s*(?:update|delete))\s+(?:(?:ignore|low_priority|quick)\s+)+/i, '$1 ')
      .replace(/\b(sql_calc_found_rows|sql_no_cache|straight_join(?=\s+[\w"*]+\s*,))\b/gi, ' ')
      .replace(/\bstraight_join\b/gi, 'join')
      .replace(/\b(?:force|use|ignore)\s+(?:index|key)\s*(?:for\s+\w+(?:\s+by)?\s*)?\([^)]*\)/gi, ' ')
      .replace(/\block\s+in\s+share\s+mode\b/gi, ' for share')
      .replace(/\s+(?:not\s+)?(?:regexp|rlike)\s+(?:binary\s+)?/gi, ' ~ ')
      .replace(/\bsounds\s+like\b/gi, '=')
      .replace(/<=>/g, ' is not distinct from ')
      .replace(/&&/g, ' and ')
      .replace(/\bdiv\b(?=\s*[\w(?:$])/gi, '/')
      .replace(/!(?=\s*[\w(])/g, ' not ')
      .replace(/\bxor\b/gi, '<>')
      .replace(/\bbinary\s+(?=[\w"?:(])/gi, ' ')
      .replace(/\bas\s+(?:un)?signed(?:\s+int(?:eger)?)?\b/gi, 'as bigint')
      .replace(/\bas\s+char\s*(\(\s*\d+\s*\))?(?:\s+character\s+set\s+\w+)?\s*\)/gi, 'as text)')
      .replace(/\bas\s+datetime\b/gi, 'as timestamp')
      .replace(/\bcollate\s+\w+/gi, ' ')
      .replace(/\bconvert\s*\(((?:[^()]|\([^()]*\))*?)\busing\s+\w+\s*\)/gi, '($1)')
      .replace(/\bconvert\s*\(((?:[^(),]|\([^()]*\))*),\s*\w+(?:\s*\([^)]*\))?\s*\)/gi, '($1)')
      .replace(
        /\binterval\s+([+-]?\s*(?:null|\?|:?[\w.$]+|\([^()]*\)|\u0002\d+\u0002))\s+(?:microsecond|second|minute|hour|day|week|month|quarter|year|\w+_\w+)\b/gi,
        '($1)',
      )
      .replace(/\bseparator\s+\S+?(?=\s*\))/gi, ' ')
      .replace(/@@?[\w.]+\s*:=\s*/g, ' ')
      .replace(/@@?[a-z_][\w.]*/gi, ' null ')
      .replace(/\b(left|right)\s*\(/gi, '$1_(')
      .replace(/\bvalues\s*\(\s*((?:[\w$]+|"[^"]*"|\u0002\d+\u0002))\s*\)(?=\s*(?:[,)+*/|-]|$))/gi, (z, c, i, t) =>
        /\bon\s+duplicate\s+key\b/i.test(t.slice(0, i)) ? `excluded.${c}` : z,
      );
    if (tick || /\band\b\s{2}/.test(s)) {
      s = s.replace(/\|\|/g, ' or ');
    }
    // IF(条件, 値, 値)
    for (let g = 0; g < 40; g++) {
      const m = /\bif\s*\(/i.exec(s);
      if (!m) {
        break;
      }
      const o = m.index + m[0].length - 1;
      const e = close(s, o);
      const c = [];
      let d = 0;
      for (let k = o + 1; k < e; k++) {
        if (s[k] === '(') {
          d++;
        } else if (s[k] === ')') {
          d--;
        } else if (s[k] === ',' && !d) {
          c.push(k);
        }
      }
      s =
        c.length === 2
          ? `${s.slice(0, m.index)}(case when ${s.slice(o + 1, c[0])} then ${s.slice(c[0] + 1, c[1])} else ${s.slice(c[1] + 1, e)} end)${s.slice(e + 1)}`
          : `${s.slice(0, m.index)}if_(${s.slice(o + 1)}`;
    }
    // INSERT … SET
    {
      const m = /^(\s*insert\s+into\s+\S+)\s+set\s+/i.exec(s);
      if (m) {
        const e = s.search(/\bon\s+duplicate\s+key\b/i);
        const body = s.slice(m[0].length, e < 0 ? s.length : e);
        const c = [];
        const v = [];
        let d = 0;
        let b = 0;
        for (let k = 0; k <= body.length; k++) {
          const ch = body[k];
          if (ch === '(') {
            d++;
          } else if (ch === ')') {
            d--;
          }
          if (k === body.length || (ch === ',' && !d)) {
            const x = body.slice(b, k);
            const i = x.indexOf('=');
            if (i > 0) {
              c.push(x.slice(0, i));
              v.push(x.slice(i + 1));
            }
            b = k + 1;
          }
        }
        s = `${m[1]} (${c.join(',')}) values (${v.join(',')}) ${e < 0 ? '' : s.slice(e)}`;
      }
    }
    s = s
      .replace(
        /(^\s*insert\s+into\s+(?:\S+\.)?([\w$]+|\u0002\d+\u0002)[\s\S]*?)\bon\s+duplicate\s+key\s+update\b/i,
        '$1 on conflict (id) do update set ',
      )
      .replace(/^(\s*insert\s+into\s+\S+)\s*\(\s*\)\s*values\s*\(\s*\)/i, '$1 default values');
    if (/\bon\s+conflict\s+\(id\)/.test(s) && /\bselect\b/i.test(s) && !/\bwhere\b[\s\S]*\bon\s+conflict/i.test(s)) {
      s = s.replace(/\bon\s+conflict\s+\(id\)/, 'where true on conflict (id)');
    }
    // UPDATE の結合・ORDER BY・LIMIT
    if (/^\s*update\b/i.test(s)) {
      const st = top(s, /set\b/i);
      if (st > 0) {
        const head = s.slice(0, st).replace(/^\s*update\s+/i, '');
        let rest = s.slice(st + 3);
        const ob = top(rest, /(order\s+by|limit)\b/i);
        if (ob >= 0) {
          rest = rest.slice(0, ob);
        }
        if (top(head, /(inner|left|right|cross|join)\b/i) >= 0 || /,/.test(head)) {
          const wh = top(rest, /where\b/i);
          const asg = wh < 0 ? rest : rest.slice(0, wh);
          const al = /^\s*([\w$]+|\u0002\d+\u0002)\s*\./.exec(asg)?.[1];
          const L = [
            ...head.matchAll(
              /(?:^|,|\bjoin\b)\s*((?:[\w$]+\.)?(?:[\w$]+|\u0002\d+\u0002))(?:\s+(?:as\s+)?(?!(?:inner|left|right|cross|join|on|using|set)\b)([\w$]+))?/gi,
            ),
          ];
          const h = (al && L.find((m) => m[2] === al || m[1].split('.').pop() === al)) || L[0];
          if (h) {
            s = `update ${h[1]} ${al || h[2] || 't0_'} set ${asg} from ${head.replace(new RegExp(`(\\bas\\s+)?\\b${h[2] || '\u0001'}\\b(?=\\s*(,|$|inner|left|right|cross|join|on|using))`, 'i'), (z) => z)} ${wh < 0 ? '' : rest.slice(wh)}`;
          }
        } else {
          s = `update ${head} set ${rest}`;
        }
      }
    }
    // DELETE の結合・ORDER BY・LIMIT
    if (/^\s*delete\b/i.test(s)) {
      const m =
        /^\s*delete\s+(?!from\b)([\w$.,*\s\u0002]+?)\s+from\s+/i.exec(s) ||
        /^\s*delete\s+from\s+([\w$.,*\s\u0002]+?)\s+using\s+/i.exec(s);
      if (m) {
        const ts = m[1].split(',').map((x) => x.trim().replace(/\.\*$/, ''));
        const rest = s.slice(m[0].length);
        const wh = top(rest, /where\b/i);
        const fr = wh < 0 ? rest : rest.slice(0, wh);
        const L = [
          ...fr.matchAll(
            /(?:^|,|\bjoin\b)\s*((?:[\w$]+\.)?(?:[\w$]+|\u0002\d+\u0002))(?:\s+(?:as\s+)?(?!(?:inner|left|right|cross|join|on|using|where)\b)([\w$]+))?/gi,
          ),
        ];
        const nm = ts.map((t) => L.find((x) => x[2] === t || x[1] === t)?.[1] || t);
        s = `with ${nm
          .slice(1)
          .map((t, i) => `d${i}_ as (delete from ${t} returning 1)`)
          .concat(`f_ as (select 1 from ${rest})`)
          .join(', ')} delete from ${nm[0]}`;
      } else {
        const i = top(s, /(order\s+by|limit)\b/i);
        if (i > 0) {
          s = s.slice(0, i);
        }
      }
    }
    return s.replace(/\blimit\s+(\S+?)\s*,\s*(\S+)/gi, 'limit $2 offset $1').replace(/\b(left|right)_\(/gi, 'my_$1(');
  });
}

export function toPg(sql) {
  return outside(sql, (s) => {
    s = s
      .replace(
        /\bmatch\s*(\([^()]*\))\s*against\s*\(\s*([^()\s]+)(?:\s+(?:in\s+(?:boolean|natural\s+language)\s+mode|with\s+query\s+expansion))*\s*\)/gi,
        '($1 is not null and $2 is not null)',
      )
      .replace(/\bin\s+(\?|:\w+|\$\d+|null\b)(?!\w)/gi, 'in ($1)')
      .replace(/;\s*$/, '')
      .replace(/\(\s*\+\s*\)/g, ' ')
      .replace(/[\u00ac^!]=/g, '<>')
      .replace(/\bminus\b(?=\s+(?:all\s+)?(?:\(|select))/gi, 'except')
      .replace(/(?<![\w."$])([A-Za-z_][\w$]*[#@][\w$#@]*)/g, (z) => `"${z.toLowerCase()}"`)
      .replace(/\b(next\s*value|nextval)\s+for\s+([\w.]+)/gi, '$2.nextval')
      .replace(/\b(previous\s*value|prevval|prev\s+value)\s+for\s+([\w.]+)/gi, '$2.currval')
      .replace(/\bcurrent\s+(timestamp|date|time)\b/gi, 'current_$1')
      .replace(/\bcurrent\s+(user|schema|server|timezone)\b/gi, 'current_user')
      .replace(/([+-]\s*(?:\(?[\w.?$:]+\)?))\s+(years?|months?|days?|hours?|minutes?|seconds?|microseconds?)\b/gi, '$1')
      .replace(/\bwith\s+(ur|cs|rs|rr)\b(\s+use\s+and\s+keep\s+\w+\s+locks)?/gi, ' ')
      .replace(/\bfor\s+(fetch|read)\s+only\b/gi, ' ')
      .replace(/\boptimize\s+for\s+\S+\s+rows?\b/gi, ' ')
      .replace(/\bqueryno\s+\d+/gi, ' ')
      .replace(/\bskip\s+locked\s+data\b/gi, 'skip locked')
      .replace(
        /\bfor\s+update(\s+of\s+[\w.,\s]+?)?(\s+(?:nowait|wait\s+\S+|skip\s+locked|with\s+rs))?\s*$/i,
        ' for update',
      )
      .replace(/\bkeep\s*\(\s*dense_rank[^)]*\)/gi, ' ')
      .replace(/\blog\s+errors\b[\s\S]*$/i, ' ')
      .replace(/\breturning\b[\s\S]*?\binto\b[\s\S]*$/i, ' ')
      .replace(/\bfetch\s+first\s+(\?|:\w+|\$\d+)\s+rows?\s+only/gi, 'limit $1')
      .replace(/\b(\w+)\s*@\s*\w+/g, '$1')
      .replace(/\bpartition\s*\(\s*\w+\s*\)/gi, ' ')
      .replace(/\bunique\b(?=\s+\w)/gi, (z, i, t) => (/select\s*$/i.test(t.slice(0, i)) ? 'distinct' : z));
    // 階層問い合わせ
    if (/\bconnect\s+by\b/i.test(s)) {
      s = s
        .replace(/\bprior\b/gi, ' ')
        .replace(/\bconnect_by_root\b/gi, ' ')
        .replace(/\bstart\s+with\b/gi, '\u0003')
        .replace(/\bconnect\s+by(\s+nocycle)?\b/gi, '\u0003')
        .replace(/\border\s+siblings\s+by\b/gi, 'order by');
      let from = 0;
      for (let i; (i = s.indexOf('\u0003', from)) >= 0;) {
        const pre = s.slice(0, i);
        const q = Math.max(pre.toLowerCase().lastIndexOf('select'));
        s = pre + (/\bwhere\b/i.test(pre.slice(q)) ? ' and ' : ' where ') + s.slice(i + 1);
        from = i;
      }
    }
    // Db2 の FINAL TABLE
    s = s.replace(/\b(?:final|new|old)\s+table\s*\(/gi, '\u0004(');
    if (s.includes('\u0004')) {
      const i = s.indexOf('\u0004');
      const e = close(s, i + 1);
      const inner = s.slice(i + 2, e);
      s = `with ft_ as (${inner} returning *) ${s.slice(0, i)} ft_ ${s.slice(e + 1)}`;
    }
    // MERGE の WHERE と DELETE
    if (/^\s*merge\b/i.test(s)) {
      s = s
        .replace(/\bmerge\s+into\b/i, 'merge into')
        .replace(
          /(\bthen\s+update\s+set\b(?:(?!\bwhen\b|\bdelete\b)[\s\S])*?)\bwhere\b(?:(?!\bwhen\b)[\s\S])*/gi,
          '$1 ',
        )
        .replace(/(\bvalues\s*\([\s\S]*?\))\s*where\b(?:(?!\bwhen\b)[\s\S])*/gi, '$1 ')
        .replace(/(\bthen\s+update\s+set\b(?:(?!\bwhen\b)[\s\S])*?)\bdelete\b(?:(?!\bwhen\b)[\s\S])*/gi, '$1 ')
        .replace(/\belse\s+ignore\b/gi, ' ')
        .replace(/\bnot\s+atomic\b[\s\S]*$/i, ' ');
      const m = /\binsert\s*\(([^)]*)\)/i.exec(s);
      if (m) {
        s = s.replace(
          m[0],
          `insert (${m[1]
            .split(',')
            .map((x) => x.trim().split('.').pop())
            .join(', ')})`,
        );
      }
    }
    // INSERT ALL は、最初の表だけでなくすべてを別の文にはできないため、連結した WITH にする
    if (/^\s*insert\s+(all|first)\b/i.test(s)) {
      const ins = [...s.matchAll(/\binto\s+([\w.]+)\s*(\([^)]*\))?\s*values\s*(\((?:[^()]|\([^()]*\))*\))/gi)];
      if (ins.length) {
        s = `with ${ins.map((m, i) => `i${i}_ as (insert into ${m[1]} ${m[2] || ''} values ${m[3]} returning 1)`).join(', ')} select 1`;
      }
    }
    return s;
  });
}

// ---------- DDL ----------
const PLSQL =
  /^\s*create\s+(?:or\s+replace\s+)?(?:(?:non)?editionable\s+)?(trigger|procedure|function|package(?:\s+body)?|type(?:\s+body)?)\b/i;
/** トリガー・プロシージャを含むファイルを、文に分ける。PostgreSQL の書き方のファイルは null を返す。 */
export function splitDialect(text) {
  const term =
    /--#SET\s+TERMINATOR\s+(\S)/i.exec(text)?.[1] || (/^\s*@\s*$|;\s*@\s*$|\bend\s*@/im.test(text) ? '@' : null);
  const lines = text.split('\n');
  if (!term && !(/^\s*\/\s*$/m.test(text) || lines.some((l) => PLSQL.test(l)))) {
    return null;
  }
  if (/\blanguage\s+'?plpgsql|\$\$|\bexecute\s+(function|procedure)\b/i.test(text)) {
    return null;
  }
  const out = [];
  let buf = [];
  let sl = 1;
  let blk = false;
  const flush = (l) => {
    const t = buf.join('\n').replace(/[;@]\s*$/, '');
    if (t.trim()) {
      out.push({ text: t, line: sl });
    }
    buf = [];
    blk = false;
    sl = l;
  };
  let cur = null;
  lines.forEach((ln, i) => {
    const ts = /^\s*--#SET\s+TERMINATOR\s+(\S)/i.exec(ln);
    if (ts) {
      cur = ts[1];
      return;
    }
    if (!buf.some((x) => x.trim() && !/^\s*--/.test(x)) && ln.trim() && !/^\s*--/.test(ln)) {
      buf = [];
      sl = i + 1;
      blk = PLSQL.test(ln + ' ' + (lines[i + 1] || ''));
    }
    if (/^\s*\/\s*$/.test(ln)) {
      flush(i + 2);
      return;
    }
    if (CLIENT_COMMAND.test(ln) && !buf.join('').trim()) {
      return;
    }
    buf.push(ln);
    const t = cur || (term && term !== ';' ? term : null);
    const code = ln.replace(/--.*$/, '').trimEnd();
    if (t && t !== ';') {
      if (code.endsWith(t)) {
        flush(i + 2);
      }
      return;
    }
    if (code.endsWith(';')) {
      if (!blk) {
        flush(i + 2);
      } else if (
        /^\s*end\b(\s+[\w$#."]+)?\s*;$/i.test(code) &&
        !/^\s*(\/\s*$|end\b|exception\b|elsif\b|else\b|--)/i.test(lines.slice(i + 1).find((x) => x.trim()) || '') &&
        balanced(buf.join('\n'))
      ) {
        flush(i + 2);
      }
    }
  });
  flush(0);
  return out;
}

/** begin・case・if・loop と end の数が合うか。 */
const balanced = (s) => {
  const t = s.replace(/'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g, ' ').toLowerCase();
  const n = (re) => (t.match(re) || []).length;
  const e = n(/\bend\b/g);
  const o =
    n(/\bbegin\b/g) +
    n(/\bcase\b/g) -
    n(/\bend\s+case\b/g) +
    n(/(?<!end\s)\bif\b(?!\s*(not\s+)?exists)/g) +
    n(/(?<!end\s)\bloop\b/g) +
    (/^\s*create[\s\S]*?\bpackage\b/.test(t) ? 1 : 0);
  return e >= o;
};
/** CREATE TABLE の定義だけを残し、格納の指定などを除く。 */
export function ddlToPg(sql) {
  sql = sql
    .replace(/`([^`]*)`/g, '"$1"')
    .replace(/\bautoincrement\b/gi, '')
    .replace(/\b(table|references|exists)(\s+)(user|order|group)\b/gi, '$1$2"$3"');
  const m =
    /^\s*create\s+(?:global\s+temporary\s+|private\s+temporary\s+|column\s+|row\s+)?table\s+(if\s+not\s+exists\s+)?([^\s(]+)\s*\(/i.exec(
      sql,
    );
  if (!m) {
    const rt = /^\s*rename\s+table\s+([\s\S]+)$/i.exec(sql);
    if (rt) {
      return cut(rt[1]).map((x) => {
        const [a, b] = x.split(/\s+to\s+/i);
        return `alter table ${tn(a.trim())} rename to ${tn(b.trim().split('.').pop())}`;
      });
    }
    // MySQL の「DROP INDEX 名前 ON テーブル」
    const di = /^\s*drop\s+index\s+(\S+)\s+on\s+([^\s;]+)/i.exec(sql);
    if (di) {
      return [`alter table ${tn(di[2])} drop constraint ${tn(di[1])}`];
    }
    if (/^\s*alter\s+view\b/i.test(sql)) {
      return [toPg(sql.replace(/^\s*alter\s+view/i, 'create or replace view'))];
    }
    if (/^\s*create\s+(or\s+replace\s+)?(?:(?:no\s+)?force\s+)?(?:(?:non)?editionable\s+)?view\b/i.test(sql)) {
      return [
        toPg(
          sql
            .replace(/\b(no\s+)?force\s+view\b/i, 'view')
            .replace(/\b(non)?editionable\s+/i, '')
            .replace(/\bwith\s+(read\s+only|(cascaded\s+|local\s+)?check\s+option)(\s+constraint\s+\S+)?\s*$/i, '')
            .replace(/^\s*create\s+view/i, 'create or replace view'),
        ),
      ];
    }
    if (/^\s*create\s+materialized\s+view\b/i.test(sql)) {
      return [
        toPg(
          sql.replace(
            /^(\s*create\s+materialized\s+view\s+\S+(?:\s*\([^)]*\))?)[\s\S]*?\bas\s+(?=select|with|\()/i,
            '$1 as ',
          ),
        ),
      ];
    }
    if (
      /^\s*create\s+(or\s+replace\s+)?(synonym|public\s+synonym|sequence|tablespace|bufferpool|database|user|role|directory|alias|stogroup|variable|type)\b/i.test(
        sql,
      )
    ) {
      return [];
    }
    const cm = /^\s*comment\s+on\s+(?:table\s+)?([\w."]+)\s*\(([\s\S]*)\)\s*$/i.exec(sql);
    if (cm) {
      const o = [];
      for (const q of cm[2].matchAll(/"?([\w#$@\u0080-\uffff]+)"?\s+is\s+('(?:[^']|'')*')/gi)) {
        o.push(`comment on column ${tn(cm[1])}."${q[1].toLowerCase()}" is ${q[2]}`);
      }
      return o;
    }
    const lb = /^\s*label\s+on\s+(table|column)?\s*([\w."]+)\s*(?:is\s+('(?:[^']|'')*')|\(([\s\S]*)\))\s*$/i.exec(sql);
    if (lb) {
      if (lb[3]) {
        return [`comment on ${/column/i.test(lb[1] || '') ? 'column' : 'table'} ${low(lb[2])} is ${lb[3]}`];
      }
      const o = [];
      for (const q of lb[4].matchAll(/"?([\w#$@\u0080-\uffff]+)"?\s+(?:text\s+)?is\s+('(?:[^']|'')*')/gi)) {
        o.push(`comment on column ${tn(lb[2])}."${q[1].toLowerCase()}" is ${q[2]}`);
      }
      return o;
    }
    if (/^\s*comment\s+on\b/i.test(sql)) {
      return [outside(sql, (s) => s)];
    }
    const at = /^\s*alter\s+table\s+(\S+)\s+([\s\S]*)$/i.exec(sql);
    if (at) {
      return alterToPg(tn(at[1]), at[2]);
    }
    const ix = /^\s*create\s+(unique\s+|bitmap\s+)?index\s+(\S+)\s+on\s+([^\s(]+)\s*\(/i.exec(sql);
    if (ix) {
      const i = ix[0].length - 1;
      return [
        `create ${/unique/i.test(ix[1] || '') ? 'unique ' : ''}index ${low(ix[2]).split('.').pop()} on ${low(ix[3])} ${low(sql.slice(i, close(sql, i) + 1))}`,
      ];
    }
    return null;
  }
  const i = m[0].length - 1;
  const e = close(noStr(sql), i);
  const items = [];
  const cms = [];
  for (const x of cut(sql.slice(i + 1, e))) {
    const c =
      /^\s*(?:constraint\s+(\S+)\s+)?(primary\s+key|foreign\s+key|unique)\s*(\([^)]*\))\s*(references\s+[^\s(]+\s*(?:\([^)]*\))?)?/i.exec(
        x,
      );
    if (c) {
      items.push(`${c[1] ? 'constraint ' + low(c[1]) + ' ' : ''}${c[2]} ${low(c[3])} ${c[4] ? low(c[4]) : ''}`);
    } else if (KEY.test(x)) {
      cms.push(...indexToPg(tn(m[2]), x));
    } else if (CHECK.test(x)) {
      items.push(checkToPg(x));
    } else if (/^\s*(supplemental|period\s+for|like)\b/i.test(x)) {
      continue;
    } else {
      const q = colDef(x);
      if (q) {
        items.push(q);
      }
      const cm = /\bcomment\s+('(?:[^']|'')*')/i.exec(x);
      if (q && cm) {
        cms.push(`comment on column ${tn(m[2])}.${/^"[^"]*"/.exec(q)?.[0] || q.split(' ')[0]} is ${cm[1]}`);
      }
    }
  }
  const tc = /\bcomment\s*=?\s*('(?:[^']|'')*')/i.exec(sql.slice(e));
  if (tc) {
    cms.push(`comment on table ${tn(m[2])} is ${tc[1]}`);
  }
  return [`create table ${m[1] ? 'if not exists ' : ''}${tn(m[2])} (${items.join(', ')})`, ...cms];
}

const KEY =
  /^\s*(?:add\s+)?(?:constraint\s+\S+\s+)?(unique\s+|fulltext\s+|spatial\s+)?(?:index|key)\b\s*("[^"]*"|[\w$]+)?\s*(?:using\s+\w+\s*)?(\((?:[^()]|\([^()]*\))*\))/i;
const CHECK = /^\s*(?:add\s+)?(?:constraint\s+("[^"]*"|\S+)\s+)?check\s*(\([\s\S]*\))/i;
/** MySQL の INDEX・KEY の指定。カラムの長さと並び順の指定は除く。 */
function indexToPg(table, x) {
  const [, unique, name, keys] = KEY.exec(x);
  const cols = cut(keys.slice(1, -1)).map((c) => (/^("[^"]*"|[\w$]+)/.exec(c) ? tn(RegExp.$1) : '((1))'));
  return [
    `create ${/unique/i.test(unique || '') ? 'unique ' : ''}index ${tn(name || cols[0])} on ${table} (${cols.join(', ')})`,
  ];
}
const checkToPg = (x) => {
  const [, name, e] = CHECK.exec(x);
  return `${name ? `constraint ${low(name)} ` : ''}check ${rawExpr(e.slice(0, close(noStr(e), 0) + 1))}`;
};

/** MySQL・Oracle・Db2 の ALTER TABLE。対応していない変更の場合は null。 */
function alterToPg(table, body) {
  const to = (x) => `alter table ${table} ${x}`;
  const group = /^\s*(add|modify|drop)\s*(\([\s\S]*\))[^)]*$/i.exec(body);
  const parts = group
    ? cut(group[2].slice(1, -1)).map((x) => `${group[1]} ${/^drop$/i.test(group[1]) ? 'column ' : ''}${x}`)
    : cut(body).flatMap((x) => x.split(/\s+(?=(?:add|modify)\s+(?!constraint\s+\S+\s+using))/i));
  const out = [];
  let ok = true;
  for (const x of parts) {
    const l = alterItem(table, x, to, !!group);
    if (l) {
      out.push(...l);
    } else if (
      /^\s*(add|modify|change|drop|rename|alter)\b(?!\s+(sub)?partitions?\b|\s+(supplemental|default|nested|lob|period)\b)/i.test(
        x,
      )
    ) {
      ok = false;
    }
  }
  return ok || out.length ? out : null;
}
const NAMED = String.raw`("[^"]*"|[\w$#@\u0080-\uffff]+)`;
const alt = (s) => new RegExp(String.raw`^\s*` + s.replaceAll('NAME', NAMED), 'i');
function alterItem(table, x, to, oracle) {
  let q = /^\s*comment\s*=?\s*('(?:[^'\\]|''|\\.)*')/i.exec(x);
  if (q) {
    return [`comment on table ${table} is ${q[1]}`];
  }
  if (KEY.test(x) && /^\s*add\b/i.test(x) && !/\b(foreign|primary)\s+key\b/i.test(x)) {
    return indexToPg(table, x);
  }
  if ((q = alt(String.raw`drop\s+primary\s+key\b`).exec(x))) {
    return [to('drop constraint "primary key"')];
  }
  if ((q = alt(String.raw`drop\s+(?:index|key|foreign\s+key|constraint|check)\s+(?:if\s+exists\s+)?NAME`).exec(x))) {
    return [to(`drop constraint ${tn(q[1])}`)];
  }
  if (
    (q = alt(String.raw`drop\s+(?:column\s+)?(?:if\s+exists\s+)?(?!partition\b|unused\b|supplemental\b)NAME`).exec(x))
  ) {
    return [to(`drop column ${tn(q[1])}`)];
  }
  if ((q = alt(String.raw`rename\s+(column|index|key)\s+NAME\s+to\s+NAME`).exec(x))) {
    return [
      /column/i.test(q[1])
        ? to(`rename column ${tn(q[2])} to ${tn(q[3])}`)
        : `alter index ${tn(q[2])} rename to ${tn(q[3])}`,
    ];
  }
  if ((q = alt(String.raw`rename\s+(?:to\s+|as\s+)?NAME\s*$`).exec(x))) {
    return [to(`rename to ${tn(q[1])}`)];
  }
  if (CHECK.test(x) && /^\s*add\s+(constraint|check)\b/i.test(x)) {
    return [to(`add ${checkToPg(x)}`)];
  }
  const c =
    /^\s*add\s+(?:constraint\s+(\S+)\s+)?(primary\s+key|foreign\s+key|unique)\s*(?:key|index)?\s*(?:[\w"]+\s*)?(\([^)]*\))\s*(references\s+[^\s(]+\s*(?:\([^)]*\))?)?/i.exec(
      x,
    );
  if (c) {
    return [to(`add ${c[1] ? 'constraint ' + low(c[1]) : ''} ${c[2]} ${low(c[3])} ${c[4] ? low(c[4]) : ''}`)];
  }
  q =
    /^\s*(add|modify|change)\s+(column\s+)?(?!(?:constraint|partition|supplemental|period)\b)(?:if\s+not\s+exists\s+)?([\s\S]+)$/i.exec(
      x,
    );
  if (!q) {
    return null;
  }
  const out = [];
  let d = q[3];
  const how = q[1].toLowerCase();
  if (how === 'change') {
    const old = /^\s*("[^"]*"|\S+)\s+("[^"]*"|\S+)/.exec(d);
    if (!old) {
      return null;
    }
    if (tn(old[1]) !== tn(old[2])) {
      out.push(to(`rename column ${tn(old[1])} to ${tn(old[2])}`));
    }
    d = d.replace(/^\s*("[^"]*"|\S+)\s+/, '');
  }
  const note = /\bcomment\s+('(?:[^'\\]|''|\\.)*')/i.exec(d);
  d = d.replace(/\bcomment\s+'(?:[^'\\]|''|\\.)*'/i, '').replace(/\s+(first|after\s+\S+)\s*$/i, '');
  if (how === 'add') {
    const w = colDef(d);
    if (!w) {
      return null;
    }
    out.push(to(`add column if not exists ${w}`));
  } else {
    // Oracle の MODIFY は、書かれた項目だけを変更する。MySQL は、定義の全体を置き換える
    const part = /^\s*("[^"]*"|\S+)\s+(not\s+null|null|default\b[\s\S]*)$/i.exec(d);
    const w = part ? { name: tn(part[1]), ...attrs(part[2]) } : colParts(d);
    if (!w) {
      return null;
    }
    const partial = oracle || part || /\b(n?varchar2|number|clob|nclob)\b/i.test(d);
    if (w.type) {
      out.push(to(`alter column ${w.name} type ${w.type}`));
    }
    if (w.nn || !partial || /\bnull\b/i.test(noStr(d))) {
      out.push(to(`alter column ${w.name} ${w.nn ? 'set' : 'drop'} not null`));
    }
    if (w.df || !partial) {
      out.push(to(`alter column ${w.name} ${w.df ? `set default ${w.df}` : 'drop default'}`));
    }
  }
  const nm = /^\s*("[^"]*"|[^\s(]+)/.exec(d)?.[1];
  if (note && nm) {
    out.push(`comment on column ${table}.${tn(nm)} is ${note[1]}`);
  }
  return out;
}

const noStr = (s) => s.replace(/'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g, (z) => ' '.repeat(z.length));
/** 括弧の外のカンマで分ける。 */
function cut(s) {
  const t = noStr(s);
  const o = [];
  let d = 0;
  let b = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '(') {
      d++;
    } else if (t[i] === ')') {
      d--;
    } else if (t[i] === ',' && !d) {
      o.push(s.slice(b, i));
      b = i + 1;
    }
  }
  o.push(s.slice(b));
  return o.map((x) => x.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ').trim()).filter(Boolean);
}

/** テーブル名。予約語でも使えるように、引用符で囲む。 */
const tn = (s) =>
  s
    .split('.')
    .map((x) => {
      const q = low(x);
      return q[0] === '"' ? q : `"${q}"`;
    })
    .join('.');
const low = (s) =>
  s.replace(/"([^"]*)"|([\w$#@\u0080-\uffff]+)/g, (z, a, b) => {
    const n = a !== undefined ? (/[a-z]/.test(a) && /[A-Z]/.test(a) ? a : a.toLowerCase()) : b.toLowerCase();
    return a !== undefined || /[#@$]/.test(n) ? `"${n}"` : n;
  });
/** カラムに付けた制約と既定値。 */
function attrs(rest) {
  const r = rest.replace(/\bcomment\s+'(?:[^'\\]|''|\\.)*'/gi, '');
  const o = noStr(r);
  const d = /\bdefault\s+(?:on\s+null\s+(?:for\s+insert\s+only\s+)?)?/i.exec(o);
  let df = null;
  if (d) {
    const v = r.slice(d.index + d[0].length);
    const q = /^(N?'(?:[^']|'')*'|[-+]?[\w.$":]+)?\s*/i.exec(v)[0];
    const end = v[q.length] === '(' ? close(noStr(v), q.length) + 1 : q.length;
    df = rawExpr(v.slice(0, end));
  }
  const ck = /\bcheck\s*\(/i.exec(o);
  const rf = /\breferences\s+([^\s(]+)\s*(\([^)]*\))?/i.exec(r);
  return {
    pk: /\bprimary\s+key\b/i.test(o),
    nn: /\bnot\s+null\b/i.test(o),
    uq: /\bunique\b/i.test(o),
    df,
    ck: ck && rawExpr(r.slice(ck.index + ck[0].length - 1, close(o, ck.index + ck[0].length - 1) + 1)),
    ref: rf ? `references ${low(rf[1])} ${rf[2] ? low(rf[2]) : ''}` : '',
    id: /\bgenerated\s+(always|by\s+default)\s+(on\s+null\s+)?as\s+identity\b/i.test(o),
  };
}
function colDef(x) {
  const c = colParts(x);
  return (
    c &&
    [
      c.name,
      c.type,
      c.pk && 'primary key',
      c.nn && 'not null',
      c.uq && 'unique',
      c.df && `default ${c.df}`,
      c.ck && `check ${c.ck}`,
      c.ref,
      c.id && 'generated always as identity',
    ]
      .filter(Boolean)
      .join(' ')
  );
}
function colParts(x) {
  const m =
    /^\s*("[^"]+"|[\w$#@\u0080-\uffff]+)\s+([\w]+(?:\s+(?:varying|precision|raw|large\s+object))?)\s*(\([^)]*\))?([\s\S]*)$/i.exec(
      x,
    );
  if (!m) {
    return null;
  }
  let ty = m[2].replace(/\s+/g, '_').toLowerCase();
  let md = (m[3] || '')
    .replace(/\b(char|byte|octets|codeunits\d+|k|m|g)\b/gi, '')
    .replace(/(\d+)\s*[kmg]\b/gi, '$1')
    .replace(/\*/g, '38');
  if (/^\(\s*\)$/.test(md)) {
    md = '';
  }
  if (/^(int|integer|smallint|bigint|tinyint|mediumint|datetime|double|text|blob|boolean|bool|date)$/.test(ty)) {
    md = '';
  }
  if (ty === 'character_varying') {
    ty = 'varchar';
  }
  if (ty === 'double_precision') {
    ty = 'double precision';
  }
  return { name: low(m[1]).startsWith('"') ? low(m[1]) : `"${low(m[1])}"`, type: `${ty}${md}`, ...attrs(m[4]) };
}

/** Oracle・Db2 のトリガーとプロシージャ。 */
export function plBlock(sql) {
  const m = PLSQL.exec(sql);
  if (!m) {
    return null;
  }
  const kind = m[1].toLowerCase().replace(/\s+/g, ' ');
  const rest = sql.slice(m[0].length);
  const n = /^\s*([\w$#."\u0080-\uffff]+)/.exec(rest);
  if (!n) {
    return null;
  }
  const name = low(n[1]).replace(/"/g, '').split('.').pop();
  const body = rest.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ');
  if (kind === 'trigger') {
    const h = /\b(before|after|instead\s+of|no\s+cascade\s+before)\s+([\s\S]*?)\bon\s+([\w$#."\u0080-\uffff]+)/i.exec(
      body,
    );
    if (!h) {
      return null;
    }
    const nw = /\bnew(?:_table)?\s+(?:row\s+)?as\s+(\w+)|\bnew\s+(?!table\b)(\w+)(?=\s|$)/i.exec(
      /\breferencing\b[\s\S]*?\bfor\s+each\b/i.exec(body)?.[0] || '',
    );
    const N = nw?.[1] || nw?.[2] || 'new';
    const b = body.slice(h.index + h[0].length);
    const nv = {};
    for (const q of b.matchAll(
      new RegExp(`:?\\b${N}\\.("?[\\w$#\\u0080-\\uffff]+"?)\\s*:?=\\s*([^;,]+(?:\\([^)]*\\)[^;,]*)*)`, 'gi'),
    )) {
      const pre = b.slice(0, q.index);
      if (!/:=$/.test(q[0].slice(0, q[0].length - q[2].length).trim()) && !/\bset\b[^;]*$/i.test(pre)) {
        continue;
      }
      nv[low(q[1]).replace(/"/g, '')] = q[2]
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/\s+end$/i, '');
    }
    for (const q of b.matchAll(/\bselect\s+([\s\S]+?)\s+into\s+:new\.(\w+)\s+from\b/gi)) {
      nv[q[2].toLowerCase()] = q[1].trim().replace(/\s+/g, ' ');
    }
    return {
      kind,
      name,
      table: low(h[3]).replace(/"/g, '').split('.').pop(),
      schema: low(h[3]).replace(/"/g, '').split('.').at(-2) || '',
      io: /instead/i.test(h[1]) ? 1 : 0,
      ev: ['INSERT', 'UPDATE', 'DELETE'].filter((x) => new RegExp('\\b' + x + '\\b', 'i').test(h[2])).join('・'),
      nv,
      body: b,
    };
  }
  if (/^package/.test(kind)) {
    const o = [];
    const it = [...body.matchAll(/\b(procedure|function)\s+([\w$#]+)/gi)];
    if (kind === 'package') {
      return { kind, name, items: [] };
    }
    it.forEach((x, i) =>
      o.push({ name: x[2].toLowerCase(), body: body.slice(x.index, it[i + 1]?.index), at: x.index }),
    );
    return { kind, name, items: o };
  }
  if (/^type/.test(kind)) {
    return { kind, name, items: [] };
  }
  return { kind, name, items: [{ name, body, at: 0 }] };
}

void KW;
