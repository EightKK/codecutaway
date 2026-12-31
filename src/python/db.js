// Python の DB アクセス。SQL 文字列、SQLAlchemy、Django のモデルなどを扱う。
import { F } from './ast.js';
import { uni } from './common.js';
import { defineDbCalls, defineModelCreate, defineStatements, defineTransactions } from './db-calls.js';
import { defineDjango, defineDjangoMethods, defineForms, defineSave } from './db-django.js';
import {
  defineMigrations,
  defineModelFields,
  defineModelNames,
  defineModelScan,
  defineTableDefs,
  prepareModels,
} from './db-models.js';
import { defineOperators, defineRelations, defineRows, defineWrites } from './db-rows.js';
import { defineQueryRun, defineResults, defineSql, defineSqlAlchemy, defineSqlAlchemyChain } from './db-sqlalchemy.js';

export function pyDb(P) {
  const cx = { P };
  defineBasics(cx);
  defineModelNames(cx);
  defineModelScan(cx);
  defineModelFields(cx);
  prepareModels(cx);
  defineTableDefs(cx);
  defineMigrations(cx);
  defineRows(cx);
  defineRelations(cx);
  defineWrites(cx);
  defineSql(cx);
  defineSqlAlchemy(cx);
  defineQueryRun(cx);
  defineSqlAlchemyChain(cx);
  defineResults(cx);
  defineDjango(cx);
  defineDjangoMethods(cx);
  defineSave(cx);
  defineForms(cx);
  defineOperators(cx);
  defineDbCalls(cx);
  defineStatements(cx);
  defineModelCreate(cx);
  defineTransactions(cx);
}

/** 引数の取得など、共通の処理を用意する。 */
function defineBasics(cx) {
  const { P } = cx;

  const { T, mk, Tx, strOf, uni: U } = P;
  void U;
  void uni;
  const S1 = (v) => (v ? P.str1(v) : null);
  const cs = () => P.cs();
  const push = P.push;
  const kwN = (m, c, k) =>
    (F(c, 'arguments')?.c || []).find((x) => x.t === 'keyword_argument' && Tx(m, F(x, 'name')) === k);
  const kwV = (m, c, k) => {
    const x = kwN(m, c, k);
    return x ? F(x, 'value') : null;
  };
  const posN = (c) => (F(c, 'arguments')?.c || []).filter((x) => x.t !== 'keyword_argument' && !/splat/.test(x.t));
  const fnT = (m, c) => (c?.t === 'call' ? Tx(m, F(c, 'function')) : '');
  const op = (t, o, l, x) => push('ops', { v: { K: new Set(['T:' + t]) }, op: o, l, n: 'テーブル操作', ...x });
  const col = (t, c, l, w, x) => push('cols', { t, c, l, ...(w ? { w } : {}), ...x });
  P.op = op;
  P.colr = col;
  const model = (c) => c?.model || null;
  P.modelOf = model;
  Object.assign(cx, { T, mk, Tx, strOf, S1, cs, push, kwN, kwV, posN, fnT, op, col, model });
}
