// 差分比較に使用する、コメントと空白を除いたソースコード。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bodyText, codeText } from '../../src/ui/code-text.js';

const same = (file, a, b) => assert.equal(codeText(a, file), codeText(b, file));
const differs = (file, a, b) => assert.notEqual(codeText(a, file), codeText(b, file));

describe('差分比較のソースコード', () => {
  it('コメントと空白の変更を除く', () => {
    same('a.ts', 'f(1, 2) // 前', 'f( 1,\n  2 ) /* 後 */');
    same('A.java', `c == '"' // 前`, `c == '"'`);
    same('a.vue', '<p>a</p><!-- 前 -->', '<p>a</p>');
    same('a.py', 'x = 1 # 前', 'x = 1\n# 後\n');
    same('a.py', 'f(a, # 前\n  b)', 'f(a, b)');
    same('a.py', 'x = a + \\\n  b', 'x = a + b');
  });

  it('文字列の中の空白とコメントの記号を比較する', () => {
    differs('a.ts', "f('a  b')", "f('a b')");
    differs('a.ts', 'f(`a // 1`)', 'f(`a // 2`)');
    differs('a.ts', 'x = /https?:\\/\\//.test(a)', 'x = /https?:\\/\\//.test(b)');
    differs('A.java', '"""\n  a  b"""', '"""\n  a b"""');
    differs('a.py', 'x = "# 1"', 'x = "# 2"');
    differs('a.py', "x = 'a  b'", "x = 'a b'");
  });

  it('Python の整数の除算とインデントを比較する', () => {
    differs('a.py', 'x = a // 2', 'x = a // 3');
    differs('a.py', 'if a:\n    b()\n    c()', 'if a:\n    b()\nc()');
    same('a.py', 'if a:\n    b()\n    c()', 'if a:\n  b()\n\n  c()');
  });

  it('宣言を除いた部分を取り出す', () => {
    assert.equal(
      bodyText('def f(a={}):\n    return a\n', 'a.py'),
      bodyText('def f(a={}, b=1):\n    return a\n', 'a.py'),
    );
    assert.equal(bodyText('int f(int a) { return 1; }', 'A.java'), bodyText('int f() { return 1; }', 'A.java'));
  });
});
