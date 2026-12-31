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
/** 使用しているライブラリーを確認するためのファイル。解析の対象には含めない。 */
export const META =
  /(^|\/)(pom\.xml|build\.gradle(\.kts)?|package\.json|requirements[^/]*\.txt|pyproject\.toml|Pipfile)$/;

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
export const otherLang = (p) =>
  /(^|\/)(target|build|out)\//.test(p) ? null : OTHER[/\.(\w+)$/.exec(p)?.[1]?.toLowerCase()] || null;

export const want = {
  dir: (n, p) =>
    (!SKIP.has(n) ||
      (n === 'dist' && /(^|\/)(resources\/(static|public|META-INF)|webapp|WebContent|WebRoot)\//.test(p))) &&
    !/(^|\/)(target|build)\/(?!classes(\/|$)|test-classes(\/|$)|java(\/|$))[^/]*$/.test(p),
  /** テストコードか。本体とは分けて解析する。 */
  test: (p) => TEST.test(p),
  file: (p) => {
    if (META.test(p)) {
      return !/(^|\/)(target|build|out)\//.test(p);
    }
    if (TEST.test(p)) {
      return (
        /\.(class|java|py|[cm]?[jt]sx?)$/.test(p) &&
        !/\.d\.ts$|\.min\.js$/.test(p) &&
        (/\.class$/.test(p) || !/(^|\/)(target|build|out)\//.test(p))
      );
    }
    if (/\.class$/.test(p)) {
      return true;
    }
    if (/(^|\/)(target|build|out)\//.test(p)) {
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
      /\.(prisma|java|vue|ts|mts|js|mjs|jsx|tsx|sql|ddl|db2|pks|pkb|prc|trg|jsp|jspx|jspf|tag|html?|xhtml|ftl)$/i.test(
        p,
      ) ||
      /(^|\/)(i18n|locales?|lang|messages)\/.*\.json$/.test(p) ||
      /\.properties$/.test(p) ||
      /(^|\/)application[^/]*\.ya?ml$/.test(p)
    );
  },
};
