// 小さな Java のソースを、その場でコンパイルして解析する。Spring などは、解析に必要な宣言だけを用意する。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyzeFiles } from './analyze.mjs';

const annotation = (pkg, name, body = '') => [
  `${pkg.replaceAll('.', '/')}/${name}.java`,
  `package ${pkg};
import java.lang.annotation.*;
@Retention(RetentionPolicy.RUNTIME)
public @interface ${name} { ${body} }
`,
];
const WEB = 'org.springframework.web.bind.annotation';
const MAPPING =
  'String[] value() default {}; String[] params() default {}; String[] headers() default {}; String[] consumes() default {}; String[] produces() default {};';
const STUBS = Object.fromEntries([
  annotation(WEB, 'RestController'),
  annotation(WEB, 'RequestMapping', MAPPING),
  annotation(WEB, 'GetMapping', MAPPING),
  annotation(WEB, 'PostMapping', MAPPING),
  annotation('org.springframework.stereotype', 'Component'),
  annotation('org.springframework.stereotype', 'Service'),
  annotation('org.aspectj.lang.annotation', 'Aspect'),
  annotation('org.aspectj.lang.annotation', 'Pointcut', 'String value() default "";'),
  annotation('org.aspectj.lang.annotation', 'Before', 'String value();'),
  annotation('jakarta.persistence', 'Entity'),
  annotation('jakarta.persistence', 'Id'),
  annotation('jakarta.persistence', 'Table', 'String name() default ""; String schema() default "";'),
  [
    'org/springframework/data/jpa/repository/JpaRepository.java',
    `package org.springframework.data.jpa.repository;
public interface JpaRepository<T, K> { java.util.List<T> findAll(); void deleteAll(); }
`,
  ],
  [
    'org/springframework/jdbc/core/JdbcTemplate.java',
    `package org.springframework.jdbc.core;
public class JdbcTemplate { public int update(String sql, Object... args) { return 0; } }
`,
  ],
  [
    'org/springframework/web/client/RestTemplate.java',
    `package org.springframework.web.client;
public class RestTemplate { public <T> T getForObject(String url, Class<T> type, Object... args) { return null; } }
`,
  ],
]);

const compiler = (() => {
  try {
    execFileSync('javac', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
if (!compiler && process.env.CI) {
  throw new Error('javac を実行できません。JDK をインストールしてください。');
}
/** JDK がない場合に、テストを実行しない理由。 */
export const skip = compiler ? false : 'JDK をインストールすると、実行します。';

const listFiles = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((x) => x.isFile())
    .map((x) => path.join(x.parentPath, x.name));

/**
 * sources は、パッケージからのパスとソースの組。others は、そのほかのファイル。stubs は、追加の宣言。
 * patch は、コンパイルしたクラスファイルの内容を変更する処理（現在の javac で作成できない形式のテストに使用する）。
 */
export async function analyzeJava(sources, others = {}, stubs = {}, patch = (bytes) => bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codecutaway-java-'));
  try {
    const write = (base, files) =>
      Object.entries(files).map(([name, text]) => {
        const file = path.join(dir, base, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
        return file;
      });
    const compile = (out, files, classpath) =>
      execFileSync(
        'javac',
        ['-g', '-parameters', '-encoding', 'UTF-8', '-cp', classpath, '-d', path.join(dir, out), ...files],
        { stdio: ['ignore', 'ignore', 'pipe'] },
      );
    compile('stubs', write('stub-src', { ...STUBS, ...stubs }), dir);
    compile('target/classes', write('src/main/java', sources), path.join(dir, 'stubs'));
    return await analyzeFiles([
      ...Object.entries(sources).map(([name, text]) => ({ path: `src/main/java/${name}`, text })),
      ...Object.entries(others).map(([name, text]) => ({ path: name, text })),
      ...listFiles(path.join(dir, 'target')).map((file) => ({
        path: path.relative(dir, file).split(path.sep).join('/'),
        bytes: patch(new Uint8Array(fs.readFileSync(file)), path.basename(file)),
      })),
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}
