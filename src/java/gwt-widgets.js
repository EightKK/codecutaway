// GWT・SmartGWT の部品の処理（部品の追加、文字・大きさ・見た目の設定、イベントの登録など）を、部品の情報に反映する。
// 部品の種類は、ライブラリーのクラスの名前から判定する（Ext GWT・GWT Bootstrap などの同じ役割の部品にも対応する）。

const KINDS = [
  [
    'ds',
    /(DataSource|ListStore|TreeStore|ListDataProvider|AsyncDataProvider|DataProvider|LoadConfig|ModelKeyProvider)$/,
  ],
  ['dsf', /^DataSource\w*Field$/],
  [
    'column',
    /^(ListGridField|TreeGridField|DetailViewerField|TextColumn|Column|IdentityColumn|ColumnConfig|RowNumberer)$/,
  ],
  ['cell', /Cell$/],
  ['header', /^(TextHeader|SafeHtmlHeader)$/],
  [
    'grid',
    /^(CellTable|DataGrid|ListGrid|TreeGrid|CellList|CellTree|CellBrowser|EditorGrid|GridView|DetailViewer|TileGrid|ColumnTree|PagingScrollTable|ScrollTable|FixedWidthGrid|MaterialDataTable)$/,
  ],
  ['pager', /Pager$|^Paging\w*Bar$/],
  ['table', /^(Grid|FlexTable|HTMLTable)$/],
  ['form', /^(DynamicForm|SearchForm|FilterBuilder)$/],
  [
    'tabs',
    /^(TabPanel|DecoratedTabPanel|TabLayoutPanel|TabSet|TabBar|DecoratedTabBar|PlainTabPanel|MaterialTab|NavTabs)$/,
  ],
  ['tab', /^(Tab|TabItem|TabPane|TabLink|TabListItem)$/],
  ['stack', /^(StackPanel|DecoratedStackPanel|StackLayoutPanel|SectionStack|AccordionLayoutContainer|Accordion)$/],
  ['section', /^(SectionStackSection|AccordionGroup)$/],
  ['disclosure', /^DisclosurePanel$/],
  ['dock', /^(DockPanel|DockLayoutPanel|SplitLayoutPanel|BorderLayoutContainer)$/],
  ['menubar', /^(MenuBar|Menu|NavBar)$/],
  ['menuitem', /^(MenuItem|MenuItemSeparator|MenuItemIfFunction|CheckMenuItem|DropdownButton)$/],
  ['tree', /^(Tree|TreePanel)$/],
  ['treeitem', /^(TreeItem|TreeNode)$/],
  ['caption', /^(CaptionPanel|FieldSet|Fieldset)$/],
  ['popup', /^((Decorated)?Popup(Panel)?|\w*Dialog(Box)?|Window|MessageBox|\w*Modal|Overlay)$/],
  ['vbox', /^(VerticalPanel|VLayout|VStack|VerticalLayoutContainer|VBoxLayoutContainer|SectionItem)$/],
  [
    'hbox',
    /^(HorizontalPanel|HLayout|HStack|HorizontalLayoutContainer|HBoxLayoutContainer|ToolStrip|ToolBar|ButtonBar|ButtonGroup|ToolStripGroup|RibbonBar|RibbonGroup|SplitButton)$/,
  ],
  ['raw', /^#/],
  [
    'spacer',
    /^(LayoutSpacer|SpacerItem|RowSpacerItem|FillToolItem|ToolStripSpacer|ToolStripSeparator|ToolStripResizer|SeparatorToolItem|Spacer)$/,
  ],
  ['hidden', /^(Hidden|HiddenItem|HiddenField|Timer|ValuesManager)$/],
  [
    'date',
    /^(DateBox|DatePicker|DateItem|DateField|DateTimeItem|TimeItem|TimeField|DateRangeItem|MiniDateRangeItem|RelativeDateItem|DateTimeBox|TimeBox|MaterialDatePicker|DateTimePicker)$/,
  ],
  [
    'area',
    /^(TextArea|TextAreaItem|RichTextArea|RichTextItem|RichTextEditor|HtmlEditor|MaterialTextArea|AutoFitTextAreaItem)$/,
  ],
  [
    'check',
    /^(CheckBox|SimpleCheckBox|CheckboxItem|InlineCheckBox|ToggleItem|BooleanItem|MaterialCheckBox|MaterialSwitch|ToggleSwitch)$/,
  ],
  ['radio', /^(RadioButton|SimpleRadioButton|Radio|InlineRadio|RadioItem|MaterialRadioButton)$/],
  ['radios', /^(RadioGroupItem|MultiComboBoxItem_)$/],
  [
    'select',
    /^(ListBox|ValueListBox|SelectItem|ComboBoxItem|ComboBox|SimpleComboBox|MultiComboBoxItem|PickList|NativeSelectItem|StringComboBox|MultiSelect|MaterialListBox|MaterialListValueBox|MaterialComboBox|SelectOtherItem|DualListField|PickTreeItem|IPickTreeItem)$/,
  ],
  ['file', /^(FileUpload|FileItem|UploadItem|MultiFileItem|FileUploadField)$/],
  ['password', /^(PasswordTextBox|PasswordItem|PasswordField)$/],
  [
    'button',
    /^(Button|SubmitButton|ResetButton|PushButton|ToggleButton|IButton|ImgButton|StretchImgButton|ToolStripButton|ToolStripMenuButton|IMenuButton|MenuButton|ButtonItem|SubmitItem|ResetItem|CancelItem|ToolbarItem|TextButton|CellButtonBase|IconButton|ImageButton|MaterialButton|RibbonButton|IconMenuButton|SplitMenuButton)$/,
  ],
  ['link', /^(Anchor|Hyperlink|InlineHyperlink|LinkItem|AnchorButton|AnchorListItem|NavLink|MaterialLink)$/],
  ['image', /^(Image|Img|Icon|Picture|CanvasItem_)$/],
  ['title', /^(HeaderItem|Heading|SectionHeader|PageHeader)$/],
  ['static', /^(StaticTextItem|BlurbItem|DisplayItem|LinkItem_)$/],
  ['fieldlabel', /^FieldLabel$/],
  [
    'input',
    /^((Text|Integer|Long|Double|Float|Value|Number|Decimal|BigDecimal|BigInteger|Email|Phone|Url|Search|Spinner|Masked|Formatted|Suggest|Int|Short|String|PropertyEditor|Trigger|Tel|Currency)\w*(Box|Field|Item|Input)(Base)?|MaterialTextBox|SliderItem|ColorItem|ColorPickerItem|Slider|Input)$/,
  ],
  [
    'label',
    /^(Label|InlineLabel|HTML|InlineHTML|HTMLFlow|HTMLPane|HTML5\w*|Html|Text|FormLabel|ControlLabel|HelpBlock|HelpInline|Paragraph|Span|NumberLabel|DateLabel|ValueLabel|LabelToolItem|Legend|MaterialLabel|Strong|Lead)$/,
  ],
];
const kinds = new Map();
export function kindOf(o) {
  let k = kinds.get(o.lib);
  if (k === undefined) {
    k = KINDS.find(([, re]) => re.test(o.lib))?.[0] || '';
    kinds.set(o.lib, k);
  }
  return k;
}
export const isInput = (o) => /^(input|area|date|check|radio|radios|select|file|password)$/.test(kindOf(o));

const isText = (v) => !!v && (typeof v.c === 'string' || v.tx !== undefined || !!v.d);
const isWidget = (v) => !!v && (!!v.kids || !!v.many || !!v.slot);
const isCall = (v) => !!v && (!!v.lam || (!!v.kids && !v.lib));
const list = (v) => v?.arr || v?.list || v?.all || null;
/** 可変長の引数を、値の一覧にする。 */
const flat = (a) => a.flatMap((v) => list(v) || [v]);
const css = (v) =>
  v?.c === undefined || v.c === null || v.c === ''
    ? undefined
    : /^-?\d+(\.\d+)?$/.test(String(v.c))
      ? `${v.c}px`
      : String(v.c);
/** 部品に対する処理の段階。イベントの処理の中で作成した部品は、最初の表示と同じように組み立てる。 */
const modeOf = (run, o) => (o.era === run.era ? 'main' : run.mode);
/** 条件や、イベントの処理に関係なく実行する処理か。 */
const sure = (run, o) => /^(main|late)$/.test(modeOf(run, o)) && !run.conds.some((c) => !c.loop && !o.at?.includes(c));

/** 部品を追加する。pos は位置と見出しの情報。 */
export function link(run, o, v, pos = {}) {
  const mode = modeOf(run, o);
  const l = v?.many || (list(v) ? list(v).map((x) => [x]) : [[v]]);
  for (const [x0, alt] of l) {
    let x = x0;
    if (x && x.kids && !x.lib && x.cls) {
      x = run.env.widgetOf(run, x) || x;
    }
    if (isText(x)) {
      x = { txt: run.text(x) };
    } else if (!x || (!x.kids && !x.slot)) {
      continue;
    }
    if (x === o) {
      continue;
    }
    const late = mode === 'event' || mode === 'fill';
    if (late && x.up) {
      continue;
    }
    if (mode === 'fill' && o.kids.length && !o.filling) {
      continue;
    }
    if (mode === 'fill') {
      o.filling = 1;
    }
    if (x.up) {
      x.up.kids = x.up.kids.filter((k) => k.v !== x);
    }
    if (x.kids) {
      x.up = o;
    }
    const w = run.conds.filter((c) => !c.loop && !o.at.includes(c));
    if (alt) {
      w.push(alt);
    }
    const k = { v: x, ...pos, w, l: run.lineNow };
    if ((x.lp ?? run.looping()) && !o.lp) {
      k.r = 1;
    }
    if (mode === 'event' && run.evt) {
      k.evt = run.evt.t;
    }
    if (pos.one) {
      if (!late && !w.length) {
        o.kids = o.kids.filter((y) => y.at !== pos.at || !y.one);
      }
    }
    if (pos.before !== undefined && pos.before < o.kids.length) {
      o.kids.splice(pos.before, 0, k);
    } else {
      o.kids.push(k);
    }
  }
}

const num = (v) => (typeof v?.c === 'number' ? v.c : undefined);
/** 表の行・列の番号。値が決まらない場合は、式ごとに1つの行・列とする。 */
function index(run, v, e) {
  return num(v) ?? `x${run.nameOf(e) || ''}${e?.k || ''}`;
}
function cellOf(o, r, c) {
  o.rows ??= new Map();
  const row = o.rows.get(r) || o.rows.set(r, { cells: new Map(), c: [] }).get(r);
  return row.cells.get(c) || row.cells.set(c, { c: [], st: {}, kids: [] }).get(c);
}
/** 表のセルに、文字や部品を設定する。 */
function setCell(run, o, a, ax, fr, html) {
  const r = index(run, a[0], ax.a[0]);
  const items = a[2]?.all;
  (items && num(a[1]) === undefined ? items : [a[2]]).forEach((v, i) => {
    const c = items && num(a[1]) === undefined ? i : index(run, a[1], ax.a[1]);
    const was = o.rows?.get(r)?.cells.get(c)?.kids.length;
    if (was && /^(event|fill)$/.test(modeOf(run, o))) {
      return;
    }
    const cell = cellOf(o, r, c);
    const w = run.conds.filter((x) => !x.loop && !o.at.includes(x));
    if (!w.length) {
      cell.kids = [];
    }
    const box = { kids: [], at: o.at, lp: o.lp, era: o.era };
    if (isWidget(v)) {
      link(run, box, v);
    } else {
      const t = run.textE(ax.a[2], fr, v);
      if (t !== '') {
        box.kids.push({ v: { txt: t, html }, w });
      }
    }
    cell.kids.push(...box.kids);
    box.kids.forEach(
      (k) =>
        k.v.kids &&
        (k.v.up = {
          get kids() {
            return cell.kids;
          },
          set kids(l) {
            cell.kids = l;
          },
        }),
    );
    if (run.looping() && !o.lp) {
      o.rows.get(r).r = 1;
    }
  });
}

function addClass(o, v, set) {
  if (typeof v?.c !== 'string') {
    return;
  }
  const l = v.c.split(/\s+/).filter(Boolean);
  if (set) {
    o.c = l;
    o.own = 1;
  } else {
    o.c.push(...l.filter((x) => !o.c.includes(x)));
  }
}
const ALIGN = /(LEFT|RIGHT|CENTER|JUSTIFY|TOP|MIDDLE|BOTTOM)/;
const align = (v) => ALIGN.exec(v?.st || '')?.[1].toLowerCase();

function register(run, o, v, ty, ax, fr) {
  const h = { v, ty, o, l: ax.l || o.l, f: fr.file ?? o.f, id: fr.id, x: ax.x, lv: run.evt ? run.evt.lv + 1 : 0 };
  o.hs.push(h);
  if (run.hs.length < 400) {
    run.hs.push(h);
  }
}

/** DataSource などの、値の一覧（文字列の配列や Map）を選択肢にする。 */
function options(run, v) {
  const l = v?.map || list(v);
  return l
    ? l
        .slice(0, 200)
        .map((x) => (Array.isArray(x) ? { v: run.text(x[0]), t: run.text(x[1]) } : { t: run.text(x) }))
        .filter((x) => x.t !== '')
    : v?.d
      ? [{ t: run.text(v), r: 1 }]
      : [];
}

/** 部品のコンストラクターの引数を反映する。 */
export function libInit(run, o, a, ax, fr) {
  const k = kindOf(o);
  const texts = a.map((v, i) => [v, i]).filter(([v]) => isText(v));
  const t = (i) => (texts[i] ? run.textE(ax.a[texts[i][1]], fr, texts[i][0]) : undefined);
  const call = a.find(isCall);
  if (/^(ds|cell|pager|hidden)$/.test(k) && !/^Hidden/.test(o.lib)) {
    if (k === 'cell' && list(a[0])) {
      o.p.options = options(run, a[0]);
    }
    return;
  }
  if (o.sg && /Item$|Field$/.test(o.lib) && !/^(MenuItem|SectionItem)$/.test(o.lib)) {
    const name = t(0);
    if (typeof name === 'string') {
      o.p.name = name;
    }
    if (t(1) !== undefined) {
      o.p.text = t(1);
    }
    if (k === 'column' && num(a[2]) !== undefined) {
      o.st.width = `${a[2].c}px`;
    }
    if (k === 'dsf' && num(a[2]) !== undefined) {
      o.p.maxlength = a[2].c;
    }
  } else if (o.lib === 'ColumnConfig') {
    o.p.name = typeof t(0) === 'string' && texts.length > 1 ? t(0) : undefined;
    o.p.text = t(texts.length - 1);
    const w = a.map(num).find((x) => x !== undefined);
    if (w) {
      o.st.width = `${w}px`;
    }
    o.p.vp = a.find((v) => v?.kids || v?.iface || v?.prop);
  } else if (k === 'radio') {
    o.p.group = texts.length > 1 || a.length === 1 ? t(0) : undefined;
    o.p.text = texts.length > 1 ? t(1) : a.length === 1 && o.lib !== 'RadioButton' ? t(0) : undefined;
  } else if (k === 'table') {
    if (num(a[0]) !== undefined && num(a[1]) !== undefined) {
      o.p.size = [a[0].c, a[1].c];
    }
  } else if (o.lib === 'HTMLPanel') {
    if (texts.length) {
      o.p.html = 1;
      o.kids.push(...run.env.htmlKids(run, texts.length > 1 ? t(1) : t(0), o));
    }
  } else if (k === 'image') {
    o.p.alt = a[0]?.img || '';
  } else if (k === 'menuitem') {
    o.p.text = t(0);
    const sub = a.find((v) => v?.kids && kindOf(v) === 'menubar');
    if (sub) {
      link(run, o, sub);
    }
  } else if (k === 'fieldlabel') {
    link(
      run,
      o,
      a.find((v) => v?.kids && v.lib),
    );
    o.p.text = t(0);
  } else if (o.lib === 'LayoutSpacer') {
    o.st.width = css(a[0]);
    o.st.height = css(a[1]);
  } else {
    if (/^H(Layout|Stack)$|^V(Layout|Stack)$/.test(o.lib) && num(a[0]) !== undefined) {
      o.p.gap = a[0].c;
    }
    if (k === 'column') {
      o.p.cell = a.find((v) => v?.kids);
    } else {
      a.filter((v) => v?.kids && v.lib && !/^(cell|ds)$/.test(kindOf(v))).forEach((v) => link(run, o, v));
    }
    if (texts.length) {
      const n = o.lib === 'Heading' || /^(Hyperlink|InlineHyperlink|Anchor|Tab|ToolStripButton)$/.test(o.lib) ? 0 : 0;
      o.p.text = t(n);
      if (o.lib === 'Anchor' && texts.length === 1 && ax.a.length === 2 && num(a[1]) === undefined) {
        o.p.text = t(0);
      }
      o.p.html = /^(HTML|InlineHTML|HTMLFlow)$/.test(o.lib) || o.sg || a.some((v) => v?.html) ? 1 : undefined;
    }
  }
  if (call && !/^(column|ds)$/.test(k)) {
    register(run, o, call, 'Click', ax, fr);
  }
}

const POPUP =
  /^(show|center|showRelativeTo|draw|showModal|open|openDialog|animateShow|setPopupPositionAndShow|showAt)$/;
const HANDLER = /^(?:add|set)(?:Dom)?(\w*?)(Handler|Delegate|Command|ScheduledCommand|Listener)$/;

/** ライブラリーの処理の名前と、反映する内容。最初に一致したものを使用する。 */
const RULES = [
  [
    /^(setText|setHTML|setHtml|setCaption|setHeading(Text|Html)?|setContents|setInnerText|setInnerHTML|setInnerSafeHtml|setLabel|setFieldLabel|setBoxLabel|setCaptionText|setGroupTitle|setPrompt_)$/,
    setText,
  ],
  [
    /^setTitle$/,
    (r, o, a, ax, fr) => (o.sg || o.lib === 'raw' ? setText(r, o, a, ax, fr) : setP(r, o, 'title', a, ax, fr)),
  ],
  [/^(setValue|setDefaultValue|setSelectedValue|setInitialValue)$/, setValue],
  [
    /^set(Name|ID|Id|DebugId)$/,
    (r, o, a, ax, fr, n) => {
      if (typeof a[0]?.c === 'string') {
        o.p[n === 'setName' ? 'name' : 'id'] = a[0].c;
      }
    },
  ],
  [/^(setPlaceholder|setHint|setEmptyText|setPlaceHolder)$/, (r, o, a, ax, fr) => setP(r, o, 'placeholder', a, ax, fr)],
  [/^(setMaxLength|setLength)$/, (r, o, a) => num(a[0]) > 0 && (o.p.maxlength = a[0].c)],
  [/^(setVisibleLength|setCharacterWidth)$/, (r, o, a) => num(a[0]) && (o.p.size = a[0].c)],
  [/^setVisibleLines$/, (r, o, a) => num(a[0]) && (o.p.rows = a[0].c)],
  [/^setVisibleItemCount$/, (r, o, a) => num(a[0]) > 1 && (o.p.rows = a[0].c)],
  [
    /^(setRequired|setAllowBlank)$/,
    (r, o, a, ax, fr, n) => (o.p.required = (n === 'setRequired') === !!r.truthOf(a[0])),
  ],
  [
    /^(setEnabled|setDisabled|setReadOnly|setCanEdit)$/,
    (r, o, a, ax, fr, n) => {
      const v = r.truthOf(a[0]);
      if (v !== null && sure(r, o)) {
        o.p[n === 'setCanEdit' ? 'edit' : n === 'setReadOnly' ? 'readonly' : 'disabled'] = /Enabled/.test(n) ? !v : v;
      }
    },
  ],
  [
    /^(setVisible|hide|setHidden|setShowIfCondition_)$/,
    (r, o, a, ax, fr, n) => {
      const v = n === 'hide' ? false : r.truthOf(a[0]);
      if (v === null) {
        return;
      }
      const vis = n === 'setHidden' ? !v : v;
      if (kindOf(o) === 'popup') {
        vis && r.open(o);
      } else if (sure(r, o)) {
        o.p.hidden = !vis;
      }
    },
  ],
  [
    POPUP,
    (r, o) => {
      if (kindOf(o) === 'popup') {
        r.open(o);
      } else {
        if (sure(r, o)) {
          o.p.hidden = false;
        }
        if (o.sg && !o.up && r.mode !== 'fill' && o !== r.top) {
          link(r, r.root(''), o);
        }
      }
    },
  ],
  [
    /^set(Width|Height|MinWidth|MaxWidth|MinHeight|MaxHeight|TitleWidth)$/,
    (r, o, a, ax, fr, n) => {
      const v = css(a[0]);
      if (v && a.length === 1) {
        if (n === 'setTitleWidth') {
          o.p.titleWidth = v;
        } else {
          o.st[n[3].toLowerCase() + n.slice(4)] = v;
        }
      }
    },
  ],
  [/^set(Width|Height)100$/, (r, o, a, ax, fr, n) => (o.st[/Width/.test(n) ? 'width' : 'height'] = '100%')],
  [
    /^(setSize|setPixelSize)$/,
    (r, o, a) => Object.assign(o.st, { width: css(a[0]) ?? o.st.width, height: css(a[1]) ?? o.st.height }),
  ],
  [
    /^(addStyleName|addStyleDependentName|setStyleName|setStylePrimaryName|setBaseStyle|setPrimaryStyleName|addClassName|setClassName)$/,
    (r, o, a, ax, fr, n) => {
      if (n === 'addStyleDependentName') {
        typeof a[0]?.c === 'string' && addClass(o, { c: `gwt-${o.lib}-${a[0].c}` });
      } else if (sure(r, o) || !/^set/.test(n)) {
        addClass(o, a[0], /^set/.test(n) && a.length === 1);
      }
    },
  ],
  [
    /^(setCellSpacing|setSpacing|setMembersMargin|setItemSpacing)$/,
    (r, o, a) => num(a[0]) !== undefined && (o.p.gap = a[0].c),
  ],
  [
    /^(setCellPadding|setPadding|setLayoutMargin|setMargin)$/,
    (r, o, a, ax, fr, n) => {
      if (num(a[0]) !== undefined) {
        o.p[n === 'setCellPadding' ? 'pad' : 'space'] = a[0].c;
      }
    },
  ],
  [/^setBorderWidth$/, (r, o, a) => num(a[0]) && (o.p.border = a[0].c)],
  [
    /^(setBorder|setBackgroundColor)$/,
    (r, o, a, ax, fr, n) => typeof a[0]?.c === 'string' && (o.st[n === 'setBorder' ? 'border' : 'background'] = a[0].c),
  ],
  [
    /^(setHorizontalAlignment|setAlign|setDefaultLayoutAlign|setCellAlign|setVerticalAlignment|setTitleAlign)$/,
    (r, o, a, ax, fr, n) => {
      const v = align(a[0]);
      if (v) {
        o.p[/Vertical/.test(n) ? 'valign' : n === 'setTitleAlign' ? 'talign' : 'align'] = v;
      }
    },
  ],
  [
    /^setCell(HorizontalAlignment|VerticalAlignment|Width|Height)$/,
    (r, o, a, ax, fr, n) => {
      const k = o.kids.find((x) => x.v === a[0]);
      if (k) {
        (k.st ??= {})[/Hor/.test(n) ? 'text-align' : /Ver/.test(n) ? 'vertical-align' : n.slice(7).toLowerCase()] =
          /Align/.test(n) ? align(a[1]) : css(a[1]);
      }
    },
  ],
  [
    /^setWidget(Left|Right|Top|Bottom)(Right|Width|Bottom|Height)$/,
    (r, o, a, ax, fr, n) => {
      const k = o.kids.find((x) => x.v === a[0]);
      const [, p, q] = /^setWidget(Left|Right|Top|Bottom)(\w+)$/.exec(n);
      if (k) {
        const z = (v, u) => (num(v) === undefined ? undefined : `${v.c}${{ PCT: '%', EM: 'em' }[u?.st] || 'px'}`);
        k.st = { ...k.st, position: 'absolute', [p.toLowerCase()]: z(a[1], a[2]), [q.toLowerCase()]: z(a[3], a[4]) };
        o.p.abs = 1;
      }
    },
  ],
  [
    /^(setNumCols|setTitleOrientation|setIsGroup|setColWidths|setColSpan|setRowSpan|setStartRow|setEndRow|setShowTitle|setVertical|setExpanded|setOpen|setAnimationEnabled|setMultiple|setMultipleSelect|setAutoFetchData|setWrapTitle)$/,
    (r, o, a, ax, fr, n) => {
      const v = list(a[0]) ? flat(a).map((x) => x?.c) : (a[0]?.st ?? a[0]?.c);
      if (v !== undefined && a.length === 1) {
        o.p[n[3].toLowerCase() + n.slice(4)] = v;
      }
    },
  ],
  [
    /^(selectTab|setSelectedTab|setActiveWidget|setActiveTab|showStack|showWidget|expandSection|setSelectedIndex|setItemSelected)$/,
    (r, o, a) => {
      const i = num(a[0]) ?? o.kids.findIndex((x) => x.v === a[0]);
      if (i >= 0 && modeOf(r, o) !== 'event') {
        o.p.sel = i;
      }
    },
  ],
  [/^(setDataSource|setOptionDataSource|setStore)$/, (r, o, a) => a[0] && (o.p.ds = a[0])],
  [/^set(Fetch)?DataURL$/, (r, o, a) => (o.p.url = r.text(a[0]))],
  [
    /^(setDisplayField|setValueField)$/,
    (r, o, a, ax, fr, n) => typeof a[0]?.c === 'string' && (o.p[n === 'setDisplayField' ? 'show' : 'val'] = a[0].c),
  ],
  [
    /^(setValueMap|setValues|setSelectionList|setAcceptableValues)$/,
    (r, o, a, ax, fr, n) => {
      if (n !== 'setValues' || isInput(o)) {
        const l = options(r, a.length === 1 ? a[0] : { list: a });
        if (l.length) {
          o.p.options = l;
        }
      }
    },
  ],
  [
    /^(setRowData|setData|setRecords|setList|updateRowData|addAll|setRowCount_)$/,
    (r, o, a) => {
      const v = a.find((x) => x?.d);
      if (v && /^(grid|ds|tree|select)$/.test(kindOf(o))) {
        o.p.data ??= v;
      }
    },
  ],
  [/^addDataDisplay$/, (r, o, a) => a[0]?.kids && (a[0].p.ds = o)],
  [
    /^(setUrl|setResource|setSrc|setIcon|setAltText)$/,
    (r, o, a) => {
      if (kindOf(o) === 'image') {
        o.p.alt = a[0]?.img || (typeof a[0]?.c === 'string' ? a[0].c.split('/').pop() : '') || o.p.alt;
      }
    },
  ],
  [
    /^(clear|removeAll|removeMembers|removeAllMembers|clearContent|destroyMembers|removeAllItems)$/,
    (r, o) => {
      if (o.rows || o.p.options) {
        return;
      }
      if (sure(r, o)) {
        o.kids.forEach((k) => k.v.kids && delete k.v.up);
        o.kids = [];
      }
    },
  ],
  [
    /^(remove|removeMember|removeFromParent|removeChild)$/,
    (r, o, a, ax, fr, n) => {
      const v = n === 'removeFromParent' ? o : a[0];
      if (v?.up && sure(r, o) && modeOf(r, o) === 'main') {
        v.up.kids = v.up.kids.filter((k) => k.v !== v);
        delete v.up;
      }
    },
  ],
  [
    /^append(EscapedLines|Escaped|HtmlConstant|Html)?$/,
    (r, o, a, ax, fr) => {
      if (o.lib === 'SafeHtmlBuilder' && a.length) {
        (o.p.parts ??= []).push(r.textE(ax.a[0], fr, a[0]));
      }
    },
  ],
];

function setP(run, o, k, a, ax, fr) {
  const t = run.textE(ax.a[0], fr, a[0]);
  if (t !== '' && (o.p[k] === undefined || sure(run, o))) {
    o.p[k] = t;
  }
}
function setText(run, o, a, ax, fr, n) {
  if (a[0]?.kids) {
    link(run, o, a[0]);
    return;
  }
  if (kindOf(o) === 'table' && a.length === 3) {
    setCell(run, o, a, ax, fr, /HTML/i.test(n));
    return;
  }
  const k = isInput(o) && !/^(check|radio)$/.test(kindOf(o)) && !o.sg && /^set(Text|HTML)$/.test(n) ? 'value' : 'text';
  if (kindOf(o) === 'tabs' && a.length === 2) {
    return;
  }
  const t = run.textE(ax.a[0], fr, a[0]);
  if (n === 'setGroupTitle') {
    o.p.groupTitle = t;
    return;
  }
  // 取得元のある値は、固定の文字列より優先する。イベントの処理で設定する文字列は、最初の表示がない場合だけ使用する
  const was = o.p[k];
  const rich = typeof t !== 'string';
  if (t === '' && (was !== undefined || k === 'value')) {
    return;
  }
  if (
    was === undefined ||
    was === '' ||
    (sure(run, o) && (rich || typeof was === 'string')) ||
    (rich && typeof was === 'string' && modeOf(run, o) !== 'event')
  ) {
    if (!(modeOf(run, o) === 'event' && !rich) && !(modeOf(run, o) === 'fill' && t && !rich && was)) {
      o.p[k] = t;
      o.p.html = /HTML|Html|Contents/.test(n || '') || o.sg ? 1 : o.p.html;
    } else if (o.p[k] === undefined && modeOf(run, o) === 'event') {
      o.p.msg ??= t;
    }
  }
}
function setValue(run, o, a, ax, fr) {
  const k = kindOf(o);
  const t = run.truthOf(a.at(-1)) ?? run.truthOf(a[0]);
  if (typeof a[0]?.c === 'string' && a.length === 2 && o.kids.length) {
    // フォームの項目の名前と値を指定する書き方
    const f = o.kids.find((x) => x.v.p?.name === a[0].c)?.v;
    if (f) {
      setValue(run, f, [a[1]], { ...ax, a: [ax.a[1]] }, fr);
    }
    return;
  }
  if (/^(check|radio)$/.test(k)) {
    if (a[0]?.d) {
      o.p.value = run.text(a[0]);
    } else if (t !== null && sure(run, o)) {
      o.p.checked = t;
    }
    return;
  }
  const v = run.textE(ax.a[0], fr, a[0]);
  if (v !== '' && (typeof v !== 'string' || (sure(run, o) && o.p.value === undefined))) {
    if (typeof v !== 'string' && typeof (o.p.value ?? '') !== 'string' && modeOf(run, o) !== 'main') {
      return;
    }
    o.p.value = v;
  }
}

const ADD =
  /^(add|insert|append|initWidget|initComponent)$|^(add|set|insert)(Members?|Items?|Children|Child|Widget|Contents?|Content|Pane|Fields?|Tabs?|Sections?|Buttons?|ButtonWidget|FormItem|ContentWidget|Canvas|North|South|East|West|Center|LineStart|LineEnd|Head|Tail|NorthWidget|SouthWidget|EastWidget|WestWidget|CenterWidget|Column|Columns|Submenu|SubMenu|Menu|Separator|Fill|Spacer|HeaderWidget|Header|Footer|TopWidget|BottomWidget|Cell|Component|Before|Beneath|To|Heading|Controls|EdgeControls_)$/;

/** ライブラリーの部品の処理を反映する。 */
export function libCall(run, r, n, a, ax, fr) {
  run.lineNow = ax.l;
  if (r.styleOf) {
    style(r.styleOf, n, a);
    return;
  }
  if (r.fmt) {
    format(run, r, n, a, ax);
    return;
  }
  if (!r.kids) {
    return;
  }
  const o = r;
  const k = kindOf(o);
  if (k === 'table') {
    if (/^(setText|setHTML|setWidget)$/.test(n) && a.length === 3) {
      setCell(run, o, a, ax, fr, n === 'setHTML');
      return;
    }
  }
  const h = HANDLER.exec(n);
  if (h) {
    const v = a.find((x) => x?.lam || x?.kids);
    if (v && !/^(Attach|Initialize|Load|Window|Native|UncaughtException)$/.test(h[1])) {
      register(run, o, v, h[1] || 'Click', ax, fr);
    }
    return;
  }
  if (ADD.test(n) && !(n === 'setHeader' && !a[0]?.kids)) {
    add(run, o, n, a, ax, fr, k);
    return;
  }
  const rule = RULES.find(([re]) => re.test(n));
  rule?.[1](run, o, a, ax, fr, n);
}

function style(o, n, a) {
  const p = n === 'setProperty' ? a[0]?.c : /^set([A-Z]\w*)$/.exec(n)?.[1];
  if (typeof p !== 'string') {
    return;
  }
  const v = n === 'setProperty' ? a[1] : a[0];
  const unit = { PCT: '%', EM: 'em', PT: 'pt' }[a.at(-1)?.st] || 'px';
  const t =
    typeof v?.c === 'number' ? `${v.c}${a.length > 1 ? unit : ''}` : (v?.c ?? v?.st?.toLowerCase().replace(/_/g, '-'));
  if (t !== undefined && t !== null) {
    o.st[p.replace(/[A-Z]/g, (c, i) => (i ? '-' : '') + c.toLowerCase())] = String(t);
  }
}
function format(run, { fmt, of: o }, n, a, ax) {
  const at = a.slice(fmt === 'cell' ? 2 : 1);
  if (fmt === 'col') {
    const c = num(a[0]);
    if (c !== undefined && n === 'setWidth') {
      (o.cols ??= [])[c] = css(at[0]);
    }
    return;
  }
  const r = index(run, a[0], ax.a[0]);
  const x = fmt === 'cell' ? cellOf(o, r, index(run, a[1], ax.a[1])) : (cellOf(o, r, 0), o.rows.get(r));
  if (/StyleName$/.test(n)) {
    addClass(x, at[0], /^set/.test(n));
  } else if (/^set(Col|Row)Span$/.test(n) && num(at[0])) {
    x[n === 'setColSpan' ? 'cs' : 'rs'] = at[0].c;
  } else if (x.st) {
    const k = { setWidth: 'width', setHeight: 'height' }[n];
    if (k) {
      x.st[k] = css(at[0]);
    }
    if (/Alignment$/.test(n)) {
      at.forEach((v) => {
        const z = align(v);
        if (z) {
          x.st[/top|middle|bottom/.test(z) ? 'vertical-align' : 'text-align'] = z;
        }
      });
    }
    if (n === 'setWordWrap' && run.truthOf(at[0]) === false) {
      x.st['white-space'] = 'nowrap';
    }
  }
}

/** 部品・項目・列などを追加する処理。 */
function add(run, o, n, a, ax, fr, k) {
  const t = (i) => run.textE(ax.a[i], fr, a[i]);
  if (/Separator$/.test(n) || /^add(Fill|Spacer)$/.test(n)) {
    o.kids.push({ v: { sep: /Fill/.test(n) ? 'fill' : /Spacer/.test(n) ? 'space' : 'line' }, w: [] });
    return;
  }
  if (k === 'select' && /Item$/.test(n)) {
    const s = t(0);
    if (s !== '' && (modeOf(run, o) === 'main' || modeOf(run, o) === 'late' || !o.p.options)) {
      const l = (o.p.options ??= []);
      const v = a.length > 1 ? t(a.length > 2 ? 2 : 1) : undefined;
      if (!l.some((x) => JSON.stringify(x.t) === JSON.stringify(s)) && l.length < 200) {
        l.push({ t: s, ...(v !== undefined && v !== '' ? { v } : {}), ...(run.looping() ? { r: 1 } : {}) });
      }
    }
    return;
  }
  if (k === 'ds' && /Field/.test(n)) {
    flat(a).forEach((v) => v?.kids && o.kids.push({ v, w: [] }));
    return;
  }
  if (k === 'ds') {
    const v = a.find((x) => x?.d);
    if (v) {
      o.p.data ??= v;
    }
    return;
  }
  if (k === 'grid' && /Column/.test(n)) {
    const i = n === 'insertColumn' ? 1 : 0;
    const c = a[i];
    if (!c?.kids || c.up) {
      return;
    }
    const hd = a[i + 1];
    link(run, o, c, {
      hd: hd?.kids ? (hd.p.text ?? '') : a.length > i + 1 ? t(i + 1) : '',
      ...(i ? { before: num(a[0]) } : {}),
    });
    return;
  }
  if (k === 'menubar' || k === 'menuitem') {
    if (a[0]?.kids || list(a[0])) {
      flat(a).forEach((v) => link(run, o, v));
      return;
    }
    const s = t(0);
    if (s !== '') {
      const m = run.make('com/google/gwt/user/client/ui/MenuItem', { file: fr.file, line: ax.l });
      m.sg = o.sg;
      m.p.text = s;
      const c = a.slice(1).find((v) => v?.lam || v?.kids);
      if (c?.kids && kindOf(c) === 'menubar') {
        link(run, m, c);
      } else if (c) {
        register(run, m, c, 'Click', ax, fr);
      }
      link(run, o, m);
    }
    return;
  }
  if ((k === 'tree' || k === 'treeitem') && !a[0]?.kids) {
    const s = t(0);
    if (s !== '') {
      const m = run.make('com/google/gwt/user/client/ui/TreeItem', { file: fr.file, line: ax.l });
      m.p.text = s;
      link(run, o, m);
      fr.ret.set(ax.x?.e, m);
    }
    return;
  }
  const i = /^insert/.test(n) ? a.findIndex((v) => num(v) !== undefined) : -1;
  const pos = {};
  if (i >= 0 && a[i].c >= 0) {
    pos.before = a[i].c;
  }
  if (
    /^init/.test(n) ||
    /^set(Widget|Contents?|Pane|ContentWidget|Content|Canvas|CenterWidget|WestWidget|EastWidget|NorthWidget|SouthWidget|HeaderWidget|Header|Footer|TopWidget|BottomWidget|Submenu|SubMenu|Menu|Child)$/.test(
      n,
    )
  ) {
    pos.one = 1;
  }
  const dir = /(North|South|East|West|Center|LineStart|LineEnd|Top|Bottom)(Widget)?$/.exec(n)?.[1];
  const at = a.find((v) => /^(NORTH|SOUTH|EAST|WEST|CENTER|LINE_START|LINE_END)$/.test(v?.st || ''))?.st;
  if (dir || (at && k === 'dock')) {
    pos.at = (dir || at)
      .replace(/_/g, '')
      .toLowerCase()
      .replace('linestart', 'west')
      .replace('lineend', 'east')
      .replace('top', 'north')
      .replace('bottom', 'south');
    const s = a.map(num).find((x) => x !== undefined);
    if (s !== undefined) {
      pos.size = s;
    }
  }
  if (/^(tabs|stack)$/.test(k)) {
    const j = a.findIndex((v, z) => z && isText(v));
    if (j > 0) {
      pos.hd = t(j);
    } else if (a[1]?.kids) {
      pos.hdw = a[1];
    }
  } else if (/^setHeader/.test(n)) {
    pos.at = 'header';
  } else if (o.lib === 'AbsolutePanel' && num(a[1]) !== undefined && num(a[2]) !== undefined) {
    pos.st = { position: 'absolute', left: `${a[1].c}px`, top: `${a[2].c}px` };
    o.p.abs = 1;
  } else if (o.lib === 'HTMLPanel' && typeof a[1]?.c === 'string') {
    const box = run.env.byId(o, a[1].c);
    if (box) {
      link(run, box, a[0]);
      return;
    }
  } else if (o.lib === 'RootPanel' && num(a[1]) !== undefined) {
    pos.st = { position: 'absolute', left: css(a[1]), top: css(a[2]) };
  }
  // 部品を渡す引数の値が決まらない場合は、その位置が分かるように表示する
  const l = /^(add|insert)$/.test(n) || pos.one || /(Item|Member|Child|Widget)$/.test(n) ? a.slice(0, 1) : flat(a);
  l.forEach((v, j) => {
    const e = ax.a[j];
    if (v === undefined && e && run.env.isWidgetExpr(e, fr)) {
      const s = run.nameOf(e);
      if (s) {
        link(run, o, { slot: s }, pos);
      }
      return;
    }
    if (!isText(v) || /^(vbox|hbox|label|popup|)$/.test(k)) {
      link(run, o, v, pos);
    }
  });
}
