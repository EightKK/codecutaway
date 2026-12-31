// DB アクセスのメソッドと操作の対応。

// jOOQ のメソッド名と、引数のテーブルへの操作
export const R = 'R';
export const C = 'C';
export const UP = 'U';
export const D = 'D';
export const JOOQ_OP = new Map(
  Object.entries({
    from: R,
    join: R,
    innerJoin: R,
    leftJoin: R,
    leftOuterJoin: R,
    rightJoin: R,
    rightOuterJoin: R,
    fullJoin: R,
    fullOuterJoin: R,
    crossJoin: R,
    naturalJoin: R,
    naturalLeftOuterJoin: R,
    straightJoin: R,
    leftSemiJoin: R,
    leftAntiJoin: R,
    crossApply: R,
    outerApply: R,
    selectFrom: R,
    fetchExists: R,
    fetchCount: R,
    fetch: R,
    fetchOne: R,
    fetchSingle: R,
    fetchOptional: R,
    fetchAny: R,
    fetchStream: R,
    fetchLazy: R,
    fetchByExample: R,
    selectQuery: R,
    using: R,
    usingTable: R,
    table: R,
    insertInto: C,
    insertQuery: C,
    loadInto: C,
    mergeInto: C + UP,
    update: UP,
    updateQuery: UP,
    deleteFrom: D,
    delete: D,
    deleteQuery: D,
    truncate: D,
    truncateTable: D,
  }),
);
export const REC_OP = { __proto__: null, store: C + UP, insert: C, update: UP, merge: C + UP, delete: D, refresh: R };
export const BATCH_OP = {
  __proto__: null,
  batchStore: C + UP,
  batchInsert: C,
  batchUpdate: UP,
  batchDelete: D,
  batchMerge: C + UP,
  executeInsert: C,
  executeUpdate: UP,
  executeDelete: D,
};
export const TABLEISH = /^\[*Lorg\/jooq\/(Table|TableLike);$/;
export const JDBC = /^(org\/springframework\/(jdbc\/(core|object)|r2dbc\/core)\/|java\/sql\/)/;
// JPA・Hibernate の操作
export const EM =
  /^(javax|jakarta)\/persistence\/EntityManager$|^org\/hibernate\/(Session|StatelessSession|SharedSessionContract|classic\/Session|engine\/spi\/SessionImplementor|query\/QueryProducer|query\/CommonQueryContract|SessionFactory)$|^org\/springframework\/orm\/(jpa\/Jpa|hibernate\d?\/Hibernate)(Template|Operations|DaoSupport)$/;
export const EMQ =
  /^(javax|jakarta)\/persistence\/(TypedQuery|Query|StoredProcedureQuery)$|^org\/hibernate\/(query\/(Query|NativeQuery|SelectionQuery|MutationQuery)|Query|SQLQuery|ScrollableResults)$/;
export const EM_OP = {
  __proto__: null,
  persist: 'C',
  save: 'C',
  insert: 'C',
  replicate: 'C',
  saveOrUpdate: 'CU',
  saveOrUpdateAll: 'CU',
  merge: 'CU',
  update: 'U',
  remove: 'D',
  delete: 'D',
  deleteAll: 'D',
  find: 'R',
  get: 'R',
  load: 'R',
  getReference: 'R',
  loadAll: 'R',
  refresh: 'R',
  createCriteria: 'R',
  byId: 'R',
  findAll: 'R',
};
export const CRIT =
  /^(javax|jakarta)\/persistence\/criteria\/(CriteriaQuery|AbstractQuery|Subquery|CriteriaUpdate|CriteriaDelete|CommonAbstractCriteria)$/;
// 文字列の ID や、画面・フレームワークとの連携のために、呼び出しを残すクラス
export const EXT =
  /^org\/apache\/ibatis\/session\/SqlSession$|SqlSession(Template|Operations|DaoSupport)$|SqlMap(Client|Executor|ClientTemplate|ClientOperations|Session)$|^jp\/terasoluna\/fw\/dao\/\w*DAO$|\/servlet\/(ServletRequest|ServletContext|http\/HttpServletRequest|http\/HttpServletResponse|RequestDispatcher)$|^org\/apache\/struts\/action\/ActionMapping$|^com\/(google\/gwt|smartgwt|extjs\/gxt|sencha\/gxt|gwtext|github\/gwtbootstrap|gwtplatform)\/|^org\/(gwtbootstrap3|gwtproject)\/|^gwt\/material\/|^org\/springframework\/(batch\/|web\/(client|service\/invoker|reactive\/function|servlet\/function)\/|kafka\/core\/|amqp\/|jms\/core\/|cloud\/stream\/function\/)|^com\/baomidou\/mybatisplus\/([\w/]*\/)?(conditions|toolkit)\/|^com\/querydsl\/(jpa|sql|core)\/|^io\/awspring\/cloud\/sqs\/|^(java\/net\/http\/HttpRequest|okhttp3\/Request)|^com\/google\/web\/bindery\//;
const setterCache = new WeakMap();
/** 引数をフィールドに代入するだけのメソッドなら、フィールド名を返す。 */
export function setterOf(c, m) {
  if (!m?.code) {
    return null;
  }
  let r = setterCache.get(m);
  if (r !== undefined) {
    return r;
  }
  r = null;
  const v = c.view;
  const [a, b] = m.code;
  if (!(m.acc & 8) && b - a <= 9 && v.getUint8(a) === 42) {
    const o1 = v.getUint8(a + 1);
    if (o1 === 27 || o1 === 31 || o1 === 35 || o1 === 39 || o1 === 43) {
      if (v.getUint8(a + 2) === 181) {
        const o2 = v.getUint8(a + 5);
        if (o2 === 177 || (o2 === 42 && v.getUint8(a + 6) === 176)) {
          r = { f: c.cp.ref(v.getUint16(a + 3)).n, flu: o2 === 42 };
        }
      }
    }
  }
  setterCache.set(m, r);
  return r;
}

export const WRITES = /^(store|insert|update|merge)$/;
export const rop = (n, x) => (n === 'store' ? (x?.nr ? C : x?.lo ? UP : C + UP) : REC_OP[n]);
