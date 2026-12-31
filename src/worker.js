// 解析を行う Web Worker。画面の表示を止めずに解析し、進捗を通知する。
import { Parser, Language } from 'web-tree-sitter';
import { expand } from './common/archive.js';
import { decode, isArc } from './common/zip.js';
import { run } from './link/index.js';

self.onmessage = async (ev) => {
  const { files, tsWasm, javaWasm, pyWasm, pgWasm, tsLib, conf, seen, unread } = ev.data;
  try {
    const say = (s, p) => self.postMessage({ t: 'p', s, p });
    say('解析の準備中');
    await Parser.init({ wasmBinary: tsWasm, locateFile: (x) => x });
    const javaParser = new Parser();
    javaParser.setLanguage(await Language.load(new Uint8Array(javaWasm)));
    let pyParser = null;
    if (files.some((f) => /\.py$/.test(f.path))) {
      pyParser = new Parser();
      pyParser.setLanguage(await Language.load(new Uint8Array(pyWasm)));
    }
    globalThis.__pgWasm = pgWasm;
    const pg = await import('libpg-query');
    await pg.loadModule();
    const { added, bad } = await expand(files, { say });
    const fs = files
      .filter((f) => !isArc(f.path))
      .concat(added)
      .map((f) =>
        f.path.endsWith('.class')
          ? { path: f.path, test: f.test, mtime: f.mtime, bytes: new Uint8Array(f.buf) }
          : {
              path: f.path,
              test: f.test,
              mtime: f.mtime,
              text: decode(new Uint8Array(f.buf))
                .replace(/\r\n?/g, '\n')
                .replace(/^\ufeff/, ''),
            },
      );
    const r = await run(fs, { sqlParse: pg.parseSync, javaParser, pyParser, tsLib }, say, { conf, seen, unread, bad });
    self.postMessage({ t: 'ok', r });
  } catch (e) {
    self.postMessage({ t: 'err', m: String(e?.stack || e) });
  }
};
