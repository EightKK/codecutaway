// 解析したフォルダの記憶。フォルダへの参照だけをブラウザに保存し、ソースコードは保存しない。
const MAX = 5;
const store = (mode, f) =>
  new Promise((ok, ng) => {
    const o = indexedDB.open('codecutaway', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('dirs');
    o.onerror = () => ng(o.error);
    o.onsuccess = () => {
      const db = o.result;
      const t = db.transaction('dirs', mode);
      const q = f(t.objectStore('dirs'));
      t.oncomplete = () => {
        db.close();
        ok(q?.result);
      };
      t.onerror = t.onabort = () => {
        db.close();
        ng(t.error);
      };
    };
  });
const get = async (k) => {
  try {
    return await store('readonly', (s) => s.get(k));
  } catch {
    return undefined;
  }
};
const put = async (k, v) => {
  try {
    await store('readwrite', (s) => s.put(v, k));
    return true;
  } catch {
    return false;
  }
};
/** 最後に選択したフォルダ。選択画面を開く位置に使う。 */
export const lastDir = () => get('last');

export const keepLast = (d) => put('last', d);

/** 最近解析したフォルダ。1件に複数のフォルダを含む場合がある。 */
export const recents = async () => (await get('recent')) || [];

const same = async (a, b) => {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (!(await a[i].isSameEntry(b[i]))) {
      return false;
    }
  }
  return true;
};
const without = async (hs) => {
  const o = [];
  for (const x of await recents()) {
    if (!(await same(x.hs, hs))) {
      o.push(x);
    }
  }
  return o;
};
export async function keepRecent(hs) {
  return put('recent', [{ hs, at: Date.now() }, ...(await without(hs))].slice(0, MAX));
}

export async function dropRecent(hs) {
  return put('recent', await without(hs));
}

/** 「解析の設定」。フォルダの名前ごとに保存する。 */
export const getConf = (name) => get('conf:' + name);

export const putConf = (name, v) => put('conf:' + name, v);

/** 読み取りの許可を確認する。ブラウザが確認画面を表示する場合がある。 */
export async function allowed(hs) {
  for (const d of hs) {
    const o = { mode: 'read' };
    if (
      (await d.queryPermission(o)) !== 'granted' &&
      (await d.requestPermission(o).catch((e) => {
        if (e.name === 'SecurityError') {
          return 'prompt';
        }
        throw e;
      })) !== 'granted'
    ) {
      return false;
    }
  }
  return true;
}
