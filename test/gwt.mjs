// GWT・SmartGWT のテスト用の宣言。画面の解析に必要なクラスとメソッドだけを、独自に用意する。
const file = (name, text) => {
  const i = name.lastIndexOf('.');
  return [`${name.replaceAll('.', '/')}.java`, `package ${name.slice(0, i)};\n${text}\n`];
};
const UI = 'com.google.gwt.user.client.ui';
const SG = 'com.smartgwt.client.widgets';
const ui = (name, parent, body = '') =>
  file(
    `${UI}.${name}`,
    `import com.google.gwt.event.dom.client.*;\npublic class ${name}${parent ? ` extends ${parent}` : ''} { ${body} }`,
  );
const sg = (name, parent, body = '', imports = '') => {
  const i = name.lastIndexOf('.');
  return file(
    `${SG}.${name}`,
    `import com.smartgwt.client.widgets.*; import com.smartgwt.client.widgets.events.*; import com.smartgwt.client.data.*; ${imports}
public class ${name.slice(i + 1)}${parent ? ` extends ${parent}` : ''} { ${body} }`,
  );
};

/** パッケージからのパスとソースの組。 */
export const GWT_STUBS = Object.fromEntries([
  file('com.google.gwt.core.client.EntryPoint', 'public interface EntryPoint { void onModuleLoad(); }'),
  file(
    'com.google.gwt.core.client.GWT',
    'public class GWT { public static <T> T create(Class<?> c) { return null; } }',
  ),
  file('com.google.gwt.event.dom.client.ClickEvent', 'public class ClickEvent {}'),
  file('com.google.gwt.event.dom.client.ClickHandler', 'public interface ClickHandler { void onClick(ClickEvent e); }'),
  file(
    'com.google.gwt.user.client.rpc.AsyncCallback',
    'public interface AsyncCallback<T> { void onFailure(Throwable t); void onSuccess(T r); }',
  ),
  file('com.google.gwt.user.client.rpc.RemoteService', 'public interface RemoteService {}'),
  file(
    'com.google.gwt.user.client.rpc.RemoteServiceRelativePath',
    'import java.lang.annotation.*;\n@Retention(RetentionPolicy.RUNTIME) public @interface RemoteServiceRelativePath { String value(); }',
  ),
  file('com.google.gwt.user.server.rpc.RemoteServiceServlet', 'public class RemoteServiceServlet {}'),
  file('com.google.gwt.uibinder.client.UiBinder', 'public interface UiBinder<U, O> { U createAndBindUi(O owner); }'),
  file(
    'com.google.gwt.uibinder.client.UiField',
    'import java.lang.annotation.*;\n@Retention(RetentionPolicy.RUNTIME) public @interface UiField { boolean provided() default false; }',
  ),
  file(
    'com.google.gwt.uibinder.client.UiHandler',
    'import java.lang.annotation.*;\n@Retention(RetentionPolicy.RUNTIME) public @interface UiHandler { String[] value(); }',
  ),
  ui('Widget', '', 'public void setVisible(boolean v) {} public void setStyleName(String s) {}'),
  ui('Composite', 'Widget', 'protected void initWidget(Widget w) {}'),
  ui('Panel', 'Widget', 'public void add(Widget w) {} public void clear() {}'),
  ui('VerticalPanel', 'Panel'),
  ui('HorizontalPanel', 'Panel'),
  ui('RootPanel', 'Panel', 'public static RootPanel get(String id) { return null; }'),
  ui('TabPanel', 'Panel', 'public void add(Widget w, String t) {} public void selectTab(int i) {}'),
  ui(
    'DialogBox',
    'Panel',
    'public void setText(String t) {} public void setWidget(Widget w) {} public void center() {} public void hide() {}',
  ),
  ui(
    'FlexTable',
    'Panel',
    'public void setText(int r, int c, String t) {} public void setWidget(int r, int c, Widget w) {}',
  ),
  ui('Label', 'Widget', 'public Label() {} public Label(String t) {} public void setText(String t) {}'),
  ui(
    'Button',
    'Widget',
    'public Button(String t) {} public Button(String t, ClickHandler h) {} public void addClickHandler(ClickHandler h) {}',
  ),
  ui(
    'TextBox',
    'Widget',
    'public String getText() { return ""; } public void setText(String t) {} public void setMaxLength(int n) {}',
  ),
  ui(
    'CheckBox',
    'Widget',
    'public CheckBox(String t) {} public Boolean getValue() { return null; } public void setValue(Boolean v) {}',
  ),
  ui('ListBox', 'Widget', 'public void addItem(String t, String v) {}'),
  file(
    'com.smartgwt.client.data.DataSource',
    'public class DataSource { public static DataSource get(String id) { return null; } }',
  ),
  file('com.smartgwt.client.widgets.events.ClickEvent', 'public class ClickEvent {}'),
  file(
    'com.smartgwt.client.widgets.events.ClickHandler',
    'public interface ClickHandler { void onClick(ClickEvent e); }',
  ),
  sg('Canvas', '', 'public void draw() {}'),
  sg('IButton', 'Canvas', 'public IButton(String t) {} public void addClickHandler(ClickHandler h) {}'),
  sg('layout.VLayout', 'Canvas', 'public void addMember(Canvas c) {} public void setMembers(Canvas... c) {}'),
  sg('grid.ListGridField', '', 'public ListGridField(String n) {} public ListGridField(String n, String t) {}'),
  sg(
    'grid.ListGrid',
    'Canvas',
    'public void setDataSource(DataSource d) {} public void setFields(ListGridField... f) {}',
  ),
  sg('form.fields.FormItem', '', 'public void setRequired(Boolean b) {}'),
  sg('form.fields.TextItem', 'FormItem', 'public TextItem(String n, String t) {}'),
  sg(
    'form.fields.SelectItem',
    'FormItem',
    'public SelectItem(String n, String t) {} public void setValueMap(String... v) {}',
  ),
  sg(
    'form.DynamicForm',
    'Canvas',
    'public void setDataSource(DataSource d) {} public void setFields(FormItem... f) {} public void saveData() {}',
    'import com.smartgwt.client.widgets.form.fields.*;',
  ),
]);
