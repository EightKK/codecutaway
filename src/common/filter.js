// 読み込むファイルの範囲。
const SKIP = new Set([
  'node_modules',
  '.git',
  '.nuxt',
  '.output',
  'dist',
  '.idea',
  '.vscode',
  '.gradle',
  '.mvn',
  'coverage',
  'generated-test-sources',
  'surefire-reports',
  'playwright-report',
  'test-results',
  '.svn',
  '__pycache__',
  '.venv',
  'venv',
  'site-packages',
  '.tox',
  '.nox',
  '.mypy_cache',
  '.pytest_cache',
  '.ruff_cache',
  '.eggs',
  '.terraform',
  '.aws-sam',
]);
const TEST =
  /(^|\/)(test-classes|e2e|__tests__|androidTest|tests?|cypress)\/|\.(test|spec|cy)\.\w+$|(^|\/)(test_[^/]*|[^/]*_test|conftest|tests)\.py$/;
/** TypeScript の設定ファイル。画面のパスの別名を確認するために使用する。 */
export const TSCONFIG = /(^|\/)[tj]sconfig[^/]*\.json$/;
/** 使用しているライブラリーと、画面のパスの別名を確認するためのファイル。解析の対象には含めない。 */
export const META =
  /(^|\/)(pom\.xml|build\.gradle(\.kts)?|package\.json|[tj]sconfig[^/]*\.json|requirements[^/]*\.txt|pyproject\.toml|Pipfile)$/;

/** ソースのフォルダ（src/main/java など）。この中の target・build・out は、パッケージや画面の名前とみなす。 */
const SOURCE_ROOT = /(^|\/)src\/(main|test|[a-zA-Z]*Test)\//;
/** クラスファイルの出力先。この中の target・build・out は、パッケージの名前とみなす。 */
const CLASS_ROOT = /(^|\/)((target|build)\/(classes|test-classes|java)|out\/(production|test))\//;
/** 拡張子に関係なく、ビルドの出力とみなすフォルダ。 */
const OUTPUT =
  /(^|\/)((target|build)\/(classes|test-classes|generated[^/]*|delombok|tmp|checkout|intermediates)|build\/(lib|lib\.[^/]*|bdist\.[^/]*|resources\/(main|test|\w+Test))|out\/production)\/|(^|\/)(target|build|out)\/(.*\/)?(WEB-INF|META-INF|BOOT-INF)\//;
/** ビルドの出力のうち、解析の対象を含まないため、中を読み取らないフォルダ。 */
const OUTPUT_DIR =
  /(^|\/)((target|build)\/(generated[^/]*|delombok|tmp|checkout|intermediates|libs|reports|[a-z]+-reports|test-results)|target\/(site|apidocs|maven-[^/]*|debug|release)|build\/(lib|lib\.[^/]*|bdist\.[^/]*|distributions))$/;
/** 画面とサーバーのソースを置くフォルダ。 */
const APP = /(^|\/)(src|app|server|pages|components|composables|stores?|layers|api|adapters?)\//;
/** JavaScript のソースを置くフォルダ。server/build など、モジュールの直下のビルドの出力を含めないため、APP より狭くする。 */
const APP_JS = /(^|\/)(src|pages|components|composables|stores?|layers|adapters?)\//;
/** JavaScript のビルドの出力（まとめたファイルと、target に展開した war）。 */
const BUNDLE =
  /(^|\/)((target|build)\/(static|assets|js|css|chunks|_nuxt)|out\/_next|target\/[^/]*-\d[^/]*)\/|(^|\/)(target|build|out)\/(.*\/)?[^/]*([.-](?=[a-zA-Z_-]*\d)[\da-zA-Z_-]{8,}|bundle|chunk)\.m?js$/;

/** target・build・out のうち、ビルドの出力のファイルか。同じ名前のパッケージや画面のフォルダは除く。 */
export function isOutput(p) {
  const m = /(^|\/)(target|build|out)\//.exec(p);
  if (!m || SOURCE_ROOT.test(p.slice(0, m.index + 1))) {
    return false;
  }
  if (OUTPUT.test(p)) {
    return true;
  }
  if (/\.(java|py|vue)$/.test(p)) {
    return false;
  }
  // 設定ファイルやビルド用のスクリプト（build/webpack.config.js など）を含めないため、ソースのフォルダの中だけを対象にする
  const parent = p.slice(0, m.index + 1);
  if (/\.([cm]?ts|tsx)$/.test(p) && !/\.d\.ts$/.test(p)) {
    return !APP.test(parent);
  }
  if (/\.(m?js|jsx)$/.test(p)) {
    return !APP_JS.test(parent) || BUNDLE.test(p);
  }
  return true;
}

/** 解析に対応していない言語のファイル。件数だけを数える。 */
const OTHER = {
  kt: 'Kotlin',
  scala: 'Scala',
  groovy: 'Groovy',
  cs: 'C#',
  vb: 'Visual Basic',
  go: 'Go',
  rb: 'Ruby',
  php: 'PHP',
  rs: 'Rust',
  swift: 'Swift',
  dart: 'Dart',
  svelte: 'Svelte',
  astro: 'Astro',
  ipynb: 'Jupyter Notebook',
  cbl: 'COBOL',
  cob: 'COBOL',
  ex: 'Elixir',
  pl: 'Perl',
};
export const otherLang = (p) => (isOutput(p) ? null : OTHER[/\.(\w+)$/.exec(p)?.[1]?.toLowerCase()] || null);

export const want = {
  dir: (n, p) =>
    (!SKIP.has(n) ||
      (n === 'dist' && /(^|\/)(resources\/(static|public|META-INF)|webapp|WebContent|WebRoot)\//.test(p))) &&
    (!OUTPUT_DIR.test(p) || SOURCE_ROOT.test(p) || CLASS_ROOT.test(p)),
  /** テストコードか。本体とは分けて解析する。 */
  test: (p) => TEST.test(p),
  /** 読み込むファイルか。jar・war の中のファイルは、packed に true を指定し、ビルドの出力の判定をしない。 */
  file: (p, packed = false) => {
    const output = !packed && isOutput(p);
    if (META.test(p)) {
      return !output;
    }
    if (TEST.test(p)) {
      return (
        /\.(class|java|py|[cm]?[jt]sx?)$/.test(p) && !/\.d\.ts$|\.min\.js$/.test(p) && (/\.class$/.test(p) || !output)
      );
    }
    if (/\.class$/.test(p)) {
      // target に展開した war などのクラスファイルは、target/classes と重複するため除く
      return packed || !/(^|\/)(target|build)\/(.*\/)?(WEB-INF|BOOT-INF)\/classes\//.test(p);
    }
    if (output) {
      return false;
    }
    if (/\.(jar|war|ear)$/i.test(p)) {
      return !/(^|\/)(lib|libs|jars|repository|wrapper|dependency|plugins)\/|-(sources|javadoc|tests)\.jar$/i.test(p);
    }
    if (/\.min\.js$/.test(p)) {
      return false;
    }
    if (/\.py$/.test(p)) {
      return !/(^|\/)migrations\/[^/]*\.py$/.test(p);
    }
    if (
      /(^|\/)(?!application)[^/]*(template|serverless|service|stack|sam|lambda|function|cfn|api)[^/]*\.ya?ml$/i.test(p)
    ) {
      return true;
    }
    if (/\.xml$/.test(p)) {
      return !/(^|\/)(pom|build|ivy|checkstyle[^/]*|logback[^/]*|log4j[^/]*|\.\w+)\.xml$|(^|\/)\.(settings|metadata)\//.test(
        p,
      );
    }
    return (
      /\.(prisma|java|vue|ts|mts|js|mjs|jsx|tsx|sql|ddl|db2|pks|pkb|prc|trg|jsp|jspx|jspf|tag|html?|xhtml|ftl|css)$/i.test(
        p,
      ) ||
      /(^|\/)(i18n|locales?|lang|messages)\/.*\.(json|ya?ml)$/.test(p) ||
      /\.properties$/.test(p) ||
      /(^|\/)application[^/]*\.ya?ml$/.test(p)
    );
  },
};
