// Struts・Spring MVC の処理と、画面のリクエスト・移動先の対応付け。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mapOf } from '../analyze.mjs';
import { analyzeJava, skip } from '../java.mjs';

const STRUTS2 = {
  'com/opensymphony/xwork2/ActionSupport.java':
    'package com.opensymphony.xwork2; public class ActionSupport { public String execute() { return "success"; } }',
  'org/apache/struts2/convention/annotation/Namespace.java':
    'package org.apache.struts2.convention.annotation; import java.lang.annotation.*; @Retention(RetentionPolicy.RUNTIME) public @interface Namespace { String value(); }',
  'org/apache/struts2/convention/annotation/Action.java':
    'package org.apache.struts2.convention.annotation; import java.lang.annotation.*; @Retention(RetentionPolicy.RUNTIME) public @interface Action { String value(); Result[] results() default {}; }',
  'org/apache/struts2/convention/annotation/Result.java':
    'package org.apache.struts2.convention.annotation; import java.lang.annotation.*; @Retention(RetentionPolicy.RUNTIME) public @interface Result { String name() default "success"; String type() default ""; String location() default ""; String[] params() default {}; }',
};
const jsp = (body) => `<html><body>${body}</body></html>`;
/** 要素から移動する先。 */
const moves = (r, from) =>
  r.edges
    .filter((e) => e.k === 'nav' && r.nodes.find((n) => n.id === e.s)?.id.includes(`.${from}(`))
    .map((e) => e.t)
    .sort();

describe('Struts 2', { skip }, () => {
  it('継承元のパッケージの共通の結果と、戻り値のないメソッドを反映する', async () => {
    const r = await analyzeJava(
      {
        'app/LotAction.java': `package app; import com.opensymphony.xwork2.ActionSupport;
public class LotAction extends ActionSupport { public String list() { return "success"; } public void getMessage() { System.out.println("ok"); } public void validate() {} }`,
      },
      {
        'src/main/resources/struts.xml': `<struts><package name="base" extends="struts-default"><global-results><result name="error">/error.jsp</result><result name="success">/base.jsp</result></global-results></package>
<package name="lot" extends="base" namespace="/lot"><global-results><result name="success">/lots.jsp</result></global-results><action name="lot_*" class="app.LotAction" method="{1}"/></package></struts>`,
        'src/main/webapp/error.jsp': jsp('エラー'),
        'src/main/webapp/base.jsp': jsp('共通'),
        'src/main/webapp/lots.jsp': jsp('一覧'),
      },
      STRUTS2,
    );
    const names = mapOf(r).names('api');
    assert.ok(names.some((n) => n.endsWith('/lot/lot_getMessage.action')));
    assert.ok(!names.some((n) => /validate/.test(n)));
    assert.deepEqual(moves(r, 'list'), ['f:src/main/webapp/error.jsp', 'f:src/main/webapp/lots.jsp']);
  });

  it('共通の結果のファイルがない場合は、設定ファイルの位置で1回だけ通知する', async () => {
    const r = await analyzeJava(
      {
        'app/LotAction.java': `package app; import com.opensymphony.xwork2.ActionSupport;
public class LotAction extends ActionSupport { public String list() { return "success"; } public String save() { return "success"; } }`,
      },
      {
        'src/main/resources/struts.xml': `<struts><package name="base"><global-results><result name="error">/none.jsp</result></global-results></package>
<package name="lot" extends="base"><action name="lot_*" class="app.LotAction" method="{1}"/></package></struts>`,
        'src/main/webapp/lots.jsp': jsp('一覧'),
      },
      STRUTS2,
    );
    assert.deepEqual(
      r.issues.filter((i) => i.k === 'noapi').map((i) => [i.m, i.f, i.l]),
      [['画面のファイルが見つかりません: /none.jsp', 'src/main/resources/struts.xml', 1]],
    );
  });

  it('アノテーションで指定した、ほかの Action へのリダイレクトを反映する', async () => {
    const r = await analyzeJava(
      {
        'app/action/SaveAction.java': `package app.action; import com.opensymphony.xwork2.ActionSupport; import org.apache.struts2.convention.annotation.*;
@Namespace("/lot") public class SaveAction extends ActionSupport {
  @Action(value = "save", results = { @Result(type = "redirectAction", params = { "actionName", "list", "namespace", "/lot" }), @Result(name = "input", location = "/input.jsp") }) public String save() { return "success"; }
  @Action("list") public String list() { return "success"; } }`,
      },
      { 'src/main/webapp/input.jsp': jsp('入力') },
      STRUTS2,
    );
    assert.deepEqual(moves(r, 'save'), ['a:ANY /lot/list.action', 'f:src/main/webapp/input.jsp']);
  });

  it('コンテキストパスを直接書いた URL を、API と画面に対応付ける', async () => {
    const r = await analyzeJava(
      {
        'app/LotAction.java': `package app; import com.opensymphony.xwork2.ActionSupport;
public class LotAction extends ActionSupport { public String list() { return "success"; } }`,
      },
      {
        'src/main/resources/struts.xml':
          '<struts><package name="lot" extends="struts-default"><action name="lot_*" class="app.LotAction" method="{1}"><result>/lots.jsp</result></action></package></struts>',
        'src/main/webapp/lots.jsp': jsp(
          '<form action="/shop/lot_list.action" method="post"><input name="a"></form><a href="/shop/help.jsp">説明</a><script>$.get("/other/none.action")</script>',
        ),
        'src/main/webapp/help.jsp': jsp('説明'),
      },
      STRUTS2,
    );
    const to = r.edges.filter((e) => e.s.startsWith('f:src/main/webapp/lots.jsp')).map((e) => e.t);
    assert.ok(to.includes('a:ANY /lot_list.action'), to.join());
    assert.ok(to.includes('f:src/main/webapp/help.jsp'), to.join());
    assert.deepEqual(
      r.issues.filter((i) => i.k === 'noapi').map((i) => i.m),
      ['対応する API が見つかりません: GET /other/none.action'],
    );
  });
});

describe('Struts 1', { skip }, () => {
  it('接頭辞の異なるタグライブラリーと、スクリプトの中のタグの URL を、API に対応付ける', async () => {
    const r = await analyzeJava(
      {
        'app/LotAction.java': `package app; public class LotAction extends org.apache.struts.action.Action { public Object execute(org.apache.struts.action.ActionMapping a, Object b, Object c, Object d) { return null; } }`,
      },
      {
        'src/main/webapp/WEB-INF/struts-config.xml':
          '<struts-config><action-mappings><action path="/lot" type="app.LotAction"/><action path="/check" type="app.LotAction"/></action-mappings></struts-config>',
        'src/main/webapp/lot.jsp': `<%@ taglib uri="http://struts.apache.org/tags-html-el" prefix="html-el"%><%@ taglib uri="http://java.sun.com/jsp/jstl/core" prefix="c"%>
<html><body><html-el:form action="/lot"><html-el:text property="lotNo"/></html-el:form>
<script><c:url var="checkUrl" value="/check.do"/><c:if test="\${on}">
function check() { $.get("<c:out value='\${checkUrl}'/>?no=1", function () {}); }</c:if></script><button onclick="check()">確認</button></body></html>`,
      },
      {
        'org/apache/struts/action/Action.java': 'package org.apache.struts.action; public class Action {}',
        'org/apache/struts/action/ActionMapping.java':
          'package org.apache.struts.action; public class ActionMapping {}',
      },
    );
    const to = new Set(r.edges.filter((e) => e.k === 'http').map((e) => e.t));
    assert.deepEqual([...to].sort(), ['a:ANY /check.do', 'a:ANY /lot.do']);
  });
});

describe('Spring MVC', { skip }, () => {
  it('相対 URL へのリダイレクトを、リクエストの URL を基準に解決する', async () => {
    const r = await analyzeJava(
      {
        'app/LotController.java': `package app; import org.springframework.stereotype.Controller; import org.springframework.web.bind.annotation.*;
@Controller public class LotController {
  @GetMapping("/admin/lots/list.htm") public String list() { return "lots"; }
  @PostMapping("/admin/lots/edit.htm") public String save() { return "redirect:list.htm"; } }`,
      },
      { 'src/main/webapp/lots.jsp': jsp('一覧') },
      {
        'org/springframework/stereotype/Controller.java':
          'package org.springframework.stereotype; import java.lang.annotation.*; @Retention(RetentionPolicy.RUNTIME) public @interface Controller {}',
      },
    );
    assert.deepEqual(moves(r, 'save'), ['a:GET /admin/lots/list.htm']);
    assert.deepEqual(r.issues, []);
  });
});
