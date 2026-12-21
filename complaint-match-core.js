(function(root){
'use strict';
const clean=v=>String(v??'').normalize('NFKC').trim();
function dateText(v){
 const m=clean(v).match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})$/);
 if(!m)return null;const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));
 if(d.getUTCFullYear()!==+m[1]||d.getUTCMonth()!==+m[2]-1||d.getUTCDate()!==+m[3])return null;
 return m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')
}
function monthFor(date){let y=+date.slice(0,4),m=+date.slice(5,7);if(+date.slice(8)>=21){m++;if(m===13){m=1;y++}}return y+'-'+String(m).padStart(2,'0')}
function extract(orders){
 const out=[],errors=[];
 for(const row of orders){
  const id=clean(row['受注ID']),ec=clean(row['EC注文番号']),memo=String(row['ひとことメモ']??'');
  for(const match of memo.matchAll(/《([^》]+)》/g)){
   const fields=match[1].split('・').map(clean);
   if(fields[2]!=='クレーム'||!['物流部','物流課'].includes(fields[3]))continue;
   const reportDate=dateText(fields[1]);
   if(!id||!ec||!reportDate||!fields[4]){errors.push({id,reason:'受注ID・EC注文番号・報告日・SKUを確認してください'});continue}
   out.push({order_id:id,ec_order_no:ec,report_date:reportDate,month_ym:monthFor(reportDate),reporter:fields[0],department:fields[3],sku:fields[4],description:fields.slice(6).join('・'),identity:match[1]})
  }
 }
 return{events:out,errors}
}
function match(events,mapping,picking){
 const ecMap=new Map(),slipMap=new Map();
 function add(map,k,v){if(!map.has(k))map.set(k,[]);map.get(k).push(v)}
 for(const x of mapping)add(ecMap,clean(x.ec_order_no),x);
 for(const x of picking)add(slipMap,clean(x.slip_no)+'|'+clean(x.sku).toLowerCase(),x);
 return events.map(e=>{
  const slips=[...new Set((ecMap.get(e.ec_order_no)||[]).map(x=>clean(x.slip_no)).filter(Boolean))];
  const actions=slips.flatMap(s=>slipMap.get(s+'|'+e.sku.toLowerCase())||[]);
  const workers=[...new Set(actions.map(x=>clean(x.worker_name)||clean(x.worker_code)).filter(Boolean))].sort();
  const status=!slips.length?'注文番号と伝票の対応なし':!actions.length?'ピッキング履歴に一致なし':workers.length===0?'作業者情報なし':workers.length===1?'候補あり':'複数候補・要確認';
  return{...e,slips,workers,status}
 })
}
const api={extract,match,monthFor};if(typeof module!=='undefined')module.exports=api;else root.ComplaintMatch=api;
})(globalThis);