'use strict';
const SB_URL='https://qfcgxefymdodjrprhfvu.supabase.co',SB_KEY='sb_publishable_KzELBvq1CkhnHL_CXN99GA_5-an2G6m',SESSION_KEY='logistics_monthly_oplh_session_v1';
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let currentResults=[],session;
function loadSession(){try{return JSON.parse(localStorage.getItem(SESSION_KEY)||'null')}catch{return null}}
async function request(path,opt={},retry=true){
 session=loadSession();if(!session?.access_token||!session?.user?.id)throw Error('ログインが必要です。物流コスト管理でログインしてください。');
 const response=await fetch(SB_URL+'/rest/v1/'+path,{...opt,headers:{apikey:SB_KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json',...(opt.headers||{})}});
 if(response.status===401&&retry&&session.refresh_token){
  const refreshed=await fetch(SB_URL+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:SB_KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:session.refresh_token})});
  if(refreshed.ok){const next=await refreshed.json();if(!next.user)next.user=session.user;localStorage.setItem(SESSION_KEY,JSON.stringify(next));return request(path,opt,false)}
 }
 const body=await response.text();let data;try{data=body?JSON.parse(body):null}catch{data=null}
 if(!response.ok)throw Error(data?.message||'通信エラー '+response.status);return data;
}
async function csvFile(file){
 const sample=await file.slice(0,65536).arrayBuffer();let encoding='UTF-8';try{new TextDecoder('utf-8',{fatal:true}).decode(sample,{stream:true})}catch{encoding='Shift_JIS'}
 return new Promise((resolve,reject)=>{const rows=[];let error=null,fields=null;Papa.parse(file,{header:true,skipEmptyLines:'greedy',encoding,transformHeader:h=>h.replace(/^\uFEFF/,'').trim(),
 step:r=>{if(r.errors.length){error=r.errors[0].message;return}fields=r.meta.fields;rows.push({'受注ID':r.data['受注ID'],'EC注文番号':r.data['EC注文番号'],'ひとことメモ':r.data['ひとことメモ']})},
 complete:()=>{const missing=['受注ID','EC注文番号','ひとことメモ'].filter(k=>!fields?.includes(k));if(error||missing.length)reject(Error(error||'必要な列がありません：'+missing.join('、')));else resolve(rows)},error:reject})})
}
function inFilter(values){return 'in.('+values.map(v=>'"'+String(v).replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"').join(',')+')'}
async function queryByValues(table,column,values,select){
 const all=[];for(let n=0;n<values.length;n+=50){const chunk=values.slice(n,n+50);let offset=0;
  for(;;){const params=new URLSearchParams({select,[column]:inFilter(chunk),order:'id.asc',limit:'1000',offset:String(offset)});
   if(table==='complaint_order_slips')params.set('order','ship_date.asc,ec_order_no.asc,slip_no.asc');
   const page=await request(table+'?'+params);all.push(...page);if(page.length<1000)break;offset+=page.length}
 }return all
}
async function hash(text){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('')}
function render(rows,body,showText){$(body).innerHTML=rows.map(r=>'<tr><td>'+esc(r.report_date)+'<br>'+esc(r.order_id)+'</td><td>'+esc(r.sku)+(showText?'<br>'+esc(r.description):'<br>'+esc(r.department))+'</td><td>'+esc(r.slips.join('、')||'—')+'</td><td>'+esc(r.workers.join('、')||'—')+'</td><td class="status">'+esc(r.status)+'</td></tr>').join('')||'<tr><td colspan="5">対象データはありません。</td></tr>'}
$('run').onclick=async()=>{
 const file=$('orders').files?.[0],message=$('message');if(!file){message.textContent='注文CSVを選択してください。';return}
 $('run').disabled=true;$('save').disabled=true;currentResults=[];$('results').innerHTML='';$('summary').textContent='';message.textContent='CSVを確認しています…';
 try{
  const rows=await csvFile(file),parsed=ComplaintMatch.extract(rows),numbers=[...new Set(parsed.events.map(x=>x.ec_order_no))];
  message.textContent='保存済みの注文番号・WMS作業履歴を照合しています…';
  const mapping=await queryByValues('complaint_order_slips','ec_order_no',numbers,'ship_date,ec_order_no,slip_no'),slips=[...new Set(mapping.map(x=>x.slip_no))];
  const picking=await queryByValues('complaint_wms_picking','slip_no',slips,'id,work_date,slip_no,line_no,sku,worker_code,worker_name');
  currentResults=ComplaintMatch.match(parsed.events,mapping,picking);
  render(currentResults,'results',true);$('summary').textContent='対象 '+currentResults.length+'件 / 候補あり '+currentResults.filter(x=>x.workers.length).length+'件';
  message.textContent='照合完了。'+(parsed.errors.length?'形式を確認できないクレーム '+parsed.errors.length+'件があります。':'')+' 対応データ未登録の場合は「対応なし」と表示されます。';
  $('save').disabled=!currentResults.length;
 }catch(e){message.textContent='照合できません：'+e.message}finally{$('run').disabled=false}
};
$('save').onclick=async()=>{
 const message=$('message');$('save').disabled=true;
 try{
  session=loadSession();if(!session?.user?.id)throw Error('ログインが必要です。物流コスト管理でログインしてください。');
  const unique=new Map();for(const r of currentResults){const event_key=await hash(r.order_id+'|'+r.identity);unique.set(event_key,{owner_id:session.user.id,event_key,report_date:r.report_date,month_ym:r.month_ym,order_id:r.order_id,sku:r.sku,department:r.department,reporter:r.reporter,description:r.description||'',status:r.status,slips:r.slips,workers:r.workers,updated_at:new Date().toISOString()})}
  await request('complaint_match_history?on_conflict=owner_id%2Cevent_key',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify([...unique.values()])});
  message.textContent='履歴を保存しました。'+unique.size+'件';await showHistory()
 }catch(e){message.textContent='保存できません：'+e.message}finally{$('save').disabled=!currentResults.length}
};
async function showHistory(){
 const ym=$('historyMonth').value,msg=$('historyMessage');if(!ym){msg.textContent='月度を選択してください。';return}
 msg.textContent='読み込み中…';try{
  let rows=[],offset=0;for(;;){const params=new URLSearchParams({select:'event_key,report_date,order_id,sku,department,description,status,slips,workers',month_ym:'eq.'+ym,order:'report_date.desc,event_key.asc',limit:'1000',offset:String(offset)});const part=await request('complaint_match_history?'+params);rows.push(...part);if(part.length<1000)break;offset+=part.length}
  const notes=new Map();
  for(let n=0;n<rows.length;n+=50){const keys=rows.slice(n,n+50).map(r=>r.event_key);const params=new URLSearchParams({select:'event_key,note',event_key:inFilter(keys),limit:'1000'});for(const x of await request('complaint_match_notes?'+params))notes.set(x.event_key,x.note)}
  $('historyRows').innerHTML=rows.map(r=>'<tr><td>'+esc(r.report_date)+'<br>'+esc(r.order_id||'受注ID未取得')+'</td><td>'+esc(r.sku)+'<br>'+esc(r.department)+'</td><td>'+esc(r.slips.join('、')||'—')+'</td><td>'+esc(r.workers.join('、')||'—')+'</td><td class="status">'+esc(r.status)+'</td><td class="history-description">'+esc(r.description||'未保存')+'</td><td><textarea class="history-note" maxlength="4000" rows="3" aria-label="補足 '+esc(r.order_id)+'">'+esc(notes.get(r.event_key)||'')+'</textarea><button type="button" class="save-note" data-key="'+esc(r.event_key)+'">保存</button><span class="note-status" role="status"></span></td></tr>').join('')||'<tr><td colspan="7">対象データはありません。</td></tr>';
  msg.textContent=rows.length+'件';
 }catch(e){msg.textContent='読み込めません：'+e.message}
}
$('historyRows').addEventListener('click',async e=>{
 const button=e.target.closest('.save-note');if(!button)return;
 const cell=button.closest('td'),field=cell.querySelector('textarea'),status=cell.querySelector('.note-status'),note=field.value;button.disabled=true;status.textContent='保存中…';
 try{session=loadSession();if(!session?.user?.id)throw Error('ログインが必要です。');await request('complaint_match_notes?on_conflict=owner_id%2Cevent_key',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({owner_id:session.user.id,event_key:button.dataset.key,note,updated_at:new Date().toISOString()})});status.textContent=field.value===note?'保存しました':'保存後に変更されています。もう一度保存してください。'}catch(err){status.textContent='保存できません：'+err.message}finally{button.disabled=false}
});

let manualCandidates=[], manualSnapshot=null;
function invalidateManual(){manualCandidates=[];manualSnapshot=null;$('manualSave').disabled=true;$('manualRows').innerHTML='';$('manualMessage').textContent=''}
$('manualDate').addEventListener('input',invalidateManual);$('manualSlip').addEventListener('input',invalidateManual);
$('manualSearch').onclick=async()=>{
 const date=$('manualDate').value,slip=$('manualSlip').value.normalize('NFKC').trim(),msg=$('manualMessage');
 invalidateManual();if(!date||!slip){msg.textContent='出荷日とWMS伝票番号を入力してください。';return}
 $('manualSearch').disabled=true;msg.textContent='保存済みデータを照合しています…';
 try{
  const mapping=await queryByValues('complaint_order_slips','slip_no',[slip],'ship_date,ec_order_no,slip_no');
  const exact=mapping.filter(x=>x.ship_date===date),others=mapping.filter(x=>x.ship_date!==date);
  if(others.length){msg.textContent='この伝票は指定日と異なる出荷日にも登録されており、作業履歴を特定できません。出荷日と伝票番号を確認してください。';return}
  const details=await queryByValues('complaint_wms_picking','slip_no',[slip],'id,work_date,slip_no,line_no,sku,worker_code,worker_name');
  if(date!==$('manualDate').value||slip!==$('manualSlip').value.normalize('NFKC').trim())return;
  const grouped=new Map();for(const x of details){const sku=String(x.sku||'').trim();if(!sku)continue;let item=grouped.get(sku);if(!item){item={sku,workers:new Set(),dates:new Set()};grouped.set(sku,item)}if(x.worker_name||x.worker_code)item.workers.add(x.worker_name||x.worker_code);if(x.work_date)item.dates.add(x.work_date)}
  manualCandidates=[...grouped.values()].map(x=>({sku:x.sku,workers:[...x.workers].sort(),dates:[...x.dates].sort()}));manualSnapshot={date,slip};
  $('manualRows').innerHTML=manualCandidates.map((x,i)=>'<tr><td><input type="checkbox" class="manual-choice" value="'+i+'" aria-label="'+esc(x.sku)+'を選択"></td><td>'+esc(x.sku)+'</td><td>'+esc(x.workers.join('、')||'不明')+'</td><td>'+esc(x.dates.join('、')||'不明')+'</td></tr>').join('')||'<tr><td colspan="4">ピッキング履歴が見つかりません。</td></tr>';
  const numbers=[...new Set(exact.map(x=>x.ec_order_no).filter(Boolean))];
  msg.textContent=(exact.length?'EC注文番号：'+(numbers.join('、')||'未登録'):'出荷日と伝票の対応データがなく、出荷日の確認はできません。')+'　商品 '+manualCandidates.length+'件。履歴の作業日が出荷日より前の場合もあります。';
  $('manualSave').disabled=!manualCandidates.length;
 }catch(e){msg.textContent='照合できません：'+e.message}finally{$('manualSearch').disabled=false}
};
$('manualSave').onclick=async()=>{
 const msg=$('manualMessage'),btn=$('manualSave'),snapshot=manualSnapshot,description=$('manualDescription').value.trim();
 const selected=[...document.querySelectorAll('#manualRows .manual-choice:checked')].map(x=>manualCandidates[Number(x.value)]).filter(Boolean);
 if(!snapshot||!selected.length){msg.textContent='ミスが見つかった商品を選択してください。';return}
 if(!description){msg.textContent='検品で見つかったミスの内容を入力してください。';return}
 btn.disabled=true;
 try{
  session=loadSession();if(!session?.user?.id)throw Error('ログインが必要です。');
  const rows=[];for(const x of selected){const event_key=await hash('manual-inspection|'+crypto.randomUUID());rows.push({owner_id:session.user.id,event_key,report_date:snapshot.date,month_ym:ComplaintMatch.monthFor(snapshot.date),order_id:'',sku:x.sku,department:'物流部（出荷前検品）',reporter:'',description,status:x.workers.length?'検品時発見・作業者候補':'検品時発見・作業者不明',slips:[snapshot.slip],workers:x.workers,updated_at:new Date().toISOString()})}
  await request('complaint_match_history',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(rows)});
  manualCandidates=[];manualSnapshot=null;$('manualRows').innerHTML='';$('manualDescription').value='';msg.textContent=rows.length+'件を履歴に保存しました。補足は月度別履歴に記入できます。';
  $('historyMonth').value=ComplaintMatch.monthFor(snapshot.date);await showHistory();
 }catch(e){manualSnapshot=null;msg.textContent='保存結果を確認できません：'+e.message+'。月度別履歴を確認してから、必要なら再度照合してください。'}
};
$('loadHistory').onclick=showHistory;
const today=new Date(),month=new Date(today.getFullYear(),today.getMonth()+(today.getDate()>=21?1:0),1);$('historyMonth').value=month.getFullYear()+'-'+String(month.getMonth()+1).padStart(2,'0');
