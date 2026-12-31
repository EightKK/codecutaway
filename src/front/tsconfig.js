// tsconfig.json・jsconfig.json の paths と baseUrl で定義した、パスの別名。
import ts from 'typescript';
import { TSCONFIG } from '../common/filter.js';
import { dir, norm } from './common.js';

/** 設定ファイルの一覧から、読み込みの指定を候補のパスに変換する処理を作成する。from は読み込み元のファイル。 */
export function tsPaths(files) {
  const texts = new Map(files.filter((f) => TSCONFIG.test(f.path)).map((f) => [f.path, f.text]));
  const parsed = new Map();
  /** extends をたどった設定。paths と baseUrl は、定義したファイルのフォルダを基準にする。 */
  const read = (path, depth = 0) => {
    if (parsed.has(path)) {
      return parsed.get(path);
    }
    const found = {};
    if (!texts.has(path) || depth > 10) {
      return found;
    }
    const { config } = ts.parseConfigFileTextToJson(path, texts.get(path));
    const base = dir(path);
    for (const name of [config?.extends].flat().filter((x) => typeof x === 'string')) {
      // 「@tsconfig/node22」のような、パッケージの設定は対象にしない
      if (/^\.\.?(\/|$)/.test(name)) {
        const to = norm(`${base}/${name}`);
        const file = [to, `${to}.json`, `${to}/tsconfig.json`].find((p) => texts.has(p));
        Object.assign(found, file && read(file, depth + 1));
      }
    }
    const options = config?.compilerOptions || {};
    if (typeof options.baseUrl === 'string') {
      found.baseUrl = norm(`${base}/${options.baseUrl}`);
    }
    if (options.paths && typeof options.paths === 'object') {
      found.paths = options.paths;
      found.at = base;
    }
    parsed.set(path, found);
    return found;
  };

  // 同じフォルダに複数の設定がある場合（tsconfig.app.json など）は、tsconfig.json から順に使用する
  const byDir = new Map();
  const main = (p) => (/(^|\/)[tj]sconfig\.json$/.test(p) ? 0 : 1);
  for (const path of [...texts.keys()].sort((a, b) => main(a) - main(b) || (a < b ? -1 : 1))) {
    const { baseUrl, paths, at } = read(path);
    if (paths || baseUrl !== undefined) {
      const rules = Object.entries(paths || {})
        .filter(([, to]) => Array.isArray(to))
        .map(([name, to]) => {
          const [head, tail] = name.split('*');
          return { head, tail, to: to.filter((x) => typeof x === 'string').map((x) => norm(`${baseUrl ?? at}/${x}`)) };
        })
        // 「*」のない指定を優先し、次に「*」より前の部分が長い指定を優先する
        .sort(
          (a, b) => (a.tail === undefined ? 0 : 1) - (b.tail === undefined ? 0 : 1) || b.head.length - a.head.length,
        );
      (byDir.get(dir(path)) || byDir.set(dir(path), []).get(dir(path))).push({ rules, baseUrl });
    }
  }

  const matched = ({ rules, baseUrl }, spec) => {
    const rule = rules.find(({ head, tail }) =>
      tail === undefined
        ? spec === head
        : spec.length >= head.length + tail.length && spec.startsWith(head) && spec.endsWith(tail),
    );
    const rest = rule?.tail === undefined ? '' : spec.slice(rule.head.length, spec.length - rule.tail.length);
    return [
      ...(rule?.to.map((x) => norm(x.replace('*', () => rest))) || []),
      ...(baseUrl === undefined ? [] : [norm(`${baseUrl}/${spec}`)]),
    ];
  };
  return (spec, from) => {
    const found = [];
    for (let d = dir(from); byDir.size; d = dir(d)) {
      for (const config of byDir.get(d) || []) {
        found.push(...matched(config, spec));
      }
      if (!d) {
        break;
      }
    }
    return found;
  };
}
