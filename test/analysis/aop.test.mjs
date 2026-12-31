// AOP の対象の対応付け。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeJava, skip } from '../java.mjs';

const targets = async (sources) => {
  const r = await analyzeJava(sources);
  const names = new Map(r.nodes.map((n) => [n.id, n.n]));
  return {
    edges: [
      ...new Set(r.edges.filter((e) => e.k === 'aop').map((e) => `${names.get(e.s)} → ${names.get(e.t)}`)),
    ].sort(),
    issues: r.issues.map((x) => x.m),
  };
};
const aspect = (name, body) => `package demo;
import org.aspectj.lang.annotation.*;
@Aspect
@org.springframework.stereotype.Component
public class ${name} { ${body} }
`;
const service = (name) => `package demo;
@org.springframework.stereotype.Service
public class ${name} {
  public void plain() { System.out.println(1); }
  @Audit public void marked() { System.out.println(2); }
}
`;
const SOURCES = {
  'demo/Audit.java':
    'package demo;\nimport java.lang.annotation.*;\n@Retention(RetentionPolicy.RUNTIME)\npublic @interface Audit {}\n',
  'demo/LotService.java': service('LotService'),
  'demo/ItemService.java': service('ItemService'),
};

describe('AOP の対象', { skip }, () => {
  it('@Pointcut で定義した @annotation を、メソッド名で参照する', async () => {
    const r = await targets({
      ...SOURCES,
      'demo/AuditAspect.java': aspect(
        'AuditAspect',
        '@Pointcut("@annotation(demo.Audit)") public void place() {} @Before("place()") public void audit() {}',
      ),
    });
    assert.deepEqual(r, {
      edges: ['ItemService.marked → AuditAspect.audit', 'LotService.marked → AuditAspect.audit'],
      issues: [],
    });
  });

  it('引数の名前で指定したアノテーションは、引数の型から判定する', async () => {
    const r = await targets({
      ...SOURCES,
      'demo/AuditAspect.java': aspect(
        'AuditAspect',
        '@Before("within(demo.LotService) && @annotation(mark)") public void audit(Audit mark) {}',
      ),
    });
    assert.deepEqual(r.edges, ['LotService.marked → AuditAspect.audit']);
  });

  it('同じ名前の @Pointcut は、同じクラスで定義したものを使用する', async () => {
    const pointcut = (name, target) =>
      aspect(
        name,
        `@Pointcut("execution(* demo.${target}.plain(..))") public void place() {} @Before("place()") public void run() {}`,
      );
    const r = await targets({
      ...SOURCES,
      'demo/A1.java': pointcut('A1', 'LotService'),
      'demo/A2.java': pointcut('A2', 'ItemService'),
    });
    assert.deepEqual(r.edges, ['ItemService.plain → A2.run', 'LotService.plain → A1.run']);
  });
});
