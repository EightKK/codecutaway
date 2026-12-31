// 業務・機能の判定と、領域ごとの配置の計算。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { COMMON, REST, areasOf } from '../../src/ui/areas.js';
import { AreaForce } from '../../src/ui/force.js';

/** ファイルのパスの一覧から要素を作成する。「t:」で始まる場合は、テーブルとする。 */
const unitsOf = (paths) =>
  new Map(
    paths.map((id) => [
      id,
      id.startsWith('t:') ? { id, kind: 'table', dir: [] } : { id, kind: 'file', dir: id.split('/').slice(0, -1) },
    ]),
  );
const edgesOf = (list) => list.map(([s, t]) => ({ s, t }));
const J = 'backend/src/main/java/com/example/app';

describe('業務・機能の判定', () => {
  it('画面とサーバーに共通するフォルダ名を業務とし、残りは依存関係で割り当てる', () => {
    const units = unitsOf([
      `${J}/order/api/OrderController.java`,
      `${J}/order/repository/OrderRepository.java`,
      `${J}/stock/api/StockController.java`,
      `${J}/stock/repository/StockRepository.java`,
      `${J}/code/OrderStatus.java`,
      'frontend/app/components/order/Form.vue',
      'frontend/app/components/stock/List.vue',
      'frontend/app/pages/order-entry/index.vue',
      'frontend/app/pages/home.vue',
      'frontend/app/utils/alone.ts',
      't:orders',
    ]);
    const { of, names, common } = areasOf(
      units,
      edgesOf([
        [`${J}/order/repository/OrderRepository.java`, `${J}/code/OrderStatus.java`],
        [`${J}/order/repository/OrderRepository.java`, 't:orders'],
        [`${J}/stock/repository/StockRepository.java`, 't:orders'],
        ['frontend/app/pages/home.vue', 'frontend/app/components/stock/List.vue'],
      ]),
      new Map([
        [
          't:orders',
          [
            `${J}/stock/repository/StockRepository.java`,
            `${J}/order/repository/OrderRepository.java`,
            `${J}/order/repository/OrderRepository.java`,
          ],
        ],
      ]),
    );
    assert.deepEqual([...names].sort(), ['order', 'stock']);
    assert.equal(of.get(`${J}/order/api/OrderController.java`), 'order');
    assert.equal(of.get('frontend/app/pages/order-entry/index.vue'), 'order');
    assert.equal(of.get(`${J}/code/OrderStatus.java`), 'order');
    assert.equal(of.get('frontend/app/pages/home.vue'), 'stock');
    assert.equal(of.get('t:orders'), 'order');
    assert.equal(of.get('frontend/app/utils/alone.ts'), REST);
    assert.equal(common.size, 0);
  });

  it('多くの業務から使用される要素だけを、共通部品とする', () => {
    const paths = ['order', 'stock'].flatMap((a) =>
      Array.from(
        { length: 10 },
        (_, i) => `${i % 2 ? `${J}/${a}/C${i}.java` : `frontend/app/components/${a}/P${i}.vue`}`,
      ),
    );
    const units = unitsOf([
      ...paths,
      'frontend/app/utils/api.ts',
      'frontend/app/utils/order.ts',
      `${J}/stock/Core.java`,
    ]);
    const { of, common } = areasOf(
      units,
      edgesOf([
        ...paths.map((p) => [p, 'frontend/app/utils/api.ts']),
        ...paths.map((p) => [p, `${J}/stock/Core.java`]),
        ...paths.filter((p) => p.includes('/order/')).map((p) => [p, 'frontend/app/utils/order.ts']),
      ]),
    );
    assert.deepEqual([...common], ['frontend/app/utils/api.ts']);
    assert.equal(of.get('frontend/app/utils/api.ts'), COMMON);
    assert.equal(of.get('frontend/app/utils/order.ts'), 'order');
    // 業務のフォルダにある要素は、業務の間の依存として表示するため、共通部品に含めない
    assert.equal(of.get(`${J}/stock/Core.java`), 'stock');
  });

  it('1つのモジュールだけの場合は、最上位のフォルダで分ける', () => {
    const files = ['parser', 'common', 'ui'].flatMap((d) => [1, 2, 3].map((i) => `src/${d}/m${i}.js`));
    files.push('src/render/a.js', 'src/render/b.js', 'src/render/c.js');
    const { names } = areasOf(unitsOf(files), []);
    assert.deepEqual([...names].sort(), ['common', 'parser', 'render', 'ui']);
  });

  it('層だけで分けたフォルダでは、業務を判定しない', () => {
    const files = ['controller', 'service', 'repository'].flatMap((d) => [1, 2, 3].map((i) => `${J}/${d}/C${i}.java`));
    const { names, of } = areasOf(unitsOf(files), edgesOf([[files[0], files[3]]]));
    assert.deepEqual(names, []);
    assert.equal(of.size, 0);
  });
});

describe('領域ごとの配置', () => {
  const groups = Array.from({ length: 90 }, (_, i) => (i < 50 ? 0 : i < 80 ? 1 : i < 89 ? 2 : 3));
  const edges = groups.flatMap((g, i) => (i && groups[i - 1] === g ? [[i - 1, i]] : [[i, (i + 37) % 90]]));
  const run = () => {
    const f = new AreaForce(groups.length, edges, groups);
    for (let i = 0; i < 1000 && !f.done; i++) {
      f.tick();
    }
    return f;
  };

  it('要素を領域の中に置き、領域が重ならない。結果は毎回同じになる', () => {
    const f = run();
    assert.ok(f.done);
    assert.equal(f.areas.length, 4);
    f.areas.forEach((a, i) => {
      a.ids.forEach((k) => assert.ok(Math.hypot(f.x[k] - a.x, f.y[k] - a.y) <= a.r));
      f.areas.slice(0, i).forEach((b) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r));
    });
    assert.deepEqual(run().x, f.x);
  });

  it('要素を移動しても、ほかの領域の位置を変更しない', () => {
    const f = run();
    const before = Array.from(f.x.slice(50));
    f.fixed = 0;
    f.x[0] += 60;
    const x = f.x[0];
    f.alpha = 0.12;
    assert.ok(!f.done);
    f.tick();
    assert.ok(Math.abs(f.x[0] - x) < 1e-6);
    f.fixed = -1;
    for (let i = 0; i < 1000 && !f.done; i++) {
      f.tick();
    }
    assert.deepEqual(Array.from(f.x.slice(50)), before);
  });
});
