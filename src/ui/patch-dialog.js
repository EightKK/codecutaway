// 影響調査に、Git・SVN・CVS の差分で変更した要素を追加する画面。
import { h, num } from './dom.js';
import { decodeDiff } from './patch.js';
import { mapDiff } from './patch-map.js';
import { title } from './kinds.js';
import { G, S } from './model.js';
import { sel } from './navigate.js';
import { copyText } from './tests.js';

/** 差分を作成するコマンドと説明。 */
const TOOLS = {
  git: [
    'Git',
    'git diff --merge-base main --output=changes.diff',
    'リポジトリのフォルダで実行します。main は、比較するブランチの名前に置き換えてください。コミットしていない変更も含みます。追加したファイルを含めるには、先に git add を実行してください。',
  ],
  svn: [
    'SVN',
    'svn diff > changes.diff',
    '作業コピーのフォルダで実行します。コミットしていない変更が対象です。以前のリビジョンと比較する場合は、「svn diff -r 123」のように番号を指定してください。追加したファイルを含めるには、先に svn add を実行してください。Windows では、PowerShell ではなくコマンドプロンプトで実行してください。',
  ],
  cvs: [
    'CVS',
    'cvs diff -u -N > changes.diff',
    '作業フォルダで実行します。コミットしていない変更が対象です。以前の版と比較する場合は、「cvs diff -u -N -r タグ名」のように指定してください。追加したファイルを含めるには、先に cvs add を実行してください。Windows では、PowerShell ではなくコマンドプロンプトで実行してください。',
  ],
};

/** 差分の指定。done には、対応付けの結果を渡す。 */
export function patchDialog(done) {
  const err = h('p', { cls: 'err', role: 'alert', hidden: true });
  const say = (m) => {
    err.textContent = m;
    err.hidden = !m;
  };
  const ta = h('textarea', {
    cls: 'aix ptt',
    'aria-label': '差分',
    placeholder: 'git diff・svn diff・cvs diff の出力を貼り付けるか、ファイルをドラッグしてください。',
    spellcheck: 'false',
    oninput: () => say(''),
  });
  let name = '';
  const file = h('input', {
    type: 'file',
    accept: '.diff,.patch,.txt',
    id: 'difffile',
    style: 'display:none',
    onchange: () => file.files[0] && load(file.files[0]),
  });
  const load = async (f) => {
    file.value = '';
    try {
      ta.value = decodeDiff(new Uint8Array(await f.arrayBuffer()));
      ta.scrollTop = 0;
      name = f.name;
      say('');
    } catch (e) {
      say(`「${f.name}」を読み取れません。（${e?.message || e}）`);
    }
  };
  ta.ondragover = (e) => {
    e.preventDefault();
  };
  ta.ondrop = (e) => {
    const f = e.dataTransfer.files[0];
    if (f) {
      e.preventDefault();
      load(f);
    }
  };
  const run = (e) => {
    const b = e.target;
    if (!ta.value.trim()) {
      say('差分を指定してください。');
      ta.focus();
      return;
    }
    b.disabled = true;
    // 大きい差分では時間がかかるため、ボタンの表示を更新してから処理する
    setTimeout(() => {
      try {
        const r = mapDiff(ta.value);
        if (!r.files) {
          say('差分を読み取れません。git diff・svn diff・cvs diff -u の出力を、省略せずに指定してください。');
        } else if (!r.targets.length && !r.rows.length) {
          say(`影響調査の対象になる変更はありません。${skipText(r)}`);
        } else {
          d.close();
          done({ ...r, name });
          return;
        }
      } catch (x) {
        say(`差分を処理できません。（${x?.message || x}）`);
      }
      b.disabled = false;
    }, 20);
  };
  const how = h('div');
  const showHow = () => {
    const [, command, note] = TOOLS[(S.vcs ??= 'git')];
    const cp = h(
      'button',
      { cls: 'btn', onclick: () => copyText(command, cp, 'コマンドをコピー') },
      'コマンドをコピー',
    );
    how.replaceChildren(
      h(
        'div',
        { cls: 'ptc' },
        h(
          'span',
          { cls: 'sw', role: 'group', 'aria-label': 'バージョン管理の種類' },
          Object.entries(TOOLS).map(([k, [t]]) =>
            h(
              'button',
              {
                'aria-pressed': S.vcs === k ? 'true' : 'false',
                onclick: () => {
                  S.vcs = k;
                  showHow();
                  how.querySelector('[aria-pressed="true"]').focus();
                },
              },
              t,
            ),
          ),
        ),
        h('code', null, command),
        cp,
      ),
      h('p', { cls: 'sub' }, note),
    );
  };
  showHow();
  const d = h(
    'dialog',
    { cls: 'aid ptd' },
    h('h2', null, 'Git・SVN・CVS の差分から追加'),
    h(
      'p',
      { cls: 'sub' },
      '変更した行を含むメソッド・SQL・画面・テーブルなどを、調査の対象に追加します。差分の変更後と同じ状態のソースを解析しておいてください。差分は外部に送信しません。',
    ),
    how,
    ta,
    file,
    err,
    h(
      'div',
      { cls: 'act' },
      h('button', { cls: 'btn', onclick: () => file.click() }, '差分のファイルを選択'),
      h('span', { cls: 'sp' }),
      h('button', { cls: 'btn', onclick: () => d.close() }, '戻る'),
      h('button', { cls: 'btn pri', onclick: run }, '対象を追加'),
    ),
  );
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
  ta.focus();
}

/** 対象にしなかった変更の件数。 */
export function skipText({ skip }) {
  const l = [
    ['テストコード', skip.test],
    ['文書・スタイル・画像など', skip.other],
    ['コメント・空白・import・ファイル名だけの変更', skip.same],
  ].filter((x) => x[1]);
  return l.length ? `対象外のファイル：${l.map(([t, n]) => `${t} ${num(n)} 件`).join('、')}` : '';
}

const place = (r) => r.f + (r.l ? `:${r.l}` : '');
const nameOf = (u) =>
  G.N.has(u.id)
    ? title(G.N.get(u.id))
    : u.id
        .slice(2)
        .split(/[./](?=[^./]*$)/)
        .pop();
const userName = (u) => (u.id.startsWith('f:') ? u.f.split('/').pop() : nameOf(u));

/** 確認が必要な変更の表。add は、参照しているクラス・ファイルを対象に追加する処理。 */
export function patchTable(rows, add) {
  return h(
    'table',
    null,
    h(
      'thead',
      null,
      h(
        'tr',
        null,
        ['変更した箇所', '変更の内容', '確認する内容', '参照しているクラス・ファイル'].map((x) => h('th', null, x)),
      ),
    ),
    h(
      'tbody',
      null,
      rows.map((r) => {
        const known = (r.users || []).filter((u) => u.known);
        return h(
          'tr',
          { cls: 'tp' },
          h('td', null, place(r)),
          h(
            'td',
            null,
            r.t
              ? h('code', { cls: 'sq' }, r.t)
              : r.id
                ? h('button', { cls: 'lnk', onclick: () => sel(r.id) }, title(G.N.get(r.id)))
                : '',
            r.old ? h('div', { cls: 'sub' }, `変更前の ${num(r.old)} 行目`) : null,
          ),
          h('td', null, r.m),
          h(
            'td',
            null,
            r.users?.length
              ? [
                  h('div', null, r.users.map(userName).join('、')),
                  known.length
                    ? h(
                        'button',
                        { cls: 'lnk', onclick: () => add(known.map((u) => u.id)) },
                        `${num(known.length)} 件を対象に追加`,
                      )
                    : null,
                ]
              : '',
          ),
        );
      }),
    ),
  );
}

/** 出力する表。[見出し, 行] */
export const patchOut = (rows) => [
  ['ファイル', '行', '変更の内容', '確認する内容', '参照しているクラス・ファイル'],
  rows.map((r) => [
    r.f,
    r.l || '',
    r.t || (r.id ? title(G.N.get(r.id)) : ''),
    r.m,
    (r.users || []).map(userName).join('\n'),
  ]),
];
