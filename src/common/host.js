// リクエスト先のホストの判定と、「解析の設定」の自社のホスト。

const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\])$/i;
/** URL のホスト（ポート番号を含む）。相対の URL の場合は null。 */
export const hostOf = (u) =>
  /^(?:https?:)?\/\/((?:\{[^}]*\}|[^/?#])+)/i.exec(u)?.[1].replace(/^.*@/, '').toLowerCase() ?? null;
const bare = (h) => h.replace(/:(\d+|\{[^}]*\})$/, '');

/**
 * 外部のホストへの URL か。hosts は「解析の設定」の自社のホスト（「*.example.co.jp」の形式を含む）。
 * ホストの全体が実行時に決まる場合と、開発用のホストの場合は、外部として扱わない。
 */
export function isExternal(u, hosts) {
  const h = hostOf(u);
  if (h === null || /^\{[^}]*\}(:|$)/.test(h) || LOCAL.test(bare(h))) {
    return false;
  }
  // 「//」で始まる URL は、パスの連結で「/」が重なったものと区別する
  if (!/^https?:/i.test(u) && !/\./.test(bare(h))) {
    return false;
  }
  return !hosts.some((x) =>
    x.startsWith('*.') ? bare(h).endsWith(x.slice(1)) : /:\d+$/.test(x) ? h === x : bare(h) === x,
  );
}

/** 「解析の設定」に入力したホスト。URL を入力した場合は、ホストだけを取り出す。 */
export const cleanHost = (s) =>
  (s || '')
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/[/?#].*$/, '')
    .toLowerCase();
