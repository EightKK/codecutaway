// アノテーションの読み取りなど、結果の統合で共通に使う処理。

/** 値の位置に連結した文字列は、パラメーターとみなす。 */
export const litParam = (q) =>
  q.includes('{?}')
    ? q.replace(
        /(=|<>|!=|<|>|\bin\s*\(|\blike|\bbetween|\blimit|\boffset|\bthen|\belse)\s*('?)%?\{\?\}%?\2(?=\s|\)|,|;|$)/gi,
        '$1 ?',
      )
    : q;
export const simple = (n) => n.split('/').pop().replace(/\$/g, '.');
export const annName = (a) => a.t.split('/').pop().replace(/\$/g, '.');
export const MAPS = {
  GetMapping: 'GET',
  PostMapping: 'POST',
  PutMapping: 'PUT',
  DeleteMapping: 'DELETE',
  PatchMapping: 'PATCH',
  RequestMapping: null,
};
export const ENTRY = {
  Scheduled: '定期処理',
  Schedules: '定期処理',
  EventListener: 'イベント',
  TransactionalEventListener: 'イベント',
  KafkaListener: 'メッセージ受信',
  SqsListener: 'メッセージ受信',
  JmsListener: 'メッセージ受信',
  RabbitListener: 'メッセージ受信',
  PulsarListener: 'メッセージ受信',
  KafkaHandler: 'メッセージ受信',
  ApplicationModuleListener: 'イベント',
  PostConstruct: '起動時',
};
export const shortType = (t) => {
  let k = 0;
  while (t[k] === '[') {
    k++;
  }
  const b =
    { B: 'byte', C: 'char', D: 'double', F: 'float', I: 'int', J: 'long', S: 'short', Z: 'boolean', V: 'void' }[t[k]] ||
    t
      .slice(k + 1, -1)
      .split(/[/$]/)
      .pop();
  return b + '[]'.repeat(k);
};
/** トランザクションの設定（メソッド、クラス、親クラスの順）。r：参照のみ、p：伝播、i：分離レベル。 */
export const txOf = (l) => {
  const a = l.find((x) => /\/transaction\/(annotation\/)?Transactional$/.test(x.t));
  if (!a) {
    return null;
  }
  const v = (k) =>
    String(a.a[k]?.v ?? a.a[k]?.n ?? a.a[k] ?? '')
      .split('.')
      .pop();
  return {
    r: a.a.readOnly === true || a.a.readOnly === 1 || v('readOnly') === 'true' || v('readOnly') === '1' ? 1 : 0,
    p: v('propagation') || (/^(jakarta|javax)/.test(a.t) ? v('value') : '') || 'REQUIRED',
    i: v('isolation') || '',
  };
};
export const annText = (a) => {
  const v = Object.entries(a.a)
    .filter(([k]) =>
      /^(value|path|cron|fixedDelayString|fixedDelay|fixedRateString|name|kinou|level|readOnly|propagation|condition)$/.test(
        k,
      ),
    )
    .map(
      ([k, x]) =>
        (k === 'value' ? '' : k + '=') +
        (typeof x === 'object' && !Array.isArray(x)
          ? ''
          : []
              .concat(x)
              .map((q) => (typeof q === 'string' ? q.replace(/^L.*\/(.*);$/, '$1') : q))
              .join(', ')),
    );
  return '@' + annName(a) + (v.length ? '(' + v.join(', ') + ')' : '');
};
