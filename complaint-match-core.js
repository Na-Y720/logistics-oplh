(function(root){
'use strict';
const norm=v=>String(v??'').normalize('NFKC').trim();
function requireCols(rows,cols,label){if(!rows.length)throw Error(label+'に明細がありません');const missing=cols.filter(c=>!(c in rows[0]));if(missing.length)throw Error(label+'に必要な列がありません：'+missing.join('、'))}
function build(complaints,orders,picks,history){
 requireCols(complaints,['受注ID','商品番号','発生場所'],'クレーム表');
 requireCols(orders,['受注ID','EC注文番号'],'注文CSV');
 requireCols(picks,['出荷伝票No','商品コード','伝票備考7'],'ピッキングCSV');
 requireCols(history,['伝票No','商品コード','作業区分','作業者名'],'WMS作業履歴');
 const orderMap=new Map(),pickMap=new Map(),historyMap=new Map();
 function add(map,key,value){if(!key)return;let items=map.get(key)||[];items.push(value);map.set(key,items)}
 for(const r of orders)add(orderMap,norm(r['受注ID']),norm(r['EC注文番号']));
 for(const r of picks)add(pickMap,norm(r['伝票備考7']),{slip:norm(r['出荷伝票No']),sku:norm(r['商品コード']),date:norm(r['出荷日']),line:norm(r['出荷行No'])});
 for(const r of history){if(norm(r['作業区分'])!=='ピッキング')continue;let slip=norm(r['伝票No']),sku=norm(r['商品コード']);if(slip&&sku)add(historyMap,slip+'|'+sku,{worker:norm(r['作業者名']),code:norm(r['作業者コード']),date:norm(r['業務日付']),line:norm(r['伝票行No'])})}
 return complaints.filter(c=>['物流部','物流課'].includes(norm(c['発生場所']))).map(c=>{
  const id=norm(c['受注ID']),sku=norm(c['商品番号']),numbers=[...new Set(orderMap.get(id)||[])];
  const details=numbers.flatMap(n=>pickMap.get(n)||[]).filter(x=>x.sku.toLowerCase()===sku.toLowerCase());
  const slips=[...new Set(details.map(x=>x.slip))];
  let actions=details.flatMap(d=>(historyMap.get(d.slip+'|'+d.sku)||[]).filter(h=>!d.line||!h.line||d.line===h.line));
  const workers=[...new Set(actions.map(x=>x.worker||x.code).filter(Boolean))];
  let state=!numbers.length?'注文CSVに受注IDなし':!details.length?'伝票・商品が未一致':!actions.length?'作業履歴に一致なし':workers.length===0?'作業者情報なし':workers.length>1?'複数作業者・要確認':'候補あり';
  return{id,sku,location:norm(c['発生場所']),description:norm(c['報告内容']),numbers,slips,details,actions,workers,state}
 })
}
const api={build};if(typeof module!=='undefined')module.exports=api;else root.ComplaintMatch=api;
})(globalThis);