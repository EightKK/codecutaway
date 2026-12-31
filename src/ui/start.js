// 最初の画面。フォルダの選択を受け付ける。
import { licenseNote } from './license.js';
import { META, want } from '../common/filter.js';
import { addPicked, analyze, other, picked, setPicked, walkEntry, walkHandle } from './analyze.js';
import { add, app, h, num } from './dom.js';
import { allowed, dropRecent, keepLast, lastDir, recents } from './recent.js';

export function start(msg) {
  const sx = { msg };
  startDrop(sx);
  startPick(sx);
  startView(sx);
}

/** フォルダのドロップを受け付ける。 */
function startDrop(sx) {
  document.title = 'CodeCutaway';
  const drop = h('div', { cls: 'drop' });
  sx.last = undefined;
  sx.rec = [];
  const paint = () => {
    drop.replaceChildren();
    if (!picked.length) {
      add(drop, [
        h('button', { cls: 'btn pri', onclick: sx.pick }, 'フォルダを選択'),
        h('p', null, 'リポジトリのフォルダを選択するか、ここにドラッグしてください。'),
        sx.recentEl(),
      ]);
      return;
    }
    const every = picked.flatMap((x) => x.files);
    const all = every.filter((f) => !want.test(f.path) && !META.test(f.path));
    const c = (re) => all.filter((f) => re.test(f.path)).length;
    const cls = c(/\.class$/);
    const java = c(/\.java$/);
    const arc = c(/\.(jar|war|ear)$/i);
    const kinds = [
      ['Java', java],
      ['Python', c(/\.py$/)],
      ['クラスファイル', cls],
      ['jar・war', arc],
      ['Vue', c(/\.vue$/)],
      ['HTML・JSP', c(/\.(jspx?|jspf|tag|html?|xhtml|ftl)$/i)],
      ['TypeScript・JavaScript', c(/\.(ts|mts|js|mjs|jsx|tsx)$/)],
      ['XML', c(/\.xml$/)],
      ['SQL', c(/\.(sql|ddl|db2|pks|pkb|prc|trg)$/i)],
      ['テスト', every.filter((f) => want.test(f.path) && !META.test(f.path)).length],
    ].filter((x) => x[1]);
    add(drop, [
      h(
        'table',
        { cls: 't', style: 'text-align:left' },
        h(
          'tr',
          null,
          ['フォルダ', ...kinds.map((x) => x[0])].map((x) => h('th', null, x)),
        ),
        h(
          'tr',
          null,
          h('td', null, picked.map((x) => x.name).join('、')),
          kinds.map((x) => h('td', null, num(x[1]))),
        ),
      ),
      java && !cls && !arc
        ? h(
            'p',
            { cls: 'err' },
            'クラスファイルがないため、Java を解析できません。Maven または Gradle でビルドしてから、フォルダを選択し直してください。',
          )
        : null,
      h(
        'p',
        null,
        h('button', { cls: 'btn pri', disabled: !all.length, onclick: analyze }, '解析を開始'),
        ' ',
        h('button', { cls: 'btn', onclick: sx.pick }, 'フォルダを追加'),
        ' ',
        h(
          'button',
          {
            cls: 'btn',
            onclick: () => {
              setPicked([]);
              paint();
            },
          },
          '選択を解除',
        ),
      ),
    ]);
  };
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add('ov');
  };
  drop.ondragleave = () => drop.classList.remove('ov');
  drop.ondrop = async (e) => {
    e.preventDefault();
    drop.classList.remove('ov');
    const es = [...e.dataTransfer.items]
      .map((i) => [i.webkitGetAsEntry?.(), i.getAsFileSystemHandle?.()?.catch(() => null)])
      .filter(([x]) => x?.isDirectory);
    try {
      // ファイルを直接開いた画面では webkitGetAsEntry から読み取れないため、getAsFileSystemHandle を優先する。
      for (const [d, q] of es) {
        sx.reading(d.name);
        const files = [];
        const hd = await q;
        if (hd) {
          keepLast((sx.last = hd));
          await walkHandle(hd, '', files);
        } else {
          await walkEntry(d, '', files);
        }
        await addPicked(d.name, files, hd);
      }
      paint();
    } catch {
      paint();
      add(drop, [
        h(
          'p',
          { cls: 'err', role: 'alert' },
          'ドラッグしたフォルダを読み取れません。「フォルダを選択」から選択してください。',
        ),
      ]);
    }
  };
  Object.assign(sx, { drop, paint });
}

/** フォルダの選択と、前回のフォルダの再解析を準備する。 */
function startPick(sx) {
  const { drop, paint } = sx;
  Object.assign(sx, { pick, recentEl });
  const reading = (n) => drop.replaceChildren(h('p', null, `「${n}」のファイルを確認中です。`));
  sx.reading = reading;
  async function pick() {
    if (window.showDirectoryPicker) {
      let d;
      const open = (o) => showDirectoryPicker({ mode: 'read', id: 'codecutaway', ...o });
      try {
        d = await open(sx.last ? { startIn: sx.last } : {}).catch((e) => {
          if (e.name === 'AbortError' || !sx.last) {
            throw e;
          }
          return open({});
        });
      } catch (e) {
        if (e.name === 'AbortError') {
          return;
        }
        return fallback();
      }
      keepLast((sx.last = d));
      reading(d.name);
      try {
        const files = [];
        await walkHandle(d, '', files);
        await addPicked(d.name, files, d);
        paint();
      } catch {
        paint();
        add(drop, [
          h(
            'p',
            { cls: 'err', role: 'alert' },
            `「${d.name}」を読み取れません。フォルダの場所とアクセス権を確認してから、選択し直してください。`,
          ),
        ]);
      }
    } else {
      fallback();
    }
  }
  /** 前回までに解析したフォルダの一覧。フォルダの選択画面を開かずに解析する。 */
  function recentEl() {
    if (!sx.rec.length) {
      return null;
    }
    return h(
      'div',
      { cls: 'rec' },
      h('h2', null, '最近解析したフォルダ'),
      h(
        'table',
        { cls: 't' },
        sx.rec.map((x) => {
          const nm = x.hs.map((d) => d.name).join('、');
          return h(
            'tr',
            null,
            h('td', null, nm),
            h('td', { cls: 'sub' }, new Date(x.at).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' })),
            h(
              'td',
              null,
              h('button', { cls: 'btn', 'aria-label': `「${nm}」の解析を開始`, onclick: () => again(x) }, '解析を開始'),
              ' ',
              h(
                'button',
                {
                  cls: 'btn',
                  'aria-label': `「${nm}」を一覧から削除`,
                  onclick: async () => {
                    await dropRecent(x.hs);
                    sx.rec = await recents();
                    paint();
                  },
                },
                '一覧から削除',
              ),
            ),
          );
        }),
      ),
    );
  }
  async function again(x) {
    const ng = (m) => {
      setPicked([]);
      paint();
      add(drop, [h('p', { cls: 'err', role: 'alert' }, m)]);
    };
    try {
      if (!(await allowed(x.hs))) {
        return ng(
          'フォルダの読み取りが許可されていません。もう一度「解析を開始」を選択し、ブラウザの確認画面で許可してください。',
        );
      }
      setPicked([]);
      for (const d of x.hs) {
        reading(d.name);
        const files = [];
        await walkHandle(d, '', files);
        await addPicked(d.name, files, d);
      }
      sx.last = x.hs[0];
      keepLast(sx.last);
      analyze();
    } catch (e) {
      ng(
        e.name === 'NotFoundError'
          ? 'フォルダが見つかりません。移動または削除された可能性があります。「フォルダを選択」から選択し直してください。'
          : 'フォルダを読み取れません。「フォルダを選択」から選択し直してください。',
      );
    }
  }
  function fallback() {
    const i = h('input', { type: 'file', webkitdirectory: true, multiple: true, id: 'dir', style: 'display:none' });
    i.onchange = async () => {
      const fs = [...i.files];
      const name = fs[0]?.webkitRelativePath.split('/')[0] || '';
      const files = [];
      for (const f of fs) {
        const p = f.webkitRelativePath.split('/').slice(1);
        const dirs = p.slice(0, -1);
        let q = '';
        let ok = true;
        for (const x of dirs) {
          q = q ? q + '/' + x : x;
          if (!want.dir(x, q)) {
            ok = false;
            break;
          }
        }
        const path = p.join('/');
        if (ok && want.file(path)) {
          files.push({ path, file: async () => f });
        } else if (ok) {
          other(files, path);
        }
      }
      await addPicked(name, files);
      paint();
    };
    document.body.append(i);
    i.click();
    i.remove();
  }
}

/** 最初の画面を表示する。 */
function startView(sx) {
  const { msg, drop, paint } = sx;

  app.replaceChildren(
    h(
      'div',
      { cls: 'start' },
      h(
        'div',
        { cls: 'in' },
        h('h1', null, 'CodeCutaway'),
        h(
          'p',
          { cls: 'lead' },
          'Web アプリのソースコードを解析し、画面からテーブルまでのつながりをメソッド単位で表示します。',
        ),
        drop,
        msg ? h('div', { cls: 'err' }, msg) : null,
        h('h2', null, '解析の対象'),
        h(
          'table',
          { cls: 't', style: 'text-align:left' },
          [
            [
              '画面',
              [
                [
                  'JavaScript・TypeScript',
                  'Vue（Composition API・Options API、Vuex・Pinia、Nuxt）、jQuery・Ajax、HTML',
                ],
                ['Java', 'JSP（タグファイル、Tiles、SiteMesh）、JSF、Thymeleaf、GWT（UiBinder）、SmartGWT'],
                ['Python', 'Flet、Streamlit、Jinja2・Django のテンプレート'],
              ],
            ],
            [
              'サーバー',
              [
                [
                  'Java',
                  'Spring（MVC・WebFlux・Batch・AOP・GraphQL・メッセージ・HTTP クライアント・XML の設定）、Servlet、Struts 1・2、JAX-RS、GWT-RPC、RequestFactory',
                ],
                [
                  'Python',
                  'FastAPI、Flask、Django（REST framework を含む）、AWS Lambda（SAM・Serverless Framework の定義）、コマンド、定期処理',
                ],
                ['TypeScript', 'Nuxt の server'],
              ],
            ],
            [
              'DB アクセス',
              [
                [
                  'Java',
                  'jOOQ、MyBatis、MyBatis-Plus、iBATIS、JPA・Hibernate（JPQL・HQL・hbm.xml）、Querydsl、Spring Data、JdbcTemplate・JdbcClient、JDBC、R2DBC',
                ],
                [
                  'Python',
                  'SQLAlchemy・SQLModel、Django ORM、Tortoise ORM、aiosql、psycopg・oracledb・ibm_db・asyncpg・sqlite3 などで実行する SQL、pandas の読み込みと出力（SQL・テーブル・ファイル）',
                ],
                ['TypeScript', 'Drizzle、Prisma'],
              ],
            ],
            [
              'データベース',
              [
                [
                  '',
                  'PostgreSQL、Oracle、Db2、MySQL の DDL と SQL、SQL Server のテーブルの定義、Prisma のスキーマ、Alembic のマイグレーション',
                ],
              ],
            ],
            [
              'テスト',
              [
                ['Java', 'JUnit 3〜5、TestNG（MockMvc、WebTestClient、TestRestTemplate、REST Assured、Mockito）'],
                ['Python', 'pytest、unittest'],
                ['JavaScript・TypeScript', 'Playwright、Cypress、Vitest、Jest'],
              ],
            ],
          ].flatMap(([a, l]) =>
            l.map(([g, b], i) =>
              h(
                'tr',
                null,
                i ? null : h('th', { style: 'white-space:nowrap', rowspan: l.length }, a),
                g ? h('td', { style: 'white-space:nowrap' }, g) : null,
                h('td', g ? null : { colspan: 2 }, b),
              ),
            ),
          ),
        ),
        h('h2', null, '準備'),
        h(
          'ul',
          null,
          h(
            'li',
            null,
            'Java は、コンパイル済みのクラスファイル（target/classes など）も使用します。先にビルドしてください。クラスファイルがない場合は、jar・war をフォルダに含めても解析できます。',
          ),
          h(
            'li',
            null,
            'Python は、ソースだけで解析できます。引数と戻り値に型ヒントがあるほど、呼び出し先を正確に特定できます。',
          ),
          h(
            'li',
            null,
            'Java のテストを解析する場合は、テストもコンパイルしてください（Maven は mvn test-compile、Gradle は gradle testClasses）。',
          ),
          h(
            'li',
            null,
            'テーブルの日本語論理名は、DDL の COMMENT 文から取得します。CREATE TABLE と COMMENT 文を含む SQL ファイルを、フォルダに含めてください。',
          ),
          h('li', null, '画面とサーバーのリポジトリが分かれている場合は、「フォルダを追加」で両方を選択してください。'),
          h('li', null, 'Chrome または Edge の使用を推奨します。'),
        ),
        h('h2', null, 'ソースコードの取り扱い'),
        h(
          'p',
          { style: 'margin:0' },
          '解析はすべてこのブラウザの中で行います。ソースコードを外部に送信しません。「最近解析したフォルダ」には、フォルダの場所だけを、このブラウザに保存します。',
        ),
        licenseNote(),
      ),
    ),
  );
  paint();
  lastDir().then((d) => {
    sx.last ||= d;
  });
  recents().then((l) => {
    sx.rec = l;
    if (l.length && !picked.length && drop.isConnected) {
      paint();
    }
  });
}
