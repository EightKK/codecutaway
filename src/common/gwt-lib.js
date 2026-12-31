// GWT の画面のライブラリー。SmartGWT・Ext GWT（GXT）・GWT Bootstrap・GWT Material などを含む。

/** GWT と、GWT の画面のライブラリーのクラス。 */
export const GWT_LIB =
  /^(com\/(google\/gwt|smartgwt|extjs\/gxt|sencha\/gxt|gwtext|github\/gwtbootstrap|gwtplatform)|org\/(gwtbootstrap3|gwtproject)|gwt\/material)\//;

/** 画面の部品のクラス。 */
export const GWT_UI =
  /^(com\/(google\/gwt\/user\/(client\/ui|cellview|datepicker)\/|smartgwt\/client\/widgets\/|extjs\/gxt\/ui\/client\/widget\/|sencha\/gxt\/widget\/|gwtext\/client\/widgets\/|github\/gwtbootstrap\/client\/ui\/|gwtplatform\/mvp\/client\/\w*View\w*$)|org\/gwtbootstrap3\/(client\/ui|extras)\/|gwt\/material\/design\/(client\/ui|addins\/client)\/)/;
