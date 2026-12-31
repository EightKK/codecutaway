// 画面の文言を多言語対応のファイルで定義した場合の、画面イメージの文言。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeFiles } from '../analyze.mjs';
import { want } from '../../src/common/filter.js';
import { langOf, parseProperties } from '../../src/common/messages.js';
import { parseYaml } from '../../src/front/locales.js';
import { GWT_STUBS } from '../gwt.mjs';
import { analyzeJava, skip } from '../java.mjs';
import { elements, outline, screen } from '../screens.mjs';

const analyze = (o) => analyzeFiles(Object.entries(o).map(([path, text]) => ({ path, text })));
/** 画面に表示する文字列。 */
const texts = (sc) =>
  outline(sc)
    .map((x) => x.trim())
    .filter((x) => !/^(p|div|h1|label|button|input|form|table|tbody|tr|td|v-btn)( |$)/.test(x));
const RES = 'src/main/resources';
const WEB = 'src/main/webapp';

describe('文言のファイル', () => {
  it('ファイル名とフォルダー名から言語を判定する', () => {
    assert.deepEqual(
      [
        'm_ja.properties',
        'm_ja_JP.properties',
        'm.properties',
        'en/a.json',
        'ja-JP.json',
        'it/a/m.properties',
        'app/id/src/locales/ja/a.json',
      ].map(langOf),
      ['ja', 'ja', '', 'en', 'ja', '', 'ja'],
    );
  });
  it('.properties のエスケープと行の継続を読み取る', () => {
    assert.deepEqual(
      [...parseProperties('# x\n! y\na\\ b = 1\nk\\:x: \\u30ed\\u30c3\\u30c8\nlong=A\\\n   B\nurl=http://x/?a=b\n')],
      [
        ['a b', '1'],
        ['k:x', 'ロット'],
        ['long', 'AB'],
        ['url', 'http://x/?a=b'],
      ],
    );
  });
  it('YAML の階層・引用符・複数行の文言を読み取る', () => {
    assert.deepEqual(
      parseYaml("# x\nlot:\n  no: \"ロット: 番号\" # c\n  it's: a\nok: 'は''い'\nnote: |\n  1行目\n  2行目\nz: 終\n"),
      {
        lot: { no: 'ロット: 番号', "it's": 'a' },
        ok: "は'い",
        note: '1行目\n2行目',
        z: '終',
      },
    );
  });
  it('文言のフォルダーの YAML を読み込む', () => {
    assert.equal(want.file('src/locales/ja.yml'), true);
    assert.equal(want.file('src/other/ja.yml'), false);
  });
});

describe('JSP の文言', () => {
  it('引数を文言に反映する', async () => {
    const r = await analyze({
      [`${RES}/messages_ja.properties`]: 'hello={0} さん（{1}）\n',
      [`${WEB}/a.jsp`]: `<html><body>
<p><fmt:message key="hello"><fmt:param value="\${user.name}"/><fmt:param>管理者</fmt:param></fmt:message></p>
<p><spring:message code="hello" arguments="A,B"/></p>
<p><bean:message key="hello" arg0="C" arg1="D"/></p>
<p><s:text name="hello"><s:param value="%{lot.no}"/><s:param>E</s:param></s:text></p>
</body></html>`,
    });
    assert.deepEqual(texts(screen(r, 'a.jsp')), [
      '＜user.name＞',
      'さん（管理者）',
      'A さん（B）',
      'C さん（D）',
      '＜lot.no＞',
      'さん（E）',
    ]);
  });
  it('同じキーが複数のファイルにある場合は、画面で指定したファイルの文言を使用する', async () => {
    const r = await analyze({
      [`${RES}/order_ja.properties`]: 'title=受注\n',
      [`${RES}/ship.properties`]: 'title=Shipping\n',
      [`${RES}/ship_ja.properties`]: 'title=出荷\n',
      [`${WEB}/a.jsp`]:
        '<html><body><fmt:bundle basename="ship"><p><fmt:message key="title"/></p></fmt:bundle></body></html>',
      [`${WEB}/b.jsp`]: `<html><fmt:setBundle basename="ship" var="s"/><fmt:setBundle basename="order"/><body>
<p><fmt:message key="title" bundle="\${s}"/></p><p><fmt:message key="title"/></p></body></html>`,
      [`${WEB}/c.jsp`]: '<html><body><s:i18n name="ship"><p><s:text name="title"/></p></s:i18n></body></html>',
    });
    assert.deepEqual(texts(screen(r, 'a.jsp')), ['出荷']);
    assert.deepEqual(texts(screen(r, 'b.jsp')), ['出荷', '受注']);
    assert.deepEqual(texts(screen(r, 'c.jsp')), ['出荷']);
  });
  it('キーを変数で指定した場合と、引数の中にタグを書いた場合の文言を表示する', async () => {
    const r = await analyze({
      [`${RES}/messages_ja.properties`]: 'btn.save=保存\njoin={0} に参加\n',
      [`${WEB}/a.jsp`]: `<html><body><c:set var="k" value="btn.save"/><p><fmt:message key="\${k}"/></p>
<p><fmt:message key="join"><fmt:param><wiki:Variable var="app"/></fmt:param></fmt:message></p></body></html>`,
    });
    assert.deepEqual(texts(screen(r, 'a.jsp')), ['保存', '＜app＞', 'に参加']);
  });
  it('Struts 1 の設定ファイルで指定した、既定のファイルと別名のファイルの文言を使用する', async () => {
    const r = await analyze({
      [`${RES}/Alt_ja.properties`]: 'title=別名\n',
      [`${RES}/App_ja.properties`]: 'title=既定\n',
      [`${WEB}/WEB-INF/struts-config.xml`]:
        '<struts-config><message-resources parameter="App"/><message-resources key="alt" parameter="Alt"/></struts-config>',
      [`${WEB}/a.jsp`]:
        '<html><body><p><bean:message key="title"/></p><p><bean:message key="title" bundle="alt"/></p></body></html>',
    });
    assert.deepEqual(texts(screen(r, 'a.jsp')), ['既定', '別名']);
  });
  it('同じキーが複数のモジュールにある場合は、画面と同じモジュールの文言を使用する', async () => {
    const page = '<html><body><p><fmt:message key="title"/></p></body></html>';
    const r = await analyze({
      [`order/${RES}/messages_ja.properties`]: 'title=受注\n',
      [`ship/${RES}/messages_ja.properties`]: 'title=出荷\n',
      [`order/${WEB}/o.jsp`]: page,
      [`ship/${WEB}/s.jsp`]: page,
    });
    assert.deepEqual([texts(screen(r, 'o.jsp')), texts(screen(r, 's.jsp'))], [['受注'], ['出荷']]);
  });
  it('Struts 2 の Action とパッケージの文言を使用する', { skip }, async () => {
    const act = (p) =>
      `package com.example.${p}; public class ListAction extends com.opensymphony.xwork2.ActionSupport { public String execute() { return SUCCESS; } }`;
    const page = '<html><body><p><s:text name="title"/></p><p><s:text name="note"/></p></body></html>';
    const r = await analyzeJava(
      {
        'com/example/order/ListAction.java': act('order'),
        'com/example/ship/ListAction.java': act('ship').replace('com.opensymphony.xwork2.ActionSupport', 'Base'),
        'com/example/ship/Base.java':
          'package com.example.ship; public class Base extends com.opensymphony.xwork2.ActionSupport { }',
      },
      {
        [`${RES}/struts.xml`]: `<struts><package name="a" extends="struts-default">
<action name="order" class="com.example.order.ListAction"><result>/order.jsp</result></action>
<action name="ship" class="com.example.ship.ListAction"><result>/ship.jsp</result></action></package></struts>`,
        [`${RES}/com/example/order/ListAction.properties`]: 'title=受注\n',
        [`${RES}/com/example/order/package.properties`]: 'note=受注の一覧\n',
        [`${RES}/com/example/ship/Base.properties`]: 'title=出荷\n',
        [`${RES}/com/example/ship/package.properties`]: 'note=出荷の一覧\n',
        [`${WEB}/order.jsp`]: page,
        [`${WEB}/ship.jsp`]: page,
      },
      {
        'com/opensymphony/xwork2/ActionSupport.java':
          'package com.opensymphony.xwork2; public class ActionSupport { public static final String SUCCESS = "success"; public String execute() throws Exception { return SUCCESS; } }',
      },
    );
    assert.deepEqual(texts(screen(r, 'order.jsp')), ['受注', '受注の一覧']);
    assert.deepEqual(texts(screen(r, 'ship.jsp')), ['出荷', '出荷の一覧']);
  });
});

describe('JSF と Thymeleaf の文言', () => {
  it('JSF の #{変数[キー]} と、faces-config.xml の変数の指定を反映する', async () => {
    const r = await analyze({
      [`${RES}/order_ja.properties`]: 'lot.no=受注番号\n',
      [`${RES}/ship_ja.properties`]: 'lot.no=ロット番号\nsave=保存\n',
      [`${WEB}/WEB-INF/faces-config.xml`]:
        '<faces-config><application><resource-bundle><base-name>ship</base-name><var>msg</var></resource-bundle></application></faces-config>',
      [`${WEB}/a.xhtml`]: `<html xmlns:h="http://java.sun.com/jsf/html"><body><h:form><p>#{msg['lot.no']}</p>
<p>#{msg.save}</p><p>#{bean.name}</p></h:form></body></html>`,
    });
    assert.deepEqual(texts(screen(r, 'a.xhtml')), ['ロット番号', '保存', '＜bean.name＞']);
  });
  it('Thymeleaf の #{…} を、文言・引数・項目名・ボタンの名称に反映する', async () => {
    const r = await analyze({
      [`${RES}/messages.properties`]: 'lot.no=Lot No\nsave=Save\nnew=New\n',
      [`${RES}/messages_ja.properties`]: 'lot.no=ロット番号\nsave=保存\nhello={0} さん\nqty=数量\n',
      [`${RES}/templates/a.html`]: `<html xmlns:th="http://www.thymeleaf.org"><body><form th:action="@{/save}" method="post">
<input name="q" th:placeholder="#{qty}"><h1 th:text="#{lot.no}">見本</h1><p>[[#{hello(\${user})}]]</p><p th:text="#{hello('A')}">x</p>
<p th:text="\${edit} ? #{save} : #{new}">x</p>
<label for="n" th:text="#{lot.no}">L</label><input id="n" name="n">
<button type="submit" th:text="#{save}">Submit</button></form></body></html>`,
    });
    const sc = screen(r, 'a.html');
    assert.deepEqual(texts(sc), ['ロット番号', '＜user＞', 'さん', 'A さん', '保存', 'ロット番号', '保存']);
    assert.deepEqual(
      elements(sc).flatMap((n) => (n.i ? [n.i.t] : [])),
      ['数量', 'ロット番号'],
    );
    assert.ok(r.nodes.some((n) => n.k === 'event' && /保存/.test(n.n)));
  });
});

describe('Vue の文言', () => {
  const page = `<script setup lang="ts">import { useI18n } from 'vue-i18n'; const { t } = useI18n();</script>
<template><div><p>{{ t('lot.no') }}</p><p>{{ $t('hello', { name: 'A' }) }}</p></div></template>`;
  const JA = "{ lot: { no: 'ロット番号' }, hello: '{name} さん' }";
  const EN = "{ lot: { no: 'Lot No' }, hello: 'Hi {name}' }";
  const shown = async (o, name = 'A.vue') => texts(screen(await analyze({ 'src/views/A.vue': page, ...o }), name));
  const expected = ['ロット番号', 'A さん'];

  it('TypeScript と YAML のファイルを読み取る', async () => {
    assert.deepEqual(
      await shown({
        'src/locales/en.ts': `export default ${EN}`,
        'src/locales/ja.ts': `export default ${JA} as const`,
      }),
      expected,
    );
    assert.deepEqual(await shown({ 'src/locales/ja.yml': "lot:\n  no: ロット番号\nhello: '{name} さん'\n" }), expected);
  });
  it('createI18n に指定した文言を、import した値も含めて読み取る', async () => {
    assert.deepEqual(
      await shown({
        'src/plugins/text.ts': `import { createI18n } from 'vue-i18n'; import lot from '../text/lot'; import { hello } from '@/text/hello';
const en = ${EN}; const ja = { lot, ...hello };
export default createI18n({ locale: 'ja', messages: { en, ja } });`,
        'src/text/lot.ts': "export default { no: 'ロット番号' };",
        'src/text/hello.ts': "export const hello = { hello: '{name} さん' };",
      }),
      expected,
    );
  });
  it('<i18n> ブロックの文言は、その部品だけに使用する', async () => {
    const r = await analyze({
      'src/views/A.vue': `${page}\n<i18n>{ "ja": { "lot": { "no": "ロットA" } }, "en": { "lot": { "no": "Lot A" } } }</i18n>`,
      'src/views/B.vue': `${page}\n<i18n lang="yaml" locale="ja">\nlot:\n  no: ロットB\n</i18n>`,
      'src/views/C.vue': page,
      'src/locales/ja.json': '{ "lot": { "no": "ロット番号" }, "hello": "{name} さん" }',
    });
    assert.deepEqual(
      ['A.vue', 'B.vue', 'C.vue'].map((x) => texts(screen(r, x))[0]),
      ['ロットA', 'ロットB', 'ロット番号'],
    );
  });
  it('日本語の文言がないキーは、ほかの言語のすべてのファイルから検索する', async () => {
    assert.deepEqual(
      await shown({
        'src/locales/en/a.json': '{ "x": "X" }',
        'src/locales/en/b.json': '{ "lot": { "no": "Lot No" }, "hello": "Hi {name}" }',
        'src/locales/ja/b.json': '{ "hello": "{name} さん" }',
      }),
      ['Lot No', 'A さん'],
    );
  });
});

describe('GWT の文言', () => {
  const D = `${RES}/com/example/client/Txt`;
  const I18N = 'com/google/gwt/i18n/client';
  const pkg = 'package com.google.gwt.i18n.client;';
  const stubs = {
    ...GWT_STUBS,
    [`${I18N}/LocalizableResource.java`]: `${pkg} public interface LocalizableResource { @interface Key { String value(); } }`,
    [`${I18N}/Messages.java`]: `${pkg} public interface Messages extends LocalizableResource { @interface DefaultMessage { String value(); } }`,
  };
  const labels = async (props) => {
    const r = await analyzeJava(
      {
        'com/example/client/Txt.java': `package com.example.client; import com.google.gwt.i18n.client.*;
public interface Txt extends Messages { @DefaultMessage("Lot No") String lotNo(); @Key("btn.save") String save(); }`,
        'com/example/client/App.java': `package com.example.client; import com.google.gwt.core.client.*; import com.google.gwt.user.client.ui.*;
public class App extends Composite implements EntryPoint { Txt t = GWT.create(Txt.class);
public App() { VerticalPanel p = new VerticalPanel(); initWidget(p); p.add(new Label(t.lotNo())); p.add(new Label(t.save())); }
public void onModuleLoad() {} }`,
      },
      {
        'src/main/java/com/example/App.gwt.xml':
          '<module rename-to="app"><entry-point class="com.example.client.App"/></module>',
        ...props,
      },
      stubs,
    );
    return texts(screen(r, 'client/App'));
  };
  it('国を指定した日本語のファイルと、@Key のキーを使用する', { skip }, async () => {
    assert.deepEqual(
      await labels({
        [`${D}_en.properties`]: 'lotNo=Lot\nbtn.save=Save\n',
        [`${D}_ja_JP.properties`]: 'lotNo=ロット番号\nbtn.save=保存\n',
      }),
      ['ロット番号', '保存'],
    );
  });
  it('日本語も既定の文言もない場合は、ほかの言語の文言を使用する', { skip }, async () => {
    assert.deepEqual(await labels({ [`${D}_en.properties`]: 'lotNo=Lot\nbtn.save=Save\n' }), ['Lot No', 'Save']);
  });
});
