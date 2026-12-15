(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ProductReportMaster=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
function parseCSV(text){
 if(typeof text!=='string')throw Error('CSVを読み込めません');
 text=text.replace(/^\uFEFF/,'');
 const rows=[];let row=[],cell='',quoted=false,closed=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
  if(closed&&!['\r','\n',','].includes(c))throw Error('CSVの引用符が不正です');
  if(c==='"'){if(cell!==''||closed)throw Error('CSVの引用符が不正です');quoted=true;continue;}
  if(c===','){row.push(cell);cell='';closed=false;continue;}
  if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';closed=false;continue;}
  cell+=c;
 }
 if(quoted)throw Error('CSVの引用符が閉じていません');
 if(cell!==''||row.length||closed){row.push(cell);rows.push(row);}
 return rows.filter(r=>r.some(v=>v.trim()!==''));
}
const norm=s=>String(s??'').normalize('NFKC').trim();
const aliases={sku:['商品SKUコード','商品コード(SKUコード)','SKUコード','商品コード'],name:['商品名','商品SKU名'],horizontal:['横軸','横軸ヨコジク'],vertical:['縦軸','縦軸タテジク'],maker:['メーカー','メーカー名']};
function parseMaster(text){
 const rows=parseCSV(text);if(rows.length<2)throw Error('商品データがありません');
 const header=rows.shift().map(norm), col={};
 for(const [key,names] of Object.entries(aliases)){col[key]=header.findIndex(x=>names.some(a=>norm(a)===x));}
 if(col.sku<0||col.name<0)throw Error('商品SKUコード・商品名の列が必要です');
 const result=[],seen=new Set();
 rows.forEach((r,i)=>{
  const item=Object.fromEntries(Object.entries(col).map(([key,j])=>[key,j<0?'':String(r[j]??'').trim()]));
  if(!item.sku||!item.name||item.sku.length>100||item.name.length>300)throw Error('SKUまたは商品名が不正です（'+(i+2)+'行目）');
  if(seen.has(item.sku))throw Error('SKUが重複しています（'+(i+2)+'行目）');
  seen.add(item.sku);result.push(item);
 });
 return result;
}
function displayName(row){return [row.name,row.horizontal,row.vertical].map(v=>String(v??'').trim()).filter(Boolean).join(' ');}
function index(rows){return new Map(rows.map(row=>[row.sku,row]));}
function lookup(map,sku){const item=map.get(String(sku??'').trim());return item?{...item,displayName:displayName(item)}:null;}
return {parseCSV,parseMaster,displayName,index,lookup};
});