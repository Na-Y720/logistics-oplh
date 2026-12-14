/* TimeDesigner CSV import and CS handling-time metrics. Independent of daily report writes. */
(function(){
'use strict';
const cats={mail:'メール（④～⑦）',phone:'電話（①～③）',returns:'返品（⑧）',cs:'CS対応（電話＋メール＋返品）'};
const norm=s=>String(s??'').normalize('NFKC').replace(/[\s\uFEFF]/g,'').trim();
function csvParse(s){
  const out=[];let row=[],v='',quoted=false,closed=false;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(quoted){if(c==='"'){if(s[i+1]==='"'){v+='"';i++}else{quoted=false;closed=true}}else v+=c;continue}
    if(c===','||c==='\n'||c==='\r'){
      row.push(v);v='';closed=false;
      if(c!==','){if(c==='\r'&&s[i+1]==='\n')i++;if(row.some(x=>x.trim()))out.push(row);row=[]}
    }else if(c==='"'&&!v&&!closed){quoted=true}
    else{if(c==='"'||closed)throw Error('CSVの引用符が不正です');v+=c}
  }
  if(quoted)throw Error('CSVの引用符が閉じていません');
  row.push(v);if(row.some(x=>x.trim()))out.push(row);
  return out;
}
function csvData(s){
  const rows=csvParse(s.replace(/^\uFEFF/,''));if(rows.length<2)throw Error('明細のあるCSVを選択してください');
  const h=rows.shift().map(norm);
  function index(names,optional=false){const hits=h.map((v,i)=>names.includes(v)?i:-1).filter(i=>i>=0);if(hits.length>1)throw Error('列が重複しています: '+names[0]);if(!hits.length&&!optional)throw Error('必要列がありません: '+names[0]);return hits[0]??-1}
  const p=index(['作業履歴_作業担当者','作業担当者','作業担当者名','担当者','従業員名','氏名'],true);
  const c=index(['作業履歴_作業担当者_従業員番号','社員番号','社員コード','従業員番号','従業員コード','作業担当者コード'],true);
  if(p<0&&c<0)throw Error('作業担当者または社員番号の列がありません');
  const d=index(['作業履歴_作業開始日時','作業開始日時','作業日','作業日付']);
  const m=index(['作業履歴_作業時間(分)','作業時間(分)','作業時間（分）','作業時間分'],true);
  const sec=index(['作業履歴_作業時間(秒)','作業時間(秒)'],true);
  if(m<0&&sec<0)throw Error('作業時間（秒または分）の列がありません');
  const t=index(['タスク_タスク名','タスク名','作業名']);
  const proj=index(['プロジェクト_プロジェクト名','プロジェクト名']);
  return rows.map((r,i)=>{if(r.length!==h.length)throw Error('CSV '+(i+2)+'行目: 列数不一致');return {line:i+2,person:p<0?'':r[p],code:c<0?'':r[c],date:r[d],minutes:m<0?'':r[m],seconds:sec<0?null:r[sec],project:r[proj],task:r[t].trim(),raw:JSON.stringify(r)}}).filter(r=>norm(r.project)==='CS課作業');
}
function dateValue(v){
  const m=String(v).trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[ T])/);
  if(!m)throw Error('作業開始日時が不正です');
  const s=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
  const d=new Date(s+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==s)throw Error('日付が不正です');return s;
}
function matchStaff(r,staff){
  const code=norm(r.code),person=norm(r.person);
  const byCode=code?staff.filter(s=>norm(s.employee_code)===code):[];
  const byPerson=person?staff.filter(s=>norm(s.name)===person||norm(s.employee_code)===person):[];
  if(code){if(byCode.length!==1)return null;if(byPerson.length&&(!byPerson.some(s=>s.id===byCode[0].id)))throw Error('社員番号と氏名が一致しません');return byCode[0]}
  return byPerson.length===1?byPerson[0]:null;
}
function makePreview(rows,staff,tasks,cat,owner,file,now){
  if(!cats[cat]||!tasks.size)throw Error('時間区分とタスクを選択してください');
  const map=new Map(),unmatched=new Map(),seen=new Set();let selected=0,matched=0;
  for(const r of rows){
    if(!tasks.has(r.task))continue;selected++;
    let s;try{s=matchStaff(r,staff)}catch(e){throw Error(r.line+'行目: '+e.message)}
    if(!s){const k=r.code||r.person||'(空欄)';unmatched.set(k,(unmatched.get(k)||0)+1);continue}
    let date;try{date=dateValue(r.date)}catch(e){throw Error(r.line+'行目: '+e.message)}
    if(date>now.slice(0,10))throw Error(r.line+'行目: 未来の日付です');
    const raw=String(r.seconds??r.minutes).trim();if(!/^\d+(?:\.\d+)?$/.test(raw))throw Error(r.line+'行目: 作業時間が不正です');
    const min=Number(raw)/(r.seconds===null||r.seconds===undefined?1:60);if(!Number.isFinite(min)||min>1440)throw Error(r.line+'行目: 作業時間が範囲外です');
    if(seen.has(r.raw))throw Error(r.line+'行目: 同一明細が重複しています');seen.add(r.raw);
    matched++;const key=s.id+'|'+date;
    let a=map.get(key);if(!a){a={owner_id:owner,staff_id:s.id,work_date:date,category:cat,work_minutes:0,task_labels:[...tasks].sort(),source_file:file.slice(0,255),source_rows:0,imported_at:now};map.set(key,a)}
    a.work_minutes+=min;a.source_rows++;
    if(a.work_minutes>1440)throw Error(date+' '+s.name+': 合計が24時間を超えています');
  }
  const data=[...map.values()].map(x=>({...x,work_minutes:Math.round(x.work_minutes*1000)/1000})).sort((a,b)=>a.work_date.localeCompare(b.work_date)||a.staff_id.localeCompare(b.staff_id));
  if(!data.length)throw Error('CS従業員マスタに一致する対象明細がありません');
  if(data.length>5000)throw Error('一度に5,000人日まで取り込めます。CSVを分割してください');
  return {data,unmatched:[...unmatched],matched,selected};
}
const standardTasks={mail:'メール(クレームのメール応対時間を含む)',phone:'電話(クレームの電話応対時間を含む)',returns:'返品・交換'};
function taskCategory(label){return Object.keys(standardTasks).find(k=>norm(label)===standardTasks[k])||null}
function countFor(r,cat){
  const num=k=>Number(r?.[k])||0;
  const phone=num('phone_customer_count')+num('phone_partner_count')+num('phone_complaint_count');
  const mail=num('mail_site_return_count')+num('mail_relation_count')+num('mail_store_manager_count')+num('mail_complaint_count');
  const returns=num('returns_exchange_count');
  return cat==='mail'?mail:cat==='phone'?phone:cat==='returns'?returns:phone+mail+returns;
}
function calculate(reports,times,cat){
  const map=new Map();
  for(const r of reports){const key=r.staff_id+'|'+r.report_date;map.set(key,{staff_id:r.staff_id,date:r.report_date,count:countFor(r,cat),report:true,minutes:null})}
  for(const t of times){const key=t.staff_id+'|'+t.work_date;let a=map.get(key);if(!a){a={staff_id:t.staff_id,date:t.work_date,count:0,report:false,minutes:null};map.set(key,a)}a.minutes=Number(t.work_minutes);a.imported_at=t.imported_at}
  const details=[...map.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.staff_id.localeCompare(b.staff_id));
  const empty=()=>({count:0,pairedCount:0,minutes:0,pairedMinutes:0,missing:0,unpaired:0});
  const all=empty(),by=new Map();
  function add(a,r){a.count+=r.count;if(r.minutes!==null)a.minutes+=r.minutes;
    if(r.report&&r.count>0&&r.minutes>0){a.pairedCount+=r.count;a.pairedMinutes+=r.minutes}
    else{if(r.count>0)a.missing++;if(r.minutes!==null&&(!r.report||r.count<=0))a.unpaired++}}
  for(const r of details){if(!by.has(r.staff_id))by.set(r.staff_id,empty());add(by.get(r.staff_id),r);add(all,r)}
  return {all,by,details};
}
if(typeof document==='undefined'){globalThis.csTdTest={csvParse,csvData,dateValue,matchStaff,makePreview,countFor,calculate,taskCategory};return}
const $td=id=>document.getElementById(id);
const message=(id,msg,bad=false)=>{const e=$td(id);e.textContent=msg;e.className='message '+(bad?'bad':'')};
const fmt=n=>Number(n).toLocaleString('ja-JP',{maximumFractionDigits:2});
const average=a=>a.pairedCount>0?(a.pairedMinutes/a.pairedCount).toFixed(2)+'分':'—';
let source=null,preview=null,request=0,reading=0,saving=false;
function invalidate(){preview=null;$td('tdCommit').disabled=true;$td('tdPreviewText').textContent='';$td('tdPreviewRows').replaceChildren();$td('tdSkipUnknown').checked=false;$td('tdSkipUnknownWrap').hidden=true}
function autoSelect(){const cat=$td('tdImportCat').value;for(const box of $td('tdTasks').querySelectorAll('input'))box.checked=cat==='all'?!!taskCategory(box.value):taskCategory(box.value)===cat;invalidate()}
function readTasks(){return new Set([...$td('tdTasks').querySelectorAll('input:checked')].map(x=>x.value))}
function appendRow(body,values){const tr=document.createElement('tr');for(const v of values){const td=document.createElement('td');td.textContent=v;tr.appendChild(td)}body.appendChild(tr)}
async function readFile(){
  const token=++reading;source=null;invalidate();$td('tdTasks').replaceChildren();$td('tdPreview').disabled=true;
  const f=$td('tdFile').files[0];if(!f)return;
  try{
    if(f.size>25*1024*1024)throw Error('25MB以下のCSVに分割してください');
    const b=await f.arrayBuffer();let str;try{str=new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{str=new TextDecoder('shift_jis',{fatal:true}).decode(b)}
    const rows=csvData(str);if(token!==reading)return;if(!rows.length)throw Error('プロジェクト「CS課作業」の明細がありません');
    const labels=new Map();for(const r of rows)if(r.task)labels.set(r.task,(labels.get(r.task)||0)+1);
    if(!labels.size)throw Error('タスク名がありません');
    source={rows,file:f.name};
    for(const [label,count] of [...labels].sort((a,b)=>a[0].localeCompare(b[0],'ja'))){
      const item=document.createElement('label'),box=document.createElement('input');box.type='checkbox';box.value=label;box.addEventListener('change',invalidate);item.style.display='inline-flex';item.style.alignItems='center';item.style.gap='5px';item.style.margin='4px 12px 4px 0';box.style.width='auto';item.append(box,document.createTextNode(label+' ('+count+'件)'));$td('tdTasks').appendChild(item);
    }
    autoSelect();$td('tdPreview').disabled=false;message('tdImportMsg','CS課作業 '+rows.length+'明細を抽出。標準の対応タスクを自動選択しました。');
  }catch(e){if(token===reading)message('tdImportMsg',e.message,true)}
}
function showPreview(){
  invalidate();
  try{
    if(!source||!user)throw Error('CSVを選択してください');
    const now=new Date().toISOString();
    const cat=$td('tdImportCat').value,selected=readTasks(),localNow=localDateISO()+'T'+now.slice(11);
    if(cat==='all'){
      const parts=[];
      for(const k of Object.keys(standardTasks)){const chosen=new Set([...selected].filter(t=>taskCategory(t)===k));if(chosen.size)parts.push(makePreview(source.rows,staff,chosen,k,user.id,source.file,localNow))}
      if(!parts.length)throw Error('標準のメール・電話・返品タスクが選択されていません');
      const u=new Map();for(const part of parts)for(const [key,v] of part.unmatched)u.set(key,(u.get(key)||0)+v);
      preview={data:parts.flatMap(p=>p.data).sort((a,b)=>a.work_date.localeCompare(b.work_date)||a.staff_id.localeCompare(b.staff_id)||a.category.localeCompare(b.category)),unmatched:[...u],matched:parts.reduce((n,p)=>n+p.matched,0),selected:parts.reduce((n,p)=>n+p.selected,0)};
    }else preview=makePreview(source.rows,staff,selected,cat,user.id,source.file,localNow);
    for(const r of preview.data)r.imported_at=now;
    const d=preview.data,unknown=preview.selected-preview.matched,minutes=d.reduce((s,r)=>s+r.work_minutes,0);
    $td('tdPreviewText').textContent=d[0].work_date+' ～ '+d[d.length-1].work_date+'／'+d.length+'人日・'+preview.matched+'明細・'+fmt(minutes/60)+'時間。選択明細のうち未照合 '+unknown+'件。'+(unknown?'未照合: '+preview.unmatched.slice(0,20).map(x=>x[0]+'('+x[1]+')').join('、'):'');
    for(const r of d.slice(0,100)){appendRow($td('tdPreviewRows'),[r.work_date,staff.find(s=>s.id===r.staff_id)?.name||'不明',cats[r.category],fmt(r.work_minutes)+'分',r.source_rows])}
    $td('tdSkipUnknownWrap').hidden=unknown===0;$td('tdCommit').disabled=unknown>0;
    message('tdImportMsg','プレビュー（先頭100人日）。対象人日・区分の合計時間を置換し、対象外の日付・担当者・区分は変更しません。');
  }catch(e){message('tdImportMsg',e.message,true)}
}
async function commit(){
  if(saving||!preview||!user||preview.data[0].owner_id!==user.id)return;
  if(preview.unmatched.length&&!$td('tdSkipUnknown').checked)return;
  const p=preview;if(!confirm('選択したタスクの合計を '+p.data.length+'人日分保存します。同一担当者・日付・時間区分の既存値を置換します。対象タスクを漏れなく含んでいますか？'))return;
  saving=true;$td('tdCommit').disabled=true;$td('tdPreview').disabled=true;$td('tdFile').disabled=true;$td('tdImportCat').disabled=true;
  try{
    await rest('cs_timedesigner_daily','on_conflict=owner_id%2Cstaff_id%2Cwork_date%2Ccategory',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(p.data)});
    $td('tdViewCat').value=p.data.some(r=>r.category==='mail')?'mail':p.data[0].category;invalidate();message('tdImportMsg',p.data.length+'人日を保存しました。現在の集計期間に含まれるデータを表示します。');await load();
  }catch(e){message('tdImportMsg','保存失敗: '+e.message,true);if(preview)$td('tdCommit').disabled=preview.unmatched.length>0&&!$td('tdSkipUnknown').checked}
  finally{saving=false;$td('tdPreview').disabled=!source;$td('tdFile').disabled=false;$td('tdImportCat').disabled=false}
}
async function paged(table,params){
  const rows=[];for(let offset=0;;offset+=500){const page=await rest(table,params+'&limit=500&offset='+offset);if(!Array.isArray(page))throw Error('集計データを取得できません');rows.push(...page);if(page.length<500)return rows}
}
async function load(){
  if(!user||$td('summaryTab').classList.contains('hidden'))return;
  const token=++request,owner=user.id,cat=$td('tdViewCat').value;
  const {start,end}=getPeriodRange($td('periodAnchor').value||localDateISO(),$td('periodMode').value);
  $td('tdRange').textContent=start+' ～ '+end+'／'+cats[cat];$td('tdKpis').textContent='読み込み中…';$td('tdStaffRows').replaceChildren();$td('tdDailyRows').replaceChildren();
  try{
    const f='owner_id=eq.'+owner;
    const [reports,times]=await Promise.all([
      paged('cs_daily_reports',f+'&report_date=gte.'+start+'&report_date=lte.'+end+'&select=staff_id,report_date,phone_customer_count,phone_partner_count,phone_complaint_count,mail_site_return_count,mail_relation_count,mail_store_manager_count,mail_complaint_count,returns_exchange_count&order=report_date.asc,staff_id.asc'),
      paged('cs_timedesigner_daily',f+'&work_date=gte.'+start+'&work_date=lte.'+end+'&category=eq.'+cat+'&select=staff_id,work_date,work_minutes,imported_at&order=work_date.asc,staff_id.asc')
    ]);
    if(token!==request||user?.id!==owner)return;
    const {all,by,details}=calculate(reports,times,cat);
    const coverage=all.count>0?(all.pairedCount/all.count*100).toFixed(1)+'%':'—';
    const latest=times.map(t=>t.imported_at).sort().at(-1);
    $td('tdKpis').textContent='1件あたり '+average(all)+' ｜ 照合済時間 '+fmt(all.pairedMinutes/60)+'h ｜ 照合済件数 '+fmt(all.pairedCount)+' / '+fmt(all.count)+'件（件数カバー率 '+coverage+'）｜ 取込総時間 '+fmt(all.minutes/60)+'h';
    for(const [id,a] of by){appendRow($td('tdStaffRows'),[staff.find(s=>s.id===id)?.name||'不明',fmt(a.count),fmt(a.minutes/60),fmt(a.pairedCount),fmt(a.pairedMinutes/60),average(a),a.missing,a.unpaired])}
    for(const r of details){if(!r.count&&r.minutes===null)continue;appendRow($td('tdDailyRows'),[r.date,staff.find(s=>s.id===r.staff_id)?.name||'不明',r.report?fmt(r.count):'日報なし',r.minutes===null?'未取込':fmt(r.minutes)+'分',r.report&&r.count>0&&r.minutes>0?(r.minutes/r.count).toFixed(2)+'分':'—',r.count>0&&!(r.minutes>0)?'時間未確認':r.minutes!==null&&(!r.report||r.count===0)?'件数未確認':'照合済'])}
    message('tdViewMsg', (all.missing||all.unpaired?'未照合あり：時間未確認 '+all.missing+'人日、件数未確認 '+all.unpaired+'人日。':'')+(latest?' 最終取込（表示期間） '+new Date(latest).toLocaleString('ja-JP'):' 時間データ未取込。'));
  }catch(e){if(token===request){$td('tdKpis').textContent='—';message('tdViewMsg','集計失敗: '+e.message,true)}}
}
$td('tdFile').addEventListener('change',readFile);
$td('tdImportCat').addEventListener('change',autoSelect);
$td('tdPreview').onclick=showPreview;$td('tdCommit').onclick=commit;
$td('tdSkipUnknown').onchange=()=>{$td('tdCommit').disabled=!preview||!$td('tdSkipUnknown').checked};
$td('tdViewCat').onchange=load;$td('tdReload').onclick=load;
document.querySelector('[data-tab="summary"]').addEventListener('click',load);
for(const id of ['periodMode','periodAnchor'])$td(id).addEventListener('change',load);
for(const id of ['loadPeriodBtn','prevPeriodBtn','nextPeriodBtn'])$td(id).addEventListener('click',load);
$td('logoutBtn').addEventListener('click',()=>{reading++;request++;source=null;invalidate();$td('tdFile').value='';$td('tdTasks').replaceChildren();$td('tdPreview').disabled=true;$td('tdKpis').textContent='—';$td('tdStaffRows').replaceChildren();$td('tdDailyRows').replaceChildren();$td('tdImportMsg').textContent='';$td('tdViewMsg').textContent=''});
})();