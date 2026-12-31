// 画面の起動。保存した解析結果があれば表示し、なければフォルダの選択画面を表示する。
import { aiAllText } from './ui/ai-all.js';
import { aiText } from './ui/ai.js';
import { analyze, setPicked } from './ui/analyze.js';
import { confDialog } from './ui/diagnosis.js';
import { compare } from './ui/diff-compare.js';
import { readSaved } from './ui/diff.js';
import { $, app, b64, gunzip } from './ui/dom.js';
import { valueEl } from './ui/expr.js';
import { addTargets, impactOf, targets } from './ui/impact.js';
import { G, S, index, withG } from './ui/model.js';
import { queriesOf } from './ui/query.js';
import { embed } from './ui/save.js';
import { mermaid, seqModel } from './ui/sequence.js';
import { focus, marks, openTab, show } from './ui/shell.js';
import { start } from './ui/start.js';
import { movesOf, stateCols, stateMermaid } from './ui/state.js';
import { commands, testsOf } from './ui/tests.js';
import { lockOrder, timeline } from './ui/transaction.js';
import { colOps, exOf, opsOf, updatesOf, uses } from './ui/updates.js';

window.__codecutaway = {
  confDialog,
  testsOf,
  commands,
  addTargets,
  targets,
  impactOf,
  movesOf,
  stateCols,
  stateMermaid,
  timeline,
  lockOrder,
  queriesOf,
  aiText,
  aiAllText,
  focus,
  openTab,
  marks,
  valueEl,
  exOf,
  uses,
  seqModel,
  mermaid,
  compare,
  readSaved,
  index,
  withG,
  start,
  embed,
  show,
  get G() {
    return G;
  },
  S,
  opsOf,
  colOps,
  updatesOf,
  analyze,
  setPicked: (p) => {
    setPicked(p);
  },
};

(async () => {
  const t = $('p-data').textContent;
  if (t) {
    try {
      app.textContent = '読み込み中です。';
      show(JSON.parse(new TextDecoder().decode(await gunzip(b64(t)))));
      return;
    } catch (e) {
      start('解析結果を読み込めません。\n' + e);
      return;
    }
  }
  start();
})();
