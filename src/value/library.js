// 標準ライブラリーなどのメソッドを、画面に表示する式に変換する。
import { NEXT } from '../common/next.js';
import { S, WHEN, cv, jq } from './common.js';

/** 認証・HTTP・トランザクションなど、フレームワークのメソッドを式にする。 */
export function libFramework(lx) {
  const { e, d, self } = lx;

  const s = (x) => self.tx(x, d + 1);
  const n = e.n;
  const o = e.o || '';
  const a = e.a.flatMap((x) => (cv(x)?.k === 'arr' && e.a.length === 1 ? cv(x).a : [x]));
  const r = e.r ? s(e.r) : '';
  const a0 = a[0] ? s(a[0]) : '';
  const q = (x) => x.replace(/^「(.*)」$/, '$1');
  const is = (re) => re.test(o);
  const par = (x, y) => `${x}（${y}）`;
  // 認証・HTTP
  if (/(^|\/)(security|jwt|oauth2|shiro|auth0|keycloak)\//.test(o) || /\/Principal$|\/JWTClaimsSet$/.test(o)) {
    const u = {
      __proto__: null,
      getSubject: 'ログイン利用者の ID',
      getName: 'ログイン利用者の名前',
      getUsername: 'ログイン利用者の名前',
      getPrincipal: 'ログイン利用者',
      getAuthentication: 'ログイン利用者の認証情報',
      getAuthorities: 'ログイン利用者の権限',
      getDetails: 'ログイン利用者の認証情報',
      getCredentials: 'ログイン利用者の認証情報',
      getToken: 'ログイン利用者のトークン',
      getTokenValue: 'ログイン利用者のトークン',
      getId: 'ログイン利用者のトークンの ID',
      getClaims: 'ログイン利用者のトークンの項目',
      getExpiresAt: 'トークンの有効期限',
      getIssuedAt: 'トークンの発行日時',
      isAuthenticated: 'ログイン済みか',
    }[n];
    if (u) {
      return u;
    }
    if (/^getClaim/.test(n) && a0) {
      return `ログイン利用者のトークンの ${a0}`;
    }
    if (n === 'encode' && a0) {
      return par(a0, 'ハッシュ化');
    }
    if (n === 'matches' && a[1]) {
      return `${a0} がパスワード（ハッシュ値）と一致する`;
    }
  }
  if (/\/RequestContextHolder$/.test(o)) {
    return '処理中の HTTP リクエスト';
  }
  if (/\/ServletRequestAttributes$/.test(o) && /^getRequest$/.test(n)) {
    return '処理中の HTTP リクエスト';
  }
  if (/ServletRequest$/.test(o)) {
    const u = {
      __proto__: null,
      getMethod: 'リクエストの HTTP メソッド',
      getRequestURI: 'リクエストの URL',
      getRequestURL: 'リクエストの URL',
      getServletPath: 'リクエストの URL',
      getQueryString: 'リクエストのクエリ文字列',
    }[n];
    if (u) {
      return u;
    }
    if (n === 'getAttribute') {
      return `リクエストの属性 ${a0}`;
    }
  }
  if (/\/TransactionSynchronizationManager$/.test(o) && /^is(Synchronization|ActualTransaction)Active$/.test(n)) {
    return 'トランザクションの実行中';
  }
  if (/\/(ProceedingJoinPoint|JoinPoint|MethodInvocation|MethodInvocationProceedingJoinPoint)$/.test(o)) {
    return (
      {
        __proto__: null,
        getSignature: '呼び出したメソッド',
        getArgs: '呼び出したメソッドの引数',
        getTarget: '呼び出したクラス',
        proceed: '呼び出したメソッドの結果',
        getMethod: '呼び出したメソッド',
      }[n] || ''
    );
  }
  Object.assign(lx, { s, n, o, a, r, a0, q, is, par });
  return NEXT;
}

/** 型の変換を式にする。 */
export function libConvert(lx) {
  const { e, s, n, o, a, r, a0, is, par } = lx;

  // 型の変換
  if (o === 'java/lang/Enum' && n === 'valueOf') {
    return s(a[a.length - 1]);
  }
  if (
    /^java\/lang\/(Integer|Long|Double|Boolean|Short|String|Character|Byte)$/.test(o) &&
    /^(toString|valueOf|copyValueOf)$/.test(n) &&
    !e.r &&
    a0
  ) {
    return a0;
  }
  if (/^java\/util\/UUID$/.test(o) && n === 'fromString') {
    return a0;
  }
  if (
    /^java\/util\/(Arrays|Collections|stream\/\w*Stream)$/.test(o) &&
    !e.r &&
    a0 &&
    /^(stream|copyOf|copyOfRange|asList|unmodifiable\w+|synchronized\w+|of|ofNullable|sort)$/.test(n)
  ) {
    return a.map(s).join('、');
  }
  if (/^(getMessage|getLocalizedMessage)$/.test(n) && e.r && !a.length) {
    return `${r}のメッセージ`;
  }
  if (n === 'hasNext' && e.r) {
    return `${r} に続きがある`;
  }
  if (/^movePoint(Left|Right)$/.test(n)) {
    return `${r} ${n.endsWith('Left') ? '÷' : '×'} 10 の ${a0} 乗`;
  }
  if (n === 'clone' && e.r) {
    return r;
  }
  if (
    /^(parse(Long|Int|Integer|Double|Float|Boolean|Short|Byte|BigDecimal)?|valueOf|valueOfLabel)$/.test(n) &&
    !e.r &&
    a.length
  ) {
    if (/^java\/time\//.test(o)) {
      return par(a0, '日時に変換');
    }
    return /^java\/|^org\/jooq\/JSON/.test(o) ? a0 : s(a[a.length - 1]);
  }
  if (/^org\/jooq\/JSONB?$/.test(o)) {
    return /^(json|jsonb|valueOf|jsonOrNull|jsonbOrNull)$/.test(n) ? a0 : n === 'data' ? r : '';
  }
  if (/^write(ValueAsString|ValueAsBytes)?$|^toJson(Str|String|Tree)?$|^toJSONString$|^valueToTree$/.test(n) && a0) {
    return par(a0, 'JSON に変換');
  }
  if (/^(readValue|readTree|parseObject|fromJson|treeToValue|convertValue)$/.test(n) && a0) {
    return par(a0, /convert|treeTo/.test(n) ? '型を変換' : 'JSON から変換');
  }
  if (is(/^java\/util\/Objects$/)) {
    if (/^requireNonNull$/.test(n)) {
      return a0;
    }
    if (n === 'requireNonNullElse') {
      return `${a0}（NULL の場合は ${s(a[1])}）`;
    }
    if (/^(hash|hashCode)$/.test(n)) {
      return `${a.map(s).join('・')} のハッシュ値`;
    }
    if (n === 'toString') {
      return a[1] ? `${a0}（NULL の場合は ${s(a[1])}）` : a0;
    }
  }

  return NEXT;
}

/** 文字列と正規表現の処理を式にする。 */
export function libText(lx) {
  const { e, s, n, o, a, r, a0, par } = lx;

  // 文字列
  if (o === 'java/lang/String' || /\/(StringUtils|Strings|StrUtil|CharSequence)$/.test(o)) {
    const t = e.r ? r : a0;
    const b = e.r ? a : a.slice(1);
    const b0 = b[0] ? s(b[0]) : '';
    if (n === 'join') {
      return a.length > 1 ? par(a.slice(1).map(s).join('、'), `${a0} で連結`) : a0;
    }
    if (n === 'concat') {
      return `${t} と ${b0} の連結`;
    }
    if (n === 'split') {
      return `${t} を ${b0} で分割した値`;
    }
    if (/^replace/.test(n)) {
      return b.length > 1
        ? /^「」$/.test(s(b[1]))
          ? par(t, `${b0} を除去`)
          : par(t, `${b0} を ${s(b[1])} に置換`)
        : par(t, '文字を置換');
    }
    if (
      /^(substring|left|right|mid|subSequence|substringBefore|substringAfter|substringBeforeLast|substringAfterLast)$/.test(
        n,
      )
    ) {
      return `${t} の一部`;
    }
    if (n === 'charAt') {
      return `${t} の ${b0} 文字目`;
    }
    if (/^(formatted|format)$/.test(n)) {
      return par([t, ...b.map(s)].join('、'), '書式を設定');
    }
    if (n === 'repeat') {
      return `${t} を ${b0} 回繰り返した文字列`;
    }
    if (/^(indexOf|lastIndexOf)$/.test(n)) {
      return `${t} の中の ${b0} の位置`;
    }
    if (/^(getBytes|toCharArray|chars|lines|intern)$/.test(n)) {
      return t;
    }
    if (/^(defaultString|defaultIfEmpty|defaultIfBlank)$/.test(n)) {
      return b0 ? `${t}（空の場合は ${b0}）` : t;
    }
    if (/^(trimToNull|trimToEmpty|trimWhitespace|trimAllWhitespace|strip)$/.test(n)) {
      return par(t, '前後の空白を除去');
    }
    if (/^(padLeft|leftPad|padStart|rightPad)$/.test(n)) {
      return par(t, '桁数を調整');
    }
    if (/^(uncapitalize|capitalize|lowerCase|upperCase)$/.test(n)) {
      return par(t, '大文字・小文字を変換');
    }
  }
  if (/\/regex\/(Pattern|Matcher)$/.test(o) && /^(compile|matcher|group|quote|replaceAll|replaceFirst)$/.test(n)) {
    return n === 'compile'
      ? a0
      : n === 'matcher'
        ? `${a0}（形式 ${r}）`
        : n === 'group'
          ? `${r} の一部`
          : n === 'quote'
            ? a0
            : par(r, '文字を置換');
  }

  return NEXT;
}

/** 日付・日時の処理を式にする。 */
export function libTime(lx) {
  const { e, s, n, o, a, r, a0, q } = lx;

  // 日付・日時
  if (/^java\/time\//.test(o)) {
    const U = {
      __proto__: null,
      Days: '日',
      Months: 'か月',
      Years: '年',
      Weeks: '週',
      Hours: '時間',
      Minutes: '分',
      Seconds: '秒',
      Millis: 'ミリ秒',
      Nanos: 'ナノ秒',
    };
    const m = /^(plus|minus)(\w+)$/.exec(n);
    if (m && U[m[2]]) {
      return `${r} の ${a0} ${U[m[2]]}${m[1] === 'plus' ? '後' : '前'}`;
    }
    if (e.r && /^(plus|minus)$/.test(n) && a.length) {
      return `${r} の ${a0}${a[1] ? ' ' + q(s(a[1])) : ''} ${n === 'plus' ? '後' : '前'}`;
    }
    const w = {
      __proto__: null,
      withDayOfMonth: '日を',
      withMonth: '月を',
      withYear: '年を',
      withHour: '時を',
      withMinute: '分を',
      withSecond: '秒を',
      atDay: '日を',
    }[n];
    if (w) {
      return `${r}（${w} ${a0} に変更）`;
    }
    if (n === 'atTime') {
      return `${r} の ${a
        .map(s)
        .map((x, i) => (i ? x.padStart(2, '0') : x))
        .join(':')}`;
    }
    if (n === 'atStartOfDay') {
      return `${r} の 0 時`;
    }
    if (n === 'atEndOfMonth') {
      return `${r} の月末`;
    }
    if (/^get(Year|Month|MonthValue|DayOfMonth|DayOfWeek|Hour|Minute)$|^lengthOfMonth$/.test(n)) {
      return `${r} の${{ getYear: '年', getMonth: '月', getMonthValue: '月', getDayOfMonth: '日', getDayOfWeek: '曜日', getHour: '時', getMinute: '分', lengthOfMonth: '日数' }[n]}`;
    }
    if (n === 'between') {
      return a.length > 1 ? `${a0} から ${s(a[1])} までの期間` : '';
    }
    if (/^of(Days|Hours|Minutes|Seconds|Millis|Months|Weeks|Years)$/.test(n)) {
      return `${a0} ${U[n.slice(2)]}`;
    }
    if (n === 'of' && a.length > 1 && a.every((x) => cv(x).k === 'c')) {
      return a.map(s).join(/LocalTime$/.test(o) ? ':' : '-');
    }
    if (n === 'from' && a0) {
      return a0;
    }
    if (
      /^(toLocalTime|toEpochMilli|toEpochDay|toMillis|toDays|toHours|toMinutes|toSeconds|getSeconds|toOffsetDateTime|toZonedDateTime|atOffset|withOffsetSameInstant|toDate|toLocalDateTime|get)$/.test(
        n,
      ) &&
      e.r
    ) {
      return r;
    }
    if (n === 'with' && /firstDayOfMonth|lastDayOfMonth/.test(cv(a[0])?.n || '')) {
      return `${r} の月${/first/.test(cv(a[0]).n) ? '初' : '末'}`;
    }
  }

  return NEXT;
}

/** 数値・一覧・Map・Optional の処理を式にする。 */
export function libCollection(lx) {
  const { e, s, n, o, a, r, a0, par } = lx;

  // 数値
  if (/\/BigDecimal$|\/BigInteger$|^java\/lang\/Math$/.test(o)) {
    const u = {
      __proto__: null,
      negate: '符号を反転',
      abs: '絶対値',
      round: '丸め',
      ceil: '切上げ',
      floor: '切捨て',
      remainder: '余り',
    }[n];
    if (u) {
      return n === 'remainder' ? `${r} ÷ ${a0} の余り` : par(e.r ? r : a0, u);
    }
    if (n === 'pow') {
      return `${e.r ? r : a0} の ${e.r ? a0 : s(a[1])} 乗`;
    }
    if (n === 'floorMod') {
      return `${a0} ÷ ${s(a[1])} の余り`;
    }
    if (/^(addExact|subtractExact|multiplyExact)$/.test(n)) {
      return `(${a0} ${{ a: '＋', s: '－', m: '×' }[n[0]]} ${s(a[1])})`;
    }
    if (/^(toBigInteger|toPlainString|intValueExact|longValueExact|toIntExact)$/.test(n)) {
      return e.r ? r : a0;
    }
    if (/^(precision|scale)$/.test(n)) {
      return `${r} の${n === 'scale' ? '小数の' : ''}桁数`;
    }
  }
  // 一覧・Map・Optional
  if (/^java\/util\//.test(o)) {
    if (/^(putIfAbsent|getOrDefault|computeIfAbsent)$/.test(n) && e.r) {
      return `${r} の ${a0}` + (n === 'getOrDefault' && a[1] ? `（ない場合は ${s(a[1])}）` : '');
    }
    if (/^(get|remove|floorEntry|ceilingEntry|firstEntry|lastEntry)$/.test(n) && e.r) {
      return a0 ? `${r} の ${a0}` : r;
    }
    if (n === 'add' && e.r && /Set$/.test(o)) {
      return `${r} に ${a0} がまだない`;
    }
    if (/^(keySet|values|entrySet)$/.test(n)) {
      return n === 'keySet' ? `${r} のキー` : r;
    }
    if (n === 'distinct' || n === 'limit' || n === 'skip' || n === 'boxed') {
      return r;
    }
    if (n === 'nCopies') {
      return `${s(a[1] || a[0])} を ${a0} 件`;
    }
    if (n === 'joining') {
      return `${a0 || ''} で連結`;
    }
    if (n === 'collect' && e.r) {
      return cv(a[0])?.n === 'joining' ? par(r, `${s(cv(a[0]).a[0] || { k: 'c', v: '' })} で連結`) : r;
    }
  }
  if (n === 'getEnumConstants') {
    return `${r || S(o)} の区分値`;
  }
  if (n === 'values' && !a.length && !e.r) {
    return `${S(o).split('.').pop()} の区分値`;
  }

  return NEXT;
}

/** SQL の実行と jOOQ の式を式にする。 */
export function libSql(lx) {
  const { e, d, s, n, o, a, r, a0, q, par, self } = lx;

  // SQL
  if (
    /^(execute|executeUpdate|executeInsert|update|batchUpdate)$/.test(n) &&
    (jq(o) || /JdbcTemplate|Statement|Query$/.test(o))
  ) {
    return '登録・更新・削除した件数';
  }
  if (jq(o)) {
    if (n === 'otherwise' || n === 'end' || (n === 'when' && e.r) || n === 'when') {
      const l = [];
      let c = e;
      let z = null;
      for (let i = 0; c && i < 30; i++) {
        if (c.k !== 'x') {
          break;
        }
        if (/^(otherwise|else_)$/.test(c.n)) {
          z = c.a[0];
        } else if (c.n === 'when') {
          l.unshift([c.a[0], c.a[1]]);
        }
        c = cv(c.r);
      }
      if (l.length) {
        return (
          l.map(([p, v]) => `${WHEN(self.cond(p, d + 1) || s(p))} ${s(v)}`).join('、') +
          (z ? `、それ以外は ${s(z)}` : '')
        );
      }
    }
    const f = {
      __proto__: null,
      countDistinct: (x) => `${x}（重複を除く）の件数`,
      round: (x) => par(x, a[1] ? `小数 ${s(a[1])} 桁に丸め` : '丸め'),
      abs: (x) => par(x, '絶対値'),
      floor: (x) => par(x, '切捨て'),
      ceil: (x) => par(x, '切上げ'),
      lower: (x) => par(x, '小文字に変換'),
      upper: (x) => par(x, '大文字に変換'),
      trim: (x) => par(x, '前後の空白を除去'),
      length: (x) => `${x} の長さ`,
      date: (x) => par(x, '日付に変換'),
      trunc: (x) => par(x, '端数を切捨て'),
      neg: (x) => `-${x}`,
      asc: (x) => x,
      desc: (x) => x,
      replace: (x) => par(x, `${a[1] ? s(a[1]) : ''} を置換`),
      nullif: (x) => `${x}（${a[1] ? s(a[1]) : ''} の場合は NULL）`,
      castNull: () => 'NULL',
      stringAgg: (x) => par(x, '連結'),
      listAgg: (x) => par(x, '連結'),
      arrayAgg: (x) => `${x} の一覧`,
      jsonbObject: () => '組み立てた JSON',
      jsonObject: () => '組み立てた JSON',
      jsonbArrayAgg: (x) => `${x} の一覧（JSON）`,
      rowNumber: () => '行番号',
      nextval: () => '生成した番号',
      sequence: () => '採番',
      position: (x) => `${x} の位置`,
    }[n];
    if (f && (a0 || /Null|Object|row|next|seq/.test(n) || e.r)) {
      return f(e.r && !/^(DSL|DSLContext)$/.test(S(o)) && !a0 ? r : a0 || r);
    }
    if (/^(least|greatest)$/.test(n)) {
      return `（${a.map(s).join(' と ')} の${n === 'least' ? '最小値' : '最大値'}）`;
    }
    if (/^(concat|\|\|)$/.test(n)) {
      return `${(e.r && r ? [r] : []).concat(a.map(s)).join(' と ')} の連結`;
    }
    if (/^(exists|notExists)$/.test(n)) {
      const z = self.row(a[0]);
      return `${(z?.tb || []).join('・') || a0} に該当する行が${n === 'exists' ? 'ある' : 'ない'}`;
    }
    if (n === 'name') {
      return a.map((x) => q(s(x))).join('.');
    }
    if (n === 'field' && a0) {
      return q(a0);
    }
    if (n === 'function' && a0) {
      return `${q(a0)}(${a.slice(2).map(s).join('、')})`;
    }
    if (/^(localDateAdd|dateAdd|localDateTimeAdd|timestampAdd)$/.test(n)) {
      return `${a0} の ${a[1] ? s(a[1]) : ''} 後`;
    }
    if (/^current(LocalDate|LocalDateTime|OffsetDateTime|Date|Timestamp|Instant)$/.test(n)) {
      return '現在日時';
    }
    if (/^(any|all)$/.test(n)) {
      return a.map(s).join('・');
    }
    if (/^(over|partitionBy|orderBy|as|filterWhere|withinGroupOrderBy|rowsUnboundedPreceding)$/.test(n) && r) {
      return r;
    }
  }
  return '';
}
