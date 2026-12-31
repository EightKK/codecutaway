import { flowJava } from '../common/flow.js';

// Java のソースから、クラスとメソッドの位置・宣言・Javadoc を読み取る（tree-sitter）。
const TYPES = new Set([
  'class_declaration',
  'interface_declaration',
  'enum_declaration',
  'record_declaration',
  'annotation_type_declaration',
]);
function cleanDoc(t) {
  if (!t.startsWith('/**')) {
    return '';
  }
  let s = t
    .slice(3, -2)
    .split('\n')
    .map((l) => l.replace(/^\s*\*? ?/, ''))
    .join('\n');
  const tags = s.search(/^\s*@\w/m);
  let rest = '';
  if (tags >= 0) {
    rest = s.slice(tags);
    s = s.slice(0, tags);
  }
  const tidy = (x) =>
    x
      .replace(/\{@(?:link|linkplain|code|literal|value)\s*#?([^}]*)\}/g, '$1')
      .replace(/<\/?(p|ul|ol|li|b|i|pre|code|br|em|strong)\s*\/?>/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  return (tidy(s).trim() + (rest ? '\n' + tidy(rest).trim() : '')).replace(/\n{3,}/g, '\n\n');
}

export function scanJava(parser, text, path) {
  const tree = parser.parse(text);
  if (!tree) {
    return null;
  }
  const root = tree.rootNode;
  let pkg = '';
  const out = [];
  const fl = [];
  const doc = (n) => {
    let p = n.previousSibling;
    while (p && p.type === 'line_comment') {
      p = p.previousSibling;
    }
    return p && p.type === 'block_comment' ? cleanDoc(p.text) : '';
  };
  const head = (n, body) => {
    const e = body ? body.startIndex : n.endIndex;
    let b = n.startIndex;
    const md = n.namedChildren.find((x) => x.type === 'modifiers');
    if (md) {
      b = md.endIndex;
      for (const c of md.children) {
        if (!/annotation/.test(c.type) && !/comment/.test(c.type)) {
          b = c.startIndex;
          break;
        }
      }
    }
    return text
      .slice(b, e)
      .trim()
      .replace(/[;{]\s*$/, '');
  };
  const type = (n, outer) => {
    const name = n.childForFieldName('name')?.text;
    if (!name) {
      return;
    }
    const bin = outer ? outer + '$' + name : (pkg ? pkg.replace(/\./g, '/') + '/' : '') + name;
    const body = n.childForFieldName('body');
    const c = {
      bin,
      path,
      l: n.startPosition.row + 1,
      e: n.endPosition.row + 1,
      kind: n.type.replace('_declaration', ''),
      doc: doc(n),
      ms: [],
    };
    out.push(c);
    const params = n.childForFieldName('parameters');
    if (c.kind === 'record' && params) {
      c.rec = params.namedChildren
        .filter((x) => x.type.includes('parameter'))
        .map((x) => x.childForFieldName('name')?.text);
    }
    const members = [];
    const collect = (b) => {
      for (const m of b?.namedChildren || []) {
        if (m.type === 'enum_body_declarations') {
          collect(m);
        } else {
          members.push(m);
        }
      }
    };
    collect(body);
    for (const m of members) {
      if (TYPES.has(m.type)) {
        type(m, bin);
      } else if (
        m.type === 'method_declaration' ||
        m.type === 'constructor_declaration' ||
        m.type === 'compact_constructor_declaration'
      ) {
        const ps = m.childForFieldName('parameters');
        const pl = (ps?.namedChildren || []).filter(
          (x) => x.type === 'formal_parameter' || x.type === 'spread_parameter',
        );
        const b = m.childForFieldName('body');
        c.ms.push({
          n: m.type === 'method_declaration' ? m.childForFieldName('name')?.text : '<init>',
          pc: m.type[1] === 'o' && m.type.startsWith('compact') ? -1 : pl.length,
          pt: pl.map(
            (x) =>
              (x.childForFieldName('type')?.text || x.namedChildren.find((q) => /type/.test(q.type))?.text || '')
                .replace(/<.*>/s, '')
                .replace(/^.*\./, '') + (x.type === 'spread_parameter' ? '[]' : ''),
          ),
          l: m.startPosition.row + 1,
          nl: (m.childForFieldName('name')?.startPosition.row ?? m.startPosition.row) + 1,
          e: m.endPosition.row + 1,
          sig: head(m, b),
          ov: /@Override\b/.test(text.slice(m.startIndex, b ? b.startIndex : m.endIndex)) ? 1 : 0,
          doc: doc(m),
        });
        if (b) {
          fl.push({ a: b.startIndex, z: b.endIndex, o: c.ms[c.ms.length - 1] });
        }
      }
    }
  };
  for (const n of root.namedChildren) {
    if (n.type === 'package_declaration') {
      pkg = n.namedChildren.find((x) => /identifier/.test(x.type))?.text || '';
    }
  }
  for (const n of root.namedChildren) {
    if (TYPES.has(n.type)) {
      type(n, '');
    }
  }
  flowJava(root, fl);
  const err = root.hasError;
  tree.delete();
  return { classes: out, err };
}
