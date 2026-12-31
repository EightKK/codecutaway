// 画面イメージのうち、GWT と SmartGWT の画面。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mapOf } from '../analyze.mjs';
import { GWT_STUBS } from '../gwt.mjs';
import { analyzeJava, skip } from '../java.mjs';
import { elements, outline, screen } from '../screens.mjs';

const C = 'com/example/client';
const IMPORTS = `package com.example.client;
import com.google.gwt.core.client.*;
import com.google.gwt.event.dom.client.*;
import com.google.gwt.uibinder.client.*;
import com.google.gwt.user.client.rpc.*;
import com.google.gwt.user.client.ui.*;
`;
const ITEM = {
  'com/example/shared/Item.java': `package com.example.shared;
public class Item {
  private String code; private String name;
  public String getCode() { return code; } public void setCode(String v) { code = v; }
  public String getName() { return name; } public void setName(String v) { name = v; }
}`,
  [`${C}/ItemService.java`]: `${IMPORTS}import com.example.shared.Item;
@RemoteServiceRelativePath("item") public interface ItemService extends RemoteService { Item find(Long id); void save(Item i); }`,
  [`${C}/ItemServiceAsync.java`]: `${IMPORTS}import com.example.shared.Item;
public interface ItemServiceAsync { void find(Long id, AsyncCallback<Item> cb); void save(Item i, AsyncCallback<Void> cb); }`,
  'com/example/server/ItemServiceImpl.java': `package com.example.server;
import com.example.shared.Item;
public class ItemServiceImpl extends com.google.gwt.user.server.rpc.RemoteServiceServlet implements com.example.client.ItemService {
  private org.springframework.jdbc.core.JdbcTemplate jdbc;
  public Item find(Long id) { return new Item(); }
  public void save(Item i) { jdbc.update("insert into item (item_code, item_name) values (?, ?)", i.getCode(), i.getName()); }
}`,
};
const MODULE = {
  'src/main/java/com/example/App.gwt.xml': `<module rename-to="app"><entry-point class="com.example.client.App"/></module>`,
};
const analyze = (sources, others = {}) => analyzeJava(sources, { ...MODULE, ...others }, GWT_STUBS);

describe('GWT の画面', { skip }, () => {
  it('部品の生成と配置から画面を組み立て、応答の値を求める', async () => {
    const r = await analyze({
      ...ITEM,
      [`${C}/ItemForm.java`]: `${IMPORTS}import com.example.shared.Item;
/** 品目の編集 */
public class ItemForm extends Composite {
  private final ItemServiceAsync service = GWT.create(ItemService.class);
  private final TextBox code = new TextBox();
  private final TextBox name = new TextBox();
  private final ListBox kind = new ListBox();
  public ItemForm(Long id) {
    FlexTable t = new FlexTable();
    code.setMaxLength(20);
    kind.addItem("製品", "1");
    row(t, 0, "品目コード", code);
    row(t, 1, "品目名", name);
    row(t, 2, "区分", kind);
    VerticalPanel p = new VerticalPanel();
    p.add(t);
    p.add(new Button("保存", e -> save()));
    initWidget(p);
    service.find(id, new AsyncCallback<Item>() {
      public void onFailure(Throwable x) {}
      public void onSuccess(Item i) { code.setText(i.getCode()); name.setText(i.getName()); }
    });
  }
  private void row(FlexTable t, int r, String label, Widget w) { t.setText(r, 0, label); t.setWidget(r, 1, w); }
  private void save() {
    Item i = new Item();
    i.setCode(code.getText());
    i.setName(name.getText());
    service.save(i, null);
  }
}`,
    });
    const sc = screen(r, 'ItemForm');
    const l = outline(sc).map((x) => x.trim());
    assert.deepEqual(
      l.filter((x) => !/^(table|tbody|tr|td)$/.test(x)),
      [
        '品目コード',
        'input 「品目コード」 =＜code＞',
        '品目名',
        'input 「品目名」 =＜name＞',
        '区分',
        'select 「区分」',
        'option =1',
        '製品',
        'button',
        '保存',
      ],
    );
    assert.match(sc.o[0].a.join(), /ItemService\.find/);
    const [code] = elements(sc).filter((n) => n.i);
    assert.equal(code.a.maxlength, '20');
    assert.ok(code.i.m.includes(`${C}/ItemForm.code`));
    assert.equal(elements(sc).filter((n) => n.v).length, 1);
    assert.equal(r.nodes.find((n) => n.id === `w:${C}/ItemForm`).d, '品目の編集');
  });

  it('EntryPoint の画面を、読み込む HTML の中に配置し、タブとダイアログの表示を切り替える', async () => {
    const r = await analyze(
      {
        [`${C}/App.java`]: `${IMPORTS}
public class App implements EntryPoint {
  public void onModuleLoad() {
    TabPanel tabs = new TabPanel();
    tabs.add(new Label("一覧の内容"), "一覧");
    tabs.add(new Label("設定の内容"), "設定");
    tabs.selectTab(0);
    Button b = new Button("新規登録");
    b.addClickHandler(new ClickHandler() { public void onClick(ClickEvent e) { open(); } });
    RootPanel.get("main").add(b);
    RootPanel.get("main").add(tabs);
  }
  private void open() { DialogBox d = new DialogBox(); d.setText("品目の登録"); d.setWidget(new TextBox()); d.center(); }
}`,
      },
      {
        'src/main/webapp/App.html': `<html><head><script src="app/app.nocache.js"></script></head><body><h1>在庫管理</h1><div id="main"></div></body></html>`,
      },
    );
    assert.equal(r.screens.list['f:src/main/webapp/App.html'], undefined);
    const sc = screen(r, 'client/App');
    const l = outline(sc);
    assert.deepEqual(l.slice(0, 4), ['h1', ' 在庫管理', 'div', ' button']);
    assert.ok(l.some((x) => /一覧の内容/.test(x)));
    const tabs = elements(sc).filter((n) => n.sw);
    assert.ok(tabs.length >= 2);
    assert.ok(sc.w.some((w) => w.d === -1 && /「新規登録」で開くダイアログ/.test(w.c[0])));
  });

  it('UiBinder の定義から画面を組み立てる', async () => {
    const r = await analyze(
      {
        [`${C}/Receipt.java`]: `${IMPORTS}
public class Receipt extends Composite {
  interface Binder extends UiBinder<Widget, Receipt> {}
  private static final Binder BINDER = GWT.create(Binder.class);
  @UiField TextBox lotNo;
  @UiField Button save;
  public Receipt() { initWidget(BINDER.createAndBindUi(this)); }
  @UiHandler("save") void onSave(ClickEvent e) {}
}`,
      },
      {
        [`src/main/java/${C}/Receipt.ui.xml`]: `<ui:UiBinder xmlns:ui="urn:ui:com.google.gwt.uibinder" xmlns:g="urn:import:com.google.gwt.user.client.ui">
<g:HTMLPanel><h2>入庫の登録</h2><label>ロット番号</label><g:TextBox ui:field="lotNo" maxLength="30"/><g:Button ui:field="save">登録</g:Button></g:HTMLPanel></ui:UiBinder>`,
      },
    );
    const sc = screen(r, 'Receipt');
    assert.deepEqual(
      outline(sc).map((x) => x.trim()),
      ['div', 'h2', '入庫の登録', 'label', 'ロット番号', 'input 「ロット番号」', 'button', '登録'],
    );
    assert.equal(elements(sc).find((n) => n.n === 'button').v.length, 1);
  });

  it('null を渡す部品や、呼び出し元の多い処理があっても、画面を最後まで表示する', async () => {
    const step = (i) => `
  static String f${i}(String s) { return s == null ? null : f${i + 1}(s + "a") + f${i + 1}(s + "b"); }`;
    const r = await analyze({
      [`${C}/Tools.java`]: `${IMPORTS}
class Tools { static String title;
  static void init(String s) { title = f0(s); }${Array.from({ length: 16 }, (_, i) => step(i)).join('')}
  static String f16(String s) { return s; } }`,
      [`${C}/App.java`]: `${IMPORTS}
public class App implements EntryPoint { private Widget last;
  public void onModuleLoad() { Tools.init(String.valueOf(GWT.create(App.class))); RootPanel.get("app").add(new ToolPanel(null)); } }`,
      [`${C}/ToolPanel.java`]: `${IMPORTS}
public class ToolPanel extends Composite {
  public ToolPanel(Widget icon) { VerticalPanel p = new VerticalPanel(); initWidget(p);
    if (icon != null) { p.add(icon); }
    p.add(new Label(Tools.title)); p.add(new TextBox()); p.add(new Button("設定", e -> hide())); p.add(new Button("終了")); }
  void hide() { setVisible(false); } }`,
    });
    assert.deepEqual(
      r.issues.filter((i) => i.k === 'parse').map((i) => i.m),
      [],
    );
    const sc = screen(r, 'ToolPanel');
    assert.ok(!sc.over);
    assert.deepEqual(
      outline(sc)
        .filter((x) => /設定|終了/.test(x))
        .map((x) => x.trim()),
      ['設定', '終了'],
    );
  });
});

describe('SmartGWT の画面', { skip }, () => {
  it('DataSource の項目から、一覧の列と入力欄を表示する', async () => {
    const r = await analyze(
      {
        [`${C}/LotPanel.java`]: `package com.example.client;
import com.smartgwt.client.data.*;
import com.smartgwt.client.widgets.*;
import com.smartgwt.client.widgets.form.*;
import com.smartgwt.client.widgets.form.fields.*;
import com.smartgwt.client.widgets.grid.*;
import com.smartgwt.client.widgets.layout.*;
public class LotPanel extends VLayout {
  public LotPanel() {
    ListGrid grid = new ListGrid();
    grid.setDataSource(DataSource.get("lot"));
    grid.setFields(new ListGridField("lot_no"), new ListGridField("status", "状態"));
    DynamicForm form = new DynamicForm();
    form.setDataSource(DataSource.get("lot"));
    TextItem no = new TextItem("lot_no", "ロット番号");
    no.setRequired(true);
    SelectItem status = new SelectItem("status", "状態");
    status.setValueMap("使用可", "保留");
    form.setFields(no, status);
    IButton save = new IButton("保存");
    save.addClickHandler(e -> form.saveData());
    setMembers(grid, form, save);
  }
}`,
      },
      {
        'src/main/webapp/ds/lot.ds.xml': `<DataSource ID="lot" serverType="sql" tableName="lot"><fields>
<field name="lot_no" title="ロット番号" type="text" length="30" primaryKey="true"/><field name="status" title="状態" type="text"/></fields></DataSource>`,
      },
    );
    const sc = screen(r, 'LotPanel');
    const l = elements(sc);
    const text = (n) => (n.k || []).map((k) => (typeof k === 'string' ? k : k.n ? text(k) : '')).join('');
    assert.deepEqual(l.filter((n) => n.n === 'th').map(text), ['ロット番号', '状態']);
    assert.deepEqual(
      l.filter((n) => n.i).map((n) => [n.i.t, !!n.i.q, n.i.m[0]]),
      [
        ['ロット番号', true, '#lot_no'],
        ['状態', false, '#status'],
      ],
    );
    assert.deepEqual(
      l
        .filter((n) => n.n === 'option')
        .map(text)
        .filter(Boolean),
      ['使用可', '保留'],
    );
    assert.ok(sc.o.every((o) => o.a.includes('a:DS lot.fetch')));
    // DDL がないため、項目の定義からテーブルを作成する
    const map = mapOf(r);
    assert.deepEqual(map.names('table'), ['lot']);
    assert.deepEqual(map.operations('DS lot.update'), ['U lot']);
    assert.deepEqual(
      r.issues.filter((i) => i.k === 'table').map((i) => i.m),
      [],
    );
  });
});
