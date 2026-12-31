// クラスファイルの命令の解析。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mapOf } from '../analyze.mjs';
import { analyzeJava, skip } from '../java.mjs';

describe('クラスファイル', { skip }, () => {
  it('finally を jsr 命令で表す、古いコンパイラーのクラスファイルを解析する', async () => {
    let patched = 0;
    const r = await analyzeJava(
      {
        'app/Lots.java': `package app; import org.springframework.web.bind.annotation.*; import org.springframework.jdbc.core.JdbcTemplate;
@RestController public class Lots { JdbcTemplate jdbc;
  @PostMapping("/lots") public void save(boolean b) { if (b) { one(); } else { ${'two(); '.repeat(45)} } three(); }
  void one() { jdbc.update("insert into lot(id) values (1)"); } void two() { jdbc.update("update lot set id = 2"); } void three() { jdbc.update("delete from lot"); } }`,
      },
      { 'schema.sql': 'create table lot(id int);' },
      {},
      (bytes, name) => {
        // goto（0xa7）を jsr（0xa8）に置き換える。移動先までの長さは 183（0x00b7）
        const at = bytes.findIndex((x, i) => x === 0xa7 && bytes[i + 1] === 0 && bytes[i + 2] === 0xb7);
        if (name === 'Lots.class' && at > 0) {
          bytes[at] = 0xa8;
          patched++;
        }
        return bytes;
      },
    );
    assert.equal(patched, 1);
    assert.deepEqual(
      r.issues.filter((i) => i.k === 'parse').map((i) => i.m),
      [],
    );
    assert.deepEqual(mapOf(r).operations('POST /lots'), ['C lot', 'D lot', 'U lot']);
  });
});
