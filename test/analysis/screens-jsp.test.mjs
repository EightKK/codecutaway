// 画面イメージのうち、JSP と、JSP で使用するタグライブラリー・JSF の画面。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeFiles } from '../analyze.mjs';
import { elements, outline, screen } from '../screens.mjs';

const WEB = 'src/main/webapp';
const analyze = (o) => analyzeFiles(Object.entries(o).map(([p, text]) => ({ path: `${WEB}/${p}`, text })));
const inputs = (sc) => elements(sc).flatMap((n) => (n.i ? [n.i.t] : []));

describe('JSP の画面', () => {
  it('スクリプトレットの条件・繰り返し・変数を反映する', async () => {
    const r = await analyze({
      'lots.jsp': `<%@ page import="java.util.*" %><html><body>
<% List<Lot> lots = (List<Lot>) request.getAttribute("lots"); %>
<table><tr><th>ロット番号<th>数量</tr>
<% if (lots == null || lots.isEmpty()) { %><tr><td>ロットがありません。</td></tr>
<% } else { for (int i = 0; i < lots.size(); i++) { Lot lot = lots.get(i); %>
<tr><td><%= lot.getLotNo() %></td><td><%= Format.number(lot.getQuantity()) %></td></tr>
<% } } %></table></body></html>`,
    });
    assert.deepEqual(outline(screen(r, 'lots.jsp')), [
      'table',
      ' tr',
      '  th',
      '   ロット番号',
      '  th',
      '   数量',
      ' tr [lots == null || lots.isEmpty()：非表示]',
      '  td',
      '   ロットがありません。',
      ' tr [それ以外]',
      '  td',
      '   ＜lots.lotNo＞',
      '  td',
      '   ＜lots.quantity＞',
    ]);
  });

  it('タグファイルを展開し、入力欄の項目名を属性から求める', async () => {
    const r = await analyze({
      'hold.jsp': `<%@ taglib prefix="t" tagdir="/WEB-INF/tags" %>
<t:page title="保留の登録"><jsp:attribute name="menu"><a href="/lots">ロット一覧</a></jsp:attribute>
<jsp:body><form action="/holds" method="post"><t:field label="理由" path="reason" value="\${hold.reason}"/><t:field label="備考" path="note"/></form></jsp:body></t:page>`,
      'WEB-INF/tags/page.tag': `<%@ attribute name="title" %><%@ attribute name="menu" fragment="true" %>
<html><head><title>\${title}</title></head><body><h1>\${title}</h1><nav><jsp:invoke fragment="menu"/></nav><main><jsp:doBody/></main></body></html>`,
      'WEB-INF/tags/field.tag': `<%@ attribute name="label" %><%@ attribute name="path" %><%@ attribute name="value" %>
<p><label>\${label}</label><input name="\${path}" value="\${value}"></p>`,
    });
    assert.deepEqual(outline(screen(r, 'hold.jsp')), [
      'h1',
      ' 保留の登録',
      'nav',
      ' a',
      '  ロット一覧',
      'main',
      ' form',
      '  p',
      '   label',
      '    理由',
      '   input 「理由」 =＜hold.reason＞',
      '  p',
      '   label',
      '    備考',
      '   input 「備考」',
    ]);
  });

  it('Tiles の定義のレイアウトの中に、画面を配置する', async () => {
    const r = await analyze({
      'WEB-INF/tiles.xml': `<tiles-definitions><definition name="base" template="/WEB-INF/base.jsp">
<put-attribute name="header" value="/WEB-INF/header.jsp"/><put-attribute name="title" value="在庫管理"/></definition>
<definition name="stock" extends="base"><put-attribute name="title" value="在庫一覧"/><put-attribute name="body" value="/WEB-INF/stock.jsp"/></definition></tiles-definitions>`,
      'WEB-INF/base.jsp': `<html><body><tiles:insertAttribute name="header"/><h1><tiles:getAsString name="title"/></h1><tiles:insertAttribute name="body"/></body></html>`,
      'WEB-INF/header.jsp': `<div>共通のヘッダー</div>`,
      'WEB-INF/stock.jsp': `<display:table name="\${stocks}" id="s"><display:column title="品目"><b>\${s.itemName}</b></display:column><display:column property="quantity" title="数量"/></display:table>`,
    });
    assert.deepEqual(
      Object.keys(r.screens.list).map((k) => k.split('/').pop()),
      ['stock.jsp'],
    );
    assert.deepEqual(outline(screen(r, 'stock.jsp')), [
      'div',
      ' 共通のヘッダー',
      'h1',
      ' 在庫一覧',
      'table',
      ' thead',
      '  tr',
      '   th',
      '    品目',
      '   th',
      '    数量',
      ' tbody',
      '  tr',
      '   td',
      '    b',
      '     ＜stocks.itemName＞',
      '   td',
      '    ＜stocks.quantity＞',
    ]);
    // 画面ごとの部分を、共通の部分と区別する
    const own = elements(screen(r, 'stock.jsp')).filter((n) => n.pg);
    assert.deepEqual(
      own.map((n) => n.n),
      ['table'],
    );
  });

  it('SiteMesh の共通の表示とフレームを反映する', async () => {
    const r = await analyze({
      'WEB-INF/decorators.xml': `<decorators defaultdir="/deco"><excludes><pattern>/print.jsp</pattern></excludes>
<decorator name="main" page="main.jsp"><pattern>/*</pattern></decorator></decorators>`,
      'deco/main.jsp': `<html><body><h1><decorator:title/></h1><decorator:body/></body></html>`,
      'item.jsp': `<html><head><title>品目</title></head><body><p>本文</p></body></html>`,
      'print.jsp': `<html><body><p>印刷</p></body></html>`,
      'frames.html': `<html><frameset cols="200,*"><frame src="print.jsp"><frame name="main" src="/top.do"></frameset></html>`,
    });
    assert.deepEqual(outline(screen(r, 'item.jsp')), ['h1', ' 品目', 'p', ' 本文']);
    assert.deepEqual(outline(screen(r, 'print.jsp')), ['p', ' 印刷']);
    const l = elements(screen(r, 'frames.html')).filter((n) => /cc-frame\b/.test(n.c));
    assert.deepEqual(
      l.map((n) => n.s.trim()),
      ['flex: 0 0 200px;', 'flex: 1 1 0;'],
    );
  });

  it('Struts のタグの項目名・選択肢・ボタンを表示する', async () => {
    const r = await analyzeFiles([
      { path: 'src/main/resources/messages.properties', text: 'item.code=品目コード\nbtn.save=保存\n' },
      {
        path: `${WEB}/s1.jsp`,
        text: `<html:html><body><html:form action="/item"><bean:message key="item.code"/><html:text property="code"/>
<logic:iterate id="it" name="itemForm" property="items"><p><bean:write name="it" property="itemName"/></p></logic:iterate>
<html:submit><bean:message key="btn.save"/></html:submit></html:form></body></html:html>`,
      },
      {
        path: `${WEB}/s2.jsp`,
        text: `<html><body><s:form action="save"><s:textfield key="item.code" name="code"/><s:select label="状態" name="status" list="#{'1':'有効','2':'無効'}"/>
<s:submit value="%{getText('btn.save')}"/></s:form></body></html>`,
      },
    ]);
    assert.deepEqual(outline(screen(r, 's1.jsp')), [
      'form',
      ' 品目コード',
      ' input 「品目コード」 =＜code＞',
      ' p',
      '  ＜itemForm.items.itemName＞',
      ' input =保存',
    ]);
    const l = outline(screen(r, 's2.jsp')).map((x) => x.trim());
    assert.deepEqual(
      l.filter((x) => !/^(form|table|tbody|tr|td|label)$/.test(x)),
      [
        '品目コード:',
        'input 「品目コード」 =＜code＞',
        '状態:',
        'select 「状態」 =＜status＞',
        'option =1',
        '有効',
        'option =2',
        '無効',
        'input =保存',
      ],
    );
  });

  it('ほかのタグの中に書いたタグがあっても、入力欄とリンクを表示する', async () => {
    const r = await analyzeFiles([
      { path: 'src/main/resources/messages.properties', text: 'btn.save=保存\n' },
      {
        path: `${WEB}/edit.jsp`,
        text: `<%@ taglib uri="/WEB-INF/app.tld" prefix="app"%><html><head><title>編集</title><body><form action="/a.do">
<input type="text" name="code" value="<c:out value="\${item.code}"/>" <c:if test="\${locked}">readonly="readonly"</c:if>>
<select name="kind"><option value="1" <c:if test="\${item.kind == '1'}">selected</c:if>>部品</option></select>
<a class="<c:if test="\${on}">on</c:if>" href="<app:url value="/list.jsp"/>">一覧</a>
<input type="submit" value='<app:message code="btn.save"/>'></form></body></html>`,
      },
    ]);
    assert.deepEqual(outline(screen(r, 'edit.jsp')), [
      'form',
      ' input 「code」 =＜item.code＞',
      ' select 「kind」',
      '  option =1',
      '   部品',
      ' a',
      '  一覧',
      ' input =保存',
    ]);
  });

  it('spring:bind で対応付けた入力欄と、名前を key だけで指定した Struts 2 の入力欄を表示する', async () => {
    const r = await analyze({
      'bind.jsp': `<html><body><spring:bind path="lot.note"><input type="text" name="\${status.expression}" value="\${status.value}"/></spring:bind>
<s:push value="lot"><s:textfield key="lot.lotNo" theme="simple"/></s:push></body></html>`,
    });
    assert.deepEqual(
      outline(screen(r, 'bind.jsp')).filter((x) => /input/.test(x)),
      ['input 「note」 =＜note＞', 'input 「lot.lotNo」 =＜lot.lotNo＞'],
    );
  });

  it('FreeMarker の条件・繰り返し・マクロ・タグを反映する', async () => {
    const r = await analyze({
      'layout.ftl': `<#macro page title menu=true><html><head><title>\${title}</title></head><body><h1>\${title!"-"}</h1><#nested></body></html></#macro>`,
      'lots.ftl': `<#import "/layout.ftl" as l>
<#-- 一覧 --><@l.page title="ロット一覧">
<#if (lots?size > 0)><table><#list lots as lot><tr class="<#if lot_index % 2 == 0>even<#else>odd</#if>"><td>\${lot.lotNo?html}</td></tr></#list></table>
<#elseif message??><p>\${message}</p><#else><p>ロットがありません。</p></#if>
<@s.form action="save" theme="simple"><@s.textfield name="note" label="備考"/></@s.form></@l.page>`,
    });
    assert.deepEqual(outline(screen(r, 'lots.ftl')), [
      'h1',
      ' ロット一覧',
      'table [fn:length(lots) gt 0]',
      ' tr',
      '  td',
      '   ＜lots.lotNo＞',
      'p [not empty message：非表示]',
      ' ＜message＞',
      'p [それ以外：非表示]',
      ' ロットがありません。',
      'form',
      ' label',
      '  備考',
      ' input 「備考」 =＜note＞',
    ]);
  });

  it('SiteMesh のデコレーターが FreeMarker の場合も、画面の内容を配置する', async () => {
    const r = await analyze({
      'WEB-INF/decorators.xml':
        '<decorators defaultdir="/WEB-INF/decorators"><decorator name="main" page="main.jsp"><pattern>/*</pattern></decorator></decorators>',
      'WEB-INF/decorators/main.jsp':
        '<html><head><title>${title}</title>${head}</head><body><#include "/WEB-INF/header.jsp"><main>${body}</main></body></html>',
      'WEB-INF/header.jsp': '<p>共通のヘッダー</p>',
      'lots.jsp': '<html><head><title>ロット</title></head><body><h1>ロット一覧</h1></body></html>',
    });
    assert.deepEqual(outline(screen(r, 'lots.jsp')), ['p', ' 共通のヘッダー', 'main', ' h1', '  ロット一覧']);
  });

  it('Struts の html:frame の画面を表示し、非表示の iframe を除く', async () => {
    const r = await analyze({
      'frames.jsp':
        '<html:html><frameset cols="200,*"><html:frame href="menu.jsp"/><html:frame page="/main.jsp"/></frameset></html:html>',
      'menu.jsp': '<html><body><p>メニュー</p></body></html>',
      'main.jsp': '<html><body><h1>一覧</h1><iframe name="h" src="" style="width:0;height:0"></iframe></body></html>',
    });
    assert.deepEqual(
      outline(screen(r, 'frames.jsp'))
        .filter((x) => !/div/.test(x))
        .map((x) => x.trim()),
      ['p', 'メニュー', 'h1', '一覧'],
    );
  });

  it('独自のタグの種類を、タグの名前から推定する', async () => {
    const r = await analyze({
      'a.jsp': `<html><body><my:codeSelect name="kind" label="区分"/><my:dateBox property="from" title="開始日"/><my:frame><p>内容</p></my:frame></body></html>`,
    });
    const sc = screen(r, 'a.jsp');
    assert.deepEqual(inputs(sc), ['区分', '開始日']);
    assert.deepEqual(
      elements(sc).map((n) => n.n),
      ['select', 'input', 'p'],
    );
  });
});

describe('JSP の送信する項目', () => {
  it('読み込むファイルとタグファイルの入力欄も、フォームの送信する項目に含める', async () => {
    const r = await analyzeFiles([
      {
        path: 'src/main/resources/struts.xml',
        text: '<struts><package name="d" namespace="/"><action name="save" class="a.Save"/></package></struts>',
      },
      {
        path: `${WEB}/lot.jsp`,
        text: `<%--
  コメント
  （複数行）
--%>
<%@ taglib prefix="t" tagdir="/WEB-INF/tags" %>
<html><body><form action="/save.action" method="post">
<%@ include file="lotFields.jspf" %>
<t:row label="理由" path="reason"/>
</form></body></html>`,
      },
      { path: `${WEB}/lotFields.jspf`, text: '<p>ロット番号 <input name="lotNo"></p>' },
      {
        path: `${WEB}/WEB-INF/tags/row.tag`,
        text: `<%@ taglib prefix="t" tagdir="/WEB-INF/tags" %><%@ attribute name="label" %><%@ attribute name="path" %>
<p>\${label}<t:box name="\${path}" label="\${label}"/></p>`,
      },
      {
        path: `${WEB}/WEB-INF/tags/box.tag`,
        text: `<%@ attribute name="label" %><%@ attribute name="name" %>
<input name="\${name}" title="\${label}">`,
      },
    ]);
    const sent = r.edges.find((e) => e.k === 'http' && e.rq);
    const at = (x) => [x.t, `${x.f}:${x.l}`];
    assert.deepEqual(
      sent.rq.map(([, name, [x]]) => [name, ...at(x)]),
      [
        ['lotNo', 'ロット番号', `${WEB}/lotFields.jspf:1`],
        ['reason', '理由', `${WEB}/lot.jsp:8`],
      ],
    );
    // 画面の入力欄と、送信する項目の位置が一致する
    assert.deepEqual(
      elements(screen(r, 'lot.jsp')).flatMap((n) => (n.i ? [[n.i.t, n.i.m[0]]] : [])),
      sent.rq.map(([, , [x]]) => at(x)),
    );
  });
});

describe('JSF の画面', () => {
  it('テンプレートと部品を展開する', async () => {
    const r = await analyze({
      'layout.xhtml': `<html xmlns:h="h" xmlns:ui="ui"><h:body><h1><ui:insert name="title"/></h1><ui:insert name="body"/></h:body></html>`,
      'item.xhtml': `<ui:composition template="/layout.xhtml"><ui:define name="title">品目の登録</ui:define><ui:define name="body"><h:form>
<h:panelGrid columns="2"><h:outputLabel for="code" value="品目コード"/><h:inputText id="code" value="#{itemBean.item.code}"/></h:panelGrid>
<h:commandButton value="保存" action="#{itemBean.save}"/></h:form>
<h:dataTable value="#{itemBean.items}" var="i"><h:column><f:facet name="header">品目名</f:facet><h:outputText value="#{i.name}"/></h:column></h:dataTable></ui:define></ui:composition>`,
    });
    assert.deepEqual(outline(screen(r, 'item.xhtml')), [
      'h1',
      ' 品目の登録',
      'form',
      ' table',
      '  tbody',
      '   tr',
      '    td',
      '     label',
      '      品目コード',
      '    td',
      '     input 「品目コード」 =＜itemBean.item.code＞',
      ' button',
      '  保存',
      'table',
      ' thead',
      '  tr',
      '   th',
      '    品目名',
      ' tbody',
      '  tr',
      '   td',
      '    ＜itemBean.items.name＞',
    ]);
  });
});
