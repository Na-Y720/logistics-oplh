const SB_URL='https://qfcgxefymdodjrprhfvu.supabase.co';
const SB_KEY='sb_publishable_KzELBvq1CkhnHL_CXN99GA_5-an2G6m';
const SESSION_KEY='logistics_monthly_oplh_session_v1';
const $=id=>document.getElementById(id);
let session=null,user=null,currentBundle=null,prevBundle=null,yearBundle=null,fiscalCurrent=null,fiscalPrior=null,fiscalMeta=null,fiscalMonthlyBundles=[],refreshPromise=null,orderAutoSaveTimer=null,orderAutoSavePromise=null,orderDirty=false,orderSaveFailed=false;
const TD_ACTIVITY_MAP={
 'オーダーピッキング（送り状ピッキング）':{key:'picking',label:'オーダーピッキング（送り状ピッキング）'},
 'オーダーピッキング':{key:'picking',label:'オーダーピッキング（送り状ピッキング）'},
 'パスソート':{key:'pass_sort',label:'パスソート'},
 'トータルピッキング（トータル回収作業）':{key:'total_picking',label:'トータルピッキング（トータル回収作業）'},
 'トータルピッキング':{key:'total_picking',label:'トータルピッキング（トータル回収作業）'},
 '出荷検品（複数ピッキング）':{key:'shipping_check',label:'出荷検品（複数ピッキング）'},
 '出荷検品':{key:'shipping_check',label:'出荷検品（複数ピッキング）'},
 '手動梱包':{key:'hand_pack',label:'手動梱包'},
 '自動梱包機':{key:'auto_pack',label:'自動梱包機'},
 '入庫':{key:'receiving',label:'入庫'},
 '調整入庫':{key:'receiving',label:'入庫'},
 '在庫移動':{key:'stock_move',label:'在庫移動'},
 'AM受注処理':{key:'order_am',label:'AM受注処理'},
 'Z受注処理':{key:'order_z',label:'Z受注処理'},
 'PM受注処理':{key:'order_pm',label:'PM受注処理'},
 'その他受注処理':{key:'order_next',label:'その他受注処理'},
 '夕方受注処理':{key:'order_evening',label:'夕方受注処理'}
};
const TD_ACTIVITY_ORDER=['picking','pass_sort','total_picking','shipping_check','hand_pack','auto_pack','receiving','stock_move','order_am','order_z','order_pm','order_evening','order_next'];
const TD_ACTIVITY_LABELS=Object.fromEntries(Object.values(TD_ACTIVITY_MAP).map(x=>[x.key,x.label]));
const WMS_ACTIVITY_MAP={
 'ピッキング':{key:'picking',label:'ピッキング'},
 '在庫移動':{key:'stock_move',label:'在庫移動'},
 '出荷検品':{key:'shipping_check',label:'出荷検品'},
 '調整入庫':{key:'receiving',label:'入庫・調整入庫'},
 '入庫':{key:'receiving',label:'入庫・調整入庫'},
 '調整出庫':{key:'adjustment_out',label:'調整出庫'},
 '入荷検品':{key:'receiving_check',label:'入荷検品'}
};
const WMS_ACTIVITY_ORDER=['picking','stock_move','shipping_check','adjustment_out','receiving','receiving_check'];
const WMS_ACTIVITY_LABELS={picking:'ピッキング',stock_move:'在庫移動',shipping_check:'出荷検品',adjustment_out:'調整出庫',receiving:'入庫・調整入庫',receiving_check:'入荷検品'};
let tdLastPreview=null;


function saveSession(s){session=s;if(s)localStorage.setItem(SESSION_KEY,JSON.stringify(s));else localStorage.removeItem(SESSION_KEY)}
function loadSession(){try{return JSON.parse(localStorage.getItem(SESSION_KEY)||'null')}catch{return null}}
function accessTokenNearExpiry(){const exp=Number(session?.expires_at||0);return !!(exp&&Date.now()>=(exp*1000-5*60*1000))}
async function refreshSession(){if(refreshPromise)return refreshPromise;if(!session?.refresh_token)return false;refreshPromise=(async()=>{try{const res=await fetch(SB_URL+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:SB_KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:session.refresh_token})});const d=await res.json().catch(()=>null);if(!res.ok||!d?.access_token)return false;saveSession(d);user=d.user||user;return true}catch{return false}finally{refreshPromise=null}})();return refreshPromise}
async function req(path,opt={}){const{skipRefresh=false,...fo}=opt;if(!skipRefresh&&session?.refresh_token&&(!session?.access_token||accessTokenNearExpiry())&&!path.includes('grant_type=')){await refreshSession()}const headers={apikey:SB_KEY,'Content-Type':'application/json',...(fo.headers||{})};if(session?.access_token)headers.Authorization='Bearer '+session.access_token;let res=await fetch(SB_URL+path,{...fo,headers});if(res.status===401&&!skipRefresh&&session?.refresh_token&&!path.includes('grant_type=')){if(await refreshSession())return req(path,{...fo,skipRefresh:true})}const txt=await res.text();let data=null;try{data=txt?JSON.parse(txt):null}catch{data=txt}if(!res.ok)throw new Error(data?.message||data?.error_description||data?.error||('HTTP '+res.status));return data}
async function rest(table,params='',opt={}){return req('/rest/v1/'+table+(params?'?'+params:''),opt)}
function localDateISO(d=new Date()){const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,'0'),day=String(d.getDate()).padStart(2,'0');return y+'-'+m+'-'+day}
function companyMonthToday(d=new Date()){let y=d.getFullYear(),m=d.getMonth()+1;if(d.getDate()>=21){m++;if(m===13){y++;m=1}}return y+'-'+String(m).padStart(2,'0')}
function monthRange(ym){const[y,m]=ym.split('-').map(Number),end=new Date(y,m-1,20),start=new Date(y,m-2,21);return[localDateISO(start),localDateISO(end)]}
function previousYm(ym){let[y,m]=ym.split('-').map(Number);m--;if(m===0){m=12;y--}return y+'-'+String(m).padStart(2,'0')}
function shiftYm(ym,delta){let[y,m]=ym.split('-').map(Number);m+=delta;while(m<1){m+=12;y--}while(m>12){m-=12;y++}return y+'-'+String(m).padStart(2,'0')}
function priorYearYm(ym){const[y,m]=ym.split('-');return (Number(y)-1)+'-'+m}
function companyYmFromDate(iso){let[y,m,d]=String(iso||'').split('-').map(Number);if(!y||!m||!d)return null;if(d>=21){m++;if(m===13){m=1;y++}}return y+'-'+String(m).padStart(2,'0')}
function ymRange(startYm,endYm){const out=[];let x=startYm;while(x<=endYm){out.push(x);x=shiftYm(x,1);if(out.length>24)break}return out}
function fiscalStartYear(ym){const[y,m]=ym.split('-').map(Number);return m>=3?y:y-1}
function n(v){return v==null||v===''?null:Number(v)}
function fmt(v,d=0){if(v==null||Number.isNaN(Number(v)))return '—';return Number(v).toLocaleString('ja-JP',{minimumFractionDigits:d,maximumFractionDigits:d})}
function yen(v,d=0){return v==null?'—':'¥'+fmt(v,d)}
function pct(v,d=1){return v==null?'—':(Number(v)*100).toFixed(d)+'%'}
function hours(v){return v==null?'—':fmt(v,2)+'h'}
function esc(s){return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}

async function login(){const em=$('email').value.trim(),pw=$('password').value;if(!em||!pw){$('authError').textContent='メールアドレスとパスワードを入力してください。';return}const b=$('loginBtn');b.disabled=true;$('authError').textContent='';try{const d=await req('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email:em,password:pw}),skipRefresh:true});saveSession(d);user=d.user;showApp();await initApp()}catch(e){$('authError').textContent=e.message}finally{b.disabled=false}}
async function logout(){try{if(session?.access_token)await req('/auth/v1/logout',{method:'POST'})}catch{}saveSession(null);session=null;user=null;showApp()}
function showApp(){const on=!!session?.access_token;$('authView').classList.toggle('hidden',on);$('appView').classList.toggle('hidden',!on);$('logoutBtn').classList.toggle('hidden',!on);$('userLabel').textContent=user?.email||''}

async function ensureMonth(ym){let rows=await rest('logistics_cost_monthly',`owner_id=eq.${user.id}&month_ym=eq.${ym}&select=*`);if(rows?.length)return rows[0];const[start,end]=monthRange(ym);const body={owner_id:user.id,month_ym:ym,period_start:start,period_end:end,status:'open',origin:'app'};const saved=await rest('logistics_cost_monthly','on_conflict=owner_id%2Cmonth_ym',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=representation'},body:JSON.stringify(body)});return saved?.[0]||body}
async function loadTimee(start,end){
 const q=`owner_id=eq.${user.id}&work_date=gte.${start}&work_date=lte.${end}&select=work_date,worker_code,paid_minutes,picking_minutes&order=work_date.asc,worker_code.asc`;
 const [history,manual]=await Promise.all([restAll('logistics_timee_wms_history',q+'&is_active=eq.true'),restAll('logistics_timee_work_time',q)]);
 const entries=new Map(history.map(r=>[r.work_date+'|'+r.worker_code,r]));
 for(const row of manual)entries.set(row.work_date+'|'+row.worker_code,row);
 return [...entries.values()];
}
async function loadBundle(ym,{create=false}={}){let monthlyRows=await rest('logistics_cost_monthly',`owner_id=eq.${user.id}&month_ym=eq.${ym}&select=*`);let monthly=monthlyRows?.[0]||null;if(!monthly&&create)monthly=await ensureMonth(ym);const[start,end]=monthly?[monthly.period_start,monthly.period_end]:monthRange(ym);
 const [shipping,pt,td,imports,orderDaily,timee]=await Promise.all([
  rest('logistics_shipping_monthly',`owner_id=eq.${user.id}&month_ym=eq.${ym}&select=*`).catch(()=>[]),
  rest('logistics_work_time',`owner_id=eq.${user.id}&work_date=gte.${start}&work_date=lte.${end}&select=work_date,picking_minutes,total_picking_minutes,pass_sort_minutes,sorting_minutes,hand_pack_minutes,auto_pack_minutes,stock_move_minutes`).catch(()=>[]),
  rest('oplh_timedesigner_daily',`owner_id=eq.${user.id}&work_date=gte.${start}&work_date=lte.${end}&select=activity_key,activity_label,work_minutes,event_count,worker_key,worker_name,employee_no,staff_id,source_department`).catch(()=>[]),
  rest('logistics_cost_import_batches',`owner_id=eq.${user.id}&month_ym=eq.${ym}&select=id,source,source_filename,source_rows,imported_at,metadata,period_start,period_end&order=imported_at.desc`).catch(()=>[]),
  rest('logistics_order_daily',`owner_id=eq.${user.id}&work_date=gte.${start}&work_date=lte.${end}&select=work_date,order_count,label_955_achieved,note&order=work_date.asc`).catch(()=>[]),
  loadTimee(start,end)
 ]);
 return{ym,monthly,timee,shipping:shipping||[],pt:pt||[],td:td||[],imports:imports||[],orderDaily:orderDaily||[],start,end}
}
async function loadBundleRange(startYm,endYm){
 const months=ymRange(startYm,endYm),[startDate]=monthRange(startYm),[,endDate]=monthRange(endYm);
 const ptMonthlyPromise=Promise.all(months.map(async ym=>{
  const[start,end]=monthRange(ym);
  return rest('logistics_work_time',`owner_id=eq.${user.id}&work_date=gte.${start}&work_date=lte.${end}&select=work_date,picking_minutes,total_picking_minutes,pass_sort_minutes,sorting_minutes,hand_pack_minutes,auto_pack_minutes,stock_move_minutes`).catch(()=>[])
 }));
 const tdMonthlyPromise=Promise.all(months.map(async ym=>{
  const[start,end]=monthRange(ym);
  return rest('oplh_timedesigner_daily',`owner_id=eq.${user.id}&work_date=gte.${start}&work_date=lte.${end}&select=work_date,activity_key,activity_label,work_minutes,event_count,worker_key,worker_name,employee_no,staff_id,source_department`).catch(()=>[])
 }));
 const [monthlyRows,shippingRows,ptMonthlyRows,tdMonthlyRows,orderRows,timeeRows]=await Promise.all([
  rest('logistics_cost_monthly',`owner_id=eq.${user.id}&month_ym=gte.${startYm}&month_ym=lte.${endYm}&select=*&order=month_ym.asc`).catch(()=>[]),
  rest('logistics_shipping_monthly',`owner_id=eq.${user.id}&month_ym=gte.${startYm}&month_ym=lte.${endYm}&select=*`).catch(()=>[]),
  ptMonthlyPromise,
  tdMonthlyPromise,
  rest('logistics_order_daily',`owner_id=eq.${user.id}&work_date=gte.${startDate}&work_date=lte.${endDate}&select=work_date,order_count,label_955_achieved,note`).catch(()=>[]),
  loadTimee(startDate,endDate)
 ]);
 const monthlyMap=new Map(),shipMap=new Map(),ptMap=new Map(),tdMap=new Map(),orderMap=new Map();
 const push=(map,key,row)=>{if(!key)return;const a=map.get(key)||[];a.push(row);map.set(key,a)};
 for(const r of monthlyRows||[]){const cur=monthlyMap.get(r.month_ym);if(!cur||String(r.updated_at||'')>String(cur.updated_at||''))monthlyMap.set(r.month_ym,r)}
 for(const r of shippingRows||[])push(shipMap,r.month_ym,r);
 for(const rows of ptMonthlyRows||[])for(const r of rows||[])push(ptMap,companyYmFromDate(r.work_date),r);
 for(const rows of tdMonthlyRows||[])for(const r of rows||[])push(tdMap,companyYmFromDate(r.work_date),r);
 for(const r of orderRows||[])push(orderMap,companyYmFromDate(r.work_date),r);
 return months.map(ym=>{const monthly=monthlyMap.get(ym)||null,[start,end]=monthly?[monthly.period_start,monthly.period_end]:monthRange(ym);return{ym,monthly,timee:timeeRows.filter(r=>r.work_date>=start&&r.work_date<=end),shipping:shipMap.get(ym)||[],pt:ptMap.get(ym)||[],td:tdMap.get(ym)||[],imports:[],orderDaily:orderMap.get(ym)||[],start,end}})
}
function aggregateFiscal(bundles){
 const bs=(bundles||[]).filter(b=>b?.monthly),ms=bs.map(metrics),monthCount=bs.length;
 const sumKnown=(field)=>{const vals=bs.map(b=>n(b.monthly?.[field])).filter(v=>v!=null);return{value:vals.length?vals.reduce((a,v)=>a+v,0):null,count:vals.length,complete:vals.length===monthCount}};
 const orders=sumKnown('orders'),complaints=sumKnown('complaint_count'),material=sumKnown('material_cost'),timee=sumKnown('timee_cost');
 const shipments=ms.reduce((a,x)=>a+(Number(x.shipments)||0),0),shipNet=ms.reduce((a,x)=>a+(Number(x.shipNet)||0),0);
 const receivingVals=bs.map(b=>n(b.monthly?.receiving_rate)).filter(v=>v!=null),receivingAvg=receivingVals.length?receivingVals.reduce((a,v)=>a+v,0)/receivingVals.length:null;
 const deadline=bs.map(orderDeadlineStats).reduce((a,x)=>({ok:a.ok+(x.ok||0),total:a.total+(x.total||0)}),{ok:0,total:0});
 const orderHours=ms.reduce((a,x)=>a+(Number(x.orderTotalHours)||0),0),orderHourlyRate=orders.value!=null&&orderHours>0?orders.value/orderHours:null;
 let oplhHours=0,oplhShipments=0,oplhMonths=0,shipmentMonths=0;
 ms.forEach(x=>{if(x.shipments>0)shipmentMonths++;if(x.shipments>0&&x.oplh>0){oplhHours+=x.shipments/x.oplh;oplhShipments+=x.shipments;oplhMonths++}});
 return{
  months:monthCount,orders:orders.value,ordersComplete:orders.complete,shipments,
  complaints:complaints.value,ppm:(complaints.complete&&shipments)?complaints.value/shipments*1000000:null,
  receivingAvg,receivingCount:receivingVals.length,shipNet,shipPer:shipments?shipNet/shipments:null,
  materialCost:material.value,materialComplete:material.complete,timeeCost:timee.value,timeeComplete:timee.complete,
  deadlineRate:deadline.total?deadline.ok/deadline.total:null,deadlineOk:deadline.ok,deadlineTotal:deadline.total,
  orderHourlyRate,oplh:(shipmentMonths>0&&oplhMonths===shipmentMonths&&oplhHours>0)?oplhShipments/oplhHours:null
 }
}
async function loadFiscalComparison(){
 const currentYm=companyMonthToday(),fy=fiscalStartYear(currentYm),startYm=fy+'-03',fiscalEnd=(fy+1)+'-02';
 const allCurrent=await loadBundleRange(startYm,fiscalEnd),candidate=allCurrent.filter(b=>b.ym<=currentYm);
 const consecutive=[];for(const b of candidate){if(b.monthly?.status==='confirmed')consecutive.push(b);else break}
 if(!consecutive.length)return{current:null,prior:null,monthly:allCurrent,meta:{fy,startYm,endYm:null,priorFy:fy-1,fiscalEnd}};
 const endYm=consecutive[consecutive.length-1].ym,priorStart=(fy-1)+'-03',priorEnd=shiftYm(endYm,-12),priorBundles=await loadBundleRange(priorStart,priorEnd);
 return{current:aggregateFiscal(consecutive),prior:aggregateFiscal(priorBundles),monthly:allCurrent,meta:{fy,startYm,endYm,priorFy:fy-1,priorStart,priorEnd,fiscalEnd}}
}

function sum(obj,key){return(obj||[]).reduce((a,r)=>a+(Number(r[key])||0),0)}
function dateSpan(rows){const ds=(rows||[]).map(r=>r.work_date).filter(Boolean).sort();return ds.length?{min:ds[0],max:ds[ds.length-1]}:{min:null,max:null}}
function mdLabel(iso){if(!iso)return '—';const p=String(iso).split('-');return Number(p[1])+'/'+Number(p[2])}
function tdTotals(rows){const out={};for(const r of rows||[]){const key=r.activity_key||r.activity_label||'';out[key]=(out[key]||0)+(Number(r.work_minutes)||0)}return out}
function tdMinutes(rows,keys=[],labels=[]){return(rows||[]).reduce((a,r)=>{const key=r.activity_key||'',label=r.activity_label||'';return a+((keys.includes(key)||labels.includes(label))?(Number(r.work_minutes)||0):0)},0)}
function tdDepartment(r){const d=String(r?.source_department||'').trim();if(d)return d;return r?.staff_id?'物流部':'部署不明'}
function tdIsLogistics(r){return tdDepartment(r)==='物流部'}
function tdGroupMinutes(rows,keys=[],labels=[]){let logistics=0,support=0;for(const r of rows||[]){const key=r.activity_key||'',label=r.activity_label||'';if(!(keys.includes(key)||labels.includes(label)))continue;const mins=Number(r.work_minutes)||0;if(tdIsLogistics(r))logistics+=mins;else support+=mins}return{logistics,support,total:logistics+support}}
function tdDepartmentBreakdown(rows){const out={};for(const r of rows||[]){const dept=tdDepartment(r);if(dept==='物流部')continue;const key=r.activity_key||'',mins=(Number(r.work_minutes)||0)/60,x=out[dept]||(out[dept]={pick:0,pack:0,receiving:0,total:0});if(['picking','pass_sort','total_picking','shipping_check'].includes(key))x.pick+=mins;else if(['hand_pack','auto_pack'].includes(key))x.pack+=mins;else if(key==='receiving')x.receiving+=mins;x.total+=mins}return out}
function periodDates(start,end){const out=[];let d=new Date(start+'T00:00:00'),e=new Date(end+'T00:00:00');while(d<=e){out.push(localDateISO(d));d.setDate(d.getDate()+1)}return out}
function orderDeadlineStats(b){const daily=(b?.orderDaily||[]).filter(r=>r.label_955_achieved===true||r.label_955_achieved===false);if(daily.length){const ok=daily.filter(r=>r.label_955_achieved===true).length,total=daily.length;return{ok,total,rate:total?ok/total:null,source:'daily'}}const m=b?.monthly||{},ok=Number(m.label_955_ok_days),total=Number(m.label_955_total_days);if(Number.isFinite(total)&&total>0)return{ok:Number.isFinite(ok)?ok:0,total,rate:(Number.isFinite(ok)?ok:0)/total,source:'legacy'};return{ok:0,total:0,rate:null,source:'none'}}
function setOrderSaveStatus(text,state=''){const el=$('orderAutoSaveStatus');if(!el)return;el.textContent=text;el.className=state==='ok'?'good':(state==='bad'?'bad':'muted')}
function scheduleOrderAutoSave(delay=1000){const m=currentBundle?.monthly||{};if(m.status==='confirmed')return;orderDirty=true;clearTimeout(orderAutoSaveTimer);setOrderSaveStatus('未保存');orderAutoSaveTimer=setTimeout(()=>saveOrderDaily(),delay)}
async function flushOrderAutoSave(){clearTimeout(orderAutoSaveTimer);if(orderDirty)return await saveOrderDaily();if(orderAutoSavePromise)return await orderAutoSavePromise;return true}
function renderOrderDaily(){const m=currentBundle?.monthly||{},locked=m.status==='confirmed',editor=$('orderDailyEditor');editor.classList.remove('hidden');const map=new Map((currentBundle.orderDaily||[]).map(r=>[r.work_date,r]));$('orderDailyBody').innerHTML=periodDates(currentBundle.start,currentBundle.end).map(date=>{const r=map.get(date),v=r?.label_955_achieved===true?'true':(r?.label_955_achieved===false?'false':''),orders=r?.order_count!=null?String(r.order_count):'';return `<tr><td>${date}</td><td><input class="order-count-input" data-date="${date}" type="number" min="0" step="1" inputmode="numeric" value="${orders}" placeholder="未入力" ${locked?'disabled':''}></td><td><select class="order-deadline-select" data-date="${date}" ${locked?'disabled':''}><option value="" ${v===''?'selected':''}>未入力</option><option value="true" ${v==='true'?'selected':''}>○ 達成</option><option value="false" ${v==='false'?'selected':''}>× 未達</option></select></td></tr>`}).join('');
 if(locked)return;
 document.querySelectorAll('.order-count-input').forEach(inp=>{inp.addEventListener('input',()=>scheduleOrderAutoSave(1000));inp.addEventListener('change',()=>scheduleOrderAutoSave(0))});
 document.querySelectorAll('.order-deadline-select').forEach(sel=>sel.addEventListener('change',()=>scheduleOrderAutoSave(0)));
 setOrderSaveStatus('自動保存');
}
async function saveOrderDaily(){if(orderAutoSavePromise){orderDirty=true;return orderAutoSavePromise}const m=currentBundle?.monthly||{};if(m.status==='confirmed')return true;const bundleYm=currentBundle.ym,bundleStart=currentBundle.start,bundleEnd=currentBundle.end,existing=new Map((currentBundle.orderDaily||[]).map(r=>[r.work_date,r])),selects=[...document.querySelectorAll('.order-deadline-select')],orderInputs=[...document.querySelectorAll('.order-count-input')],selectMap=new Map(selects.map(s=>[s.dataset.date,s])),orderMap=new Map(orderInputs.map(i=>[i.dataset.date,i]));clearTimeout(orderAutoSaveTimer);orderDirty=false;orderSaveFailed=false;setOrderSaveStatus('保存中…');$('orderDailyMessage').className='message';$('orderDailyMessage').textContent='';
 orderAutoSavePromise=(async()=>{try{const rows=[];for(const date of periodDates(bundleStart,bundleEnd)){const sel=selectMap.get(date),inp=orderMap.get(date),old=existing.get(date),status=sel?.value||'',raw=inp?.value?.trim()||'',orderCount=raw===''?null:Number(raw),achieved=status===''?null:status==='true';if(orderCount!=null&&(!Number.isFinite(orderCount)||orderCount<0||!Number.isInteger(orderCount)))throw new Error(date+' の受注件数は0以上の整数で入力してください。');if(old||orderCount!=null||achieved!=null)rows.push({owner_id:user.id,work_date:date,order_count:orderCount,label_955_achieved:achieved,note:old?.note||'受注課画面入力',updated_at:new Date().toISOString()})}
  if(rows.length)await rest('logistics_order_daily','on_conflict=owner_id%2Cwork_date',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(rows)});
  const evaluated=selects.filter(s=>s.value==='true'||s.value==='false'),ok=evaluated.filter(s=>s.value==='true').length,total=evaluated.length,enteredOrders=orderInputs.filter(i=>i.value.trim()!==''),orderTotal=enteredOrders.reduce((a,i)=>a+Number(i.value||0),0),monthlyUpdate={orders:enteredOrders.length?orderTotal:null,label_955_ok_days:ok,label_955_total_days:total,updated_at:new Date().toISOString()};
  await rest('logistics_cost_monthly',`owner_id=eq.${user.id}&month_ym=eq.${bundleYm}`,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(monthlyUpdate)});
  if(currentBundle?.ym===bundleYm){currentBundle.orderDaily=rows;currentBundle.monthly={...(currentBundle.monthly||{}),...monthlyUpdate};const c=metrics(currentBundle),deadline=orderDeadlineStats(currentBundle),pm=prevBundle?.monthly||{},ym=yearBundle?.monthly||{};$('kOrders').textContent=monthlyUpdate.orders==null?'—':fmt(monthlyUpdate.orders,1);$('cOrders').innerHTML='前月 '+diff(monthlyUpdate.orders,n(pm.orders))+'<br>前年 '+diff(monthlyUpdate.orders,n(ym.orders));$('mOrders').value=monthlyUpdate.orders==null?'':monthlyUpdate.orders;$('orderDeadlineOk').textContent=deadline.total?deadline.ok+'日':'—';$('orderDeadlineTotal').textContent=deadline.total?deadline.total+'日':'—';$('orderDeadlineRate').textContent=deadline.rate!=null?pct(deadline.rate):'—';$('orderDeadlineRate').classList.toggle('good',deadline.rate!=null&&deadline.rate>=0.9);$('orderDeadlineRate').classList.toggle('bad',deadline.rate!=null&&deadline.rate<0.9);$('orderHourlyRate').textContent=c.orderHourlyRate!=null?fmt(c.orderHourlyRate,1):'—';renderComparison()}
  const now=new Date(),stamp=String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0');setOrderSaveStatus('保存済み '+stamp,'ok');return true
 }catch(e){console.error(e);orderDirty=true;orderSaveFailed=true;setOrderSaveStatus('保存エラー','bad');$('orderDailyMessage').className='message bad';$('orderDailyMessage').textContent=e.message;return false}})();
 try{return await orderAutoSavePromise}finally{orderAutoSavePromise=null;if(orderDirty&&!orderSaveFailed)scheduleOrderAutoSave(0)}
}

function orderMinutes(td){const t=tdTotals(td);const byLabel={};for(const r of td||[]){byLabel[r.activity_label]=(byLabel[r.activity_label]||0)+(Number(r.work_minutes)||0)}return{
 am:(t.order_am||byLabel['AM受注処理']||0),
 z:(t.order_z||byLabel['Z受注処理']||0),
 pm:(t.order_pm||byLabel['PM受注処理']||0),
 evening:(t.order_evening||byLabel['夕方受注処理']||0),
 next:(t.order_next||byLabel['その他受注処理']||0)
}}
function metrics(b){const m=b?.monthly||{},ship=b?.shipping||[],tdRows=b?.td||[],td=tdTotals(tdRows);
 const shipments=ship.reduce((a,r)=>a+(Number(r.adopted_count)||0),0);
 const shipNet=ship.reduce((a,r)=>a+(Number(r.net_cost)||0),0);
 const shipPer=shipments?shipNet/shipments:null;
 const ppm=shipments&&m.complaint_count!=null?Number(m.complaint_count)/shipments*1000000:null;

 const gOrderPick=tdGroupMinutes(tdRows,['picking'],['オーダーピッキング（送り状ピッキング）','オーダーピッキング']);
 const gPass=tdGroupMinutes(tdRows,['pass_sort'],['パスソート']);
 const gTotalPick=tdGroupMinutes(tdRows,['total_picking'],['トータルピッキング（トータル回収作業）','トータルピッキング']);
 const gCheck=tdGroupMinutes(tdRows,['shipping_check'],['出荷検品（複数ピッキング）','出荷検品']);
 const gHandPack=tdGroupMinutes(tdRows,['hand_pack'],['手動梱包']);
 const gAutoPack=tdGroupMinutes(tdRows,['auto_pack'],['自動梱包機']);
 const gReceiving=tdGroupMinutes(tdRows,['receiving'],['入庫']);
 const gStockMove=tdGroupMinutes(tdRows,['stock_move'],['在庫移動']);
 const empOrderPickMin=gOrderPick.total,empPassMin=gPass.total,empTotalPickMin=gTotalPick.total,empCheckMin=gCheck.total;
 const empHandPackMin=gHandPack.total,empAutoPackMin=gAutoPack.total,empReceivingMin=gReceiving.total,empStockMoveMin=gStockMove.total;

 const ptOrderPickMin=sum(b?.pt,'picking_minutes');
 const ptTotalPickMin=sum(b?.pt,'total_picking_minutes');
 const ptPassMin=sum(b?.pt,'pass_sort_minutes');
 const ptSortingMin=sum(b?.pt,'sorting_minutes');
 const ptHandPackMin=sum(b?.pt,'hand_pack_minutes');
 const ptAutoPackMin=sum(b?.pt,'auto_pack_minutes');
 const ptStockMoveMin=sum(b?.pt,'stock_move_minutes');

 const empPickMin=empOrderPickMin+empPassMin+empTotalPickMin+empCheckMin;
 const empPackMin=empHandPackMin+empAutoPackMin;
 const ptPickMin=ptOrderPickMin+ptTotalPickMin+ptPassMin;
 const ptPackMin=ptHandPackMin+ptAutoPackMin;
 const timeeRows=b?.timee||[];
 const timeePick=timeeRows.length?sum(timeeRows,'picking_minutes'):(Number(m.timee_picking_hours)||0)*60;
 const timeePack=timeeRows.length?timeeRows.reduce((total,r)=>total+(r.paid_minutes==null?0:Math.max(0,Number(r.paid_minutes)-Number(r.picking_minutes))),0):(Number(m.timee_packing_hours)||0)*60;
 const pickHours=(empPickMin+ptPickMin+timeePick)/60,packHours=(empPackMin+ptPackMin+timeePack)/60,totalHours=pickHours+packHours+ptSortingMin/60;
 const pickingKpiHours=pickHours;
 const pickingHourlyRate=shipments&&pickingKpiHours?shipments/pickingKpiHours:null;
 let oplh=shipments&&totalHours?shipments/totalHours:null;
 if(m.origin==='legacy_spreadsheet'&&m.oplh_legacy!=null)oplh=Number(m.oplh_legacy);
 const ord=orderMinutes(tdRows);
 const orderTotalMinutes=ord.am+ord.z+ord.pm+ord.evening+ord.next;
 const orderTotalHours=orderTotalMinutes/60;
 const orderHourlyRate=(m.orders!=null&&orderTotalHours>0)?Number(m.orders)/orderTotalHours:null;
 return{shipments,shipNet,shipPer,ppm,pickHours,packHours,totalHours,oplh,pickingKpiHours,pickingHourlyRate,td,ord,orderTotalHours,orderHourlyRate,
   empPickHours:empPickMin/60,empPackHours:empPackMin/60,ptPickHours:ptPickMin/60,ptPackHours:ptPackMin/60,
   timeePickHours:timeePick/60,timeePackHours:timeePack/60,
   detail:{
     empOrderPick:empOrderPickMin/60,empPass:empPassMin/60,empTotalPick:empTotalPickMin/60,empCheck:empCheckMin/60,
     empHandPack:empHandPackMin/60,empAutoPack:empAutoPackMin/60,empReceiving:empReceivingMin/60,empStockMove:empStockMoveMin/60,
     logOrderPick:gOrderPick.logistics/60,helpOrderPick:gOrderPick.support/60,logPass:gPass.logistics/60,helpPass:gPass.support/60,
     logTotalPick:gTotalPick.logistics/60,helpTotalPick:gTotalPick.support/60,logCheck:gCheck.logistics/60,helpCheck:gCheck.support/60,
     logHandPack:gHandPack.logistics/60,helpHandPack:gHandPack.support/60,logAutoPack:gAutoPack.logistics/60,helpAutoPack:gAutoPack.support/60,
     logReceiving:gReceiving.logistics/60,helpReceiving:gReceiving.support/60,logStockMove:gStockMove.logistics/60,helpStockMove:gStockMove.support/60,
     ptOrderPick:ptOrderPickMin/60,ptPass:ptPassMin/60,ptTotalPick:ptTotalPickMin/60,ptSorting:ptSortingMin/60,
     ptHandPack:ptHandPackMin/60,ptAutoPack:ptAutoPackMin/60,ptStockMove:ptStockMoveMin/60
   },
   help:{
     pickHours:(gOrderPick.support+gPass.support+gTotalPick.support+gCheck.support)/60,
     packHours:(gHandPack.support+gAutoPack.support)/60,
     receivingHours:gReceiving.support/60,
     departments:tdDepartmentBreakdown(tdRows)
   }}
}

function diff(now,old,betterLow=false,percent=false){if(now==null||old==null||Number(old)===0)return '—';const delta=Number(now)-Number(old),rate=(Number(now)/Number(old)-1)*100;let cls='neutral';if(delta!==0)cls=((betterLow?delta<0:delta>0)?'good':'bad');return `<span class="${cls}">${delta>=0?'+':''}${percent?(delta*100).toFixed(1)+'pt':fmt(delta,1)} (${rate>=0?'+':''}${rate.toFixed(1)}%)</span>`}


function csvLine(line){const out=[];let cur='',quoted=false;for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'){if(quoted&&line[i+1]==='"'){cur+='"';i++}else quoted=!quoted}else if(ch===','&&!quoted){out.push(cur);cur=''}else cur+=ch}out.push(cur);return out}
function normalizeHeader(s){return String(s||'').replace(/^\uFEFF/,'').trim()}
function normalizeWorkerName(s){return String(s||'').normalize('NFKC').replace(/^[A-Za-z]*\d+[\s　]*/,'').replace(/[\s　]/g,'').trim()}
function normalizeDateCell(s){const raw=String(s||'').trim().split(/[ T]/)[0].replace(/\./g,'/').replace(/-/g,'/');const p=raw.split('/').map(Number);if(p.length!==3||!p[0]||!p[1]||!p[2])return null;return p[0]+'-'+String(p[1]).padStart(2,'0')+'-'+String(p[2]).padStart(2,'0')}
async function readShiftJisCsv(file){const buf=await file.arrayBuffer();return new TextDecoder('shift_jis',{fatal:true}).decode(buf)}
async function streamShiftJisLines(file,onLine,onProgress){
 const decoder=new TextDecoder('shift_jis',{fatal:true}),chunkSize=4*1024*1024;let offset=0,carry='';
 while(offset<file.size){
  const end=Math.min(file.size,offset+chunkSize),buf=await file.slice(offset,end).arrayBuffer();
  carry+=decoder.decode(buf,{stream:end<file.size});
  const lines=carry.split(/\r?\n/);carry=lines.pop()||'';
  for(const line of lines)if(line)onLine(line);
  offset=end;if(onProgress)onProgress(offset/file.size);
  await new Promise(r=>setTimeout(r,0));
 }
 carry+=decoder.decode();if(carry.trim())onLine(carry);
}
async function parseWmsFile(file,onProgress,monthYm){
 const[periodStart,periodEnd]=monthRange(monthYm),staff=await tdStaffMaps(),agg=new Map(),summary={},unmapped=new Map();
 let head=null,ix=null,sourceRows=0,periodRows=0,recognizedRows=0,outsideRows=0,unparsedRows=0;
 const inventoryRecords=[],timeeEvents=[],dateValues=[],pickingDetails=new Map();
 await streamShiftJisLines(file,line=>{
  if(!head){
   head=DailyImportPlan.headers(line);const find=n=>head.indexOf(n);
   ix={date:find('業務日付'),activity:find('作業区分'),qty:find('実績数'),code:find('作業者コード'),name:find('作業者名'),slip:find('伝票No'),line:find('伝票行No'),sku:find('商品コード')};
   const missing=Object.entries(ix).filter(([,v])=>v<0).map(([k])=>k);if(missing.length)throw new Error('WMS CSVの必要列が見つかりません: '+missing.join(', '));
   return
  }
  sourceRows++;const r=DailyImportPlan.csvRow(line,head.length);const date=DailyImportPlan.calendarDate(r[ix.date]);
  if(!date){unparsedRows++;return}
  if(date<periodStart||date>periodEnd){outsideRows++;return}
  dateValues.push(date);periodRows++;
  const rawActivity=String(r[ix.activity]||'').normalize('NFKC').trim(),map=WMS_ACTIVITY_MAP[rawActivity];
  if(rawActivity==='調整入庫'||rawActivity==='調整出庫')inventoryRecords.push({row:date+':'+(sourceRows+1),work_date:date,activity:rawActivity,source_filename:file.name,values:r});
  if(!map){if(rawActivity)unmapped.set(rawActivity,(unmapped.get(rawActivity)||0)+1);return}
  const workerCode=String(r[ix.code]||'').normalize('NFKC').trim().replace(/\.0$/,'');
  if(map.key==='picking'&&/^800\d{3}$/.test(workerCode)){const at=head.indexOf('登録日時');if(at<0)throw Error('タイミー時間抽出に必要な登録日時列がありません');timeeEvents.push({work_date:date,worker_code:workerCode,timestamp:r[at]})}
  const rawName=String(r[ix.name]||'').normalize('NFKC').trim();if(!workerCode&&!rawName)throw new Error('WMS CSVの作業者が空です');const workerName=rawName||'不明',normName=normalizeWorkerName(workerName),workerKey=workerCode||normName||workerName;
  if(!workerKey){unparsedRows++;return}
  const qtyText=String(r[ix.qty]??'').trim().replace(/,/g,'');if(!qtyText||!Number.isFinite(Number(qtyText)))throw new Error('WMS CSVの実績数が不正です');const qty=Number(qtyText),staffId=(workerCode&&staff.byCode.get(workerCode))||staff.byName.get(normName)||null;
  if(map.key==='picking'){const slip=String(r[ix.slip]||'').trim(),line=String(r[ix.line]||'').trim(),sku=String(r[ix.sku]||'').trim();if(slip&&sku){const key=JSON.stringify([date,slip,line,sku,workerCode,rawName]);const item=pickingDetails.get(key)||{work_date:date,slip_no:slip,line_no:line,sku,worker_code:workerCode,worker_name:rawName,action_count:0,quantity:0};item.action_count++;item.quantity+=qty;pickingDetails.set(key,item)}}
  const key=[date,workerKey,map.key].join('|'),x=agg.get(key)||{owner_id:user.id,work_date:date,staff_id:staffId,worker_key:workerKey,worker_code:workerCode||null,worker_name:workerName,activity_key:map.key,activity_label:map.label,action_count:0,quantity:0};
  x.action_count++;if(Number.isFinite(qty))x.quantity+=qty;if(!x.staff_id&&staffId)x.staff_id=staffId;agg.set(key,x);recognizedRows++;
  const s=summary[map.key]||(summary[map.key]={label:map.label,actions:0,quantity:0,aggregate_rows:0});s.actions++;if(Number.isFinite(qty))s.quantity+=qty;
 },onProgress);
 const rows=[...agg.values()].map(x=>({...x,quantity:Number((Number(x.quantity)||0).toFixed(3))}));
 for(const r of rows){const s=summary[r.activity_key]||(summary[r.activity_key]={label:r.activity_label,actions:0,quantity:0,aggregate_rows:0});s.aggregate_rows++}
 if(!rows.length)throw new Error(periodStart+'～'+periodEnd+' に取り込めるWMS作業履歴がありません。');
 return{dates:DailyImportPlan.planDates(dateValues,periodStart,periodEnd),fileName:file.name,fileSize:file.size,periodStart,periodEnd,sourceRows,periodRows,recognizedRows,outsideRows,unparsedRows,rows,summary,timeeHistory:TimeeHistory.build(timeeEvents).map(r=>({...r,source_filename:file.name})),inventoryHeaders:head,inventoryRecords,pickingDetails:[...pickingDetails.values()],unmapped:[...unmapped.entries()].map(([activity,count])=>({activity,count})).sort((a,b)=>b.count-a.count)}
}
function normalizeAutoLine(v){const s=String(v||'').normalize('NFKC').trim();if(/Auto0?1/i.test(s))return'Auto01';if(/Auto0?2/i.test(s))return'Auto02';if(/Hand0?1/i.test(s))return'Hand01';return null}
function parseAutoDateTime(v){
 const s=String(v||'').normalize('NFKC').trim();
 const m=s.match(/(20\d{2})[\/\-.](\d{1,2})[\/\-.](\d{1,2})[ T　]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);
 if(!m)return null;
 const d=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]),Number(m[4]),Number(m[5]),Number(m[6]||0),0);
 return Number.isNaN(d.getTime())?null:d
}
function parseAutoDate(v){const s=String(v||'').normalize('NFKC').trim(),m=s.match(/(20\d{2})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);return m?{y:Number(m[1]),m:Number(m[2]),d:Number(m[3])}:null}
function parseAutoTime(v){const s=String(v||'').normalize('NFKC').trim(),m=s.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);return m?{h:Number(m[1]),m:Number(m[2]),s:Number(m[3]||0)}:null}
function autoIsoDate(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function autoTimeText(d){return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')+':'+String(d.getSeconds()).padStart(2,'0')}
function autoLineSummary(daily){
 const count=(daily||[]).reduce((a,x)=>a+x.count,0),activeSeconds=(daily||[]).reduce((a,x)=>a+x.active_seconds,0);
 return{count,active_seconds:activeSeconds,active_hours:activeSeconds/3600,lap_seconds:count&&activeSeconds?activeSeconds/count:null,hourly_rate:activeSeconds?count/(activeSeconds/3600):null}
}
async function parseAutoPackingFile(file){
 const text=await readShiftJisCsv(file),lines=text.replace(/\r/g,'').split('\n').filter(x=>x.trim());
 if(lines.length<2)throw new Error('自動梱包機CSVにデータがありません。');
 const head=csvLine(lines[0]).map(normalizeHeader);
 const findHead=(tests)=>head.findIndex(h=>tests.some(re=>re.test(h)));
 const lineIx=findHead([/作業.*ライン/i,/ライン名/i,/^ライン$/i]);
 const dtIx=findHead([/スキャン.*日時/i,/作業.*日時/i,/作業開始日時/i,/日時/i]);
 const dateIx=findHead([/^作業日$/i,/^日付$/i,/作業.*日/i]);
 const timeIx=findHead([/^時刻$/i,/スキャン.*時刻/i,/作業.*時刻/i]);
 const [periodStart,periodEnd]=monthRange(currentBundle.ym),events=new Map();
 let sourceRows=0,recognizedRows=0,outsideRows=0,unparsedRows=0;
 for(let i=1;i<lines.length;i++){
  const r=csvLine(lines[i]);sourceRows++;
  let line=lineIx>=0?normalizeAutoLine(r[lineIx]):null;
  if(!line){for(const v of r){line=normalizeAutoLine(v);if(line)break}}
  if(!line){unparsedRows++;continue}
  let dt=dtIx>=0?parseAutoDateTime(r[dtIx]):null;
  if(!dt){for(const v of r){dt=parseAutoDateTime(v);if(dt)break}}
  if(!dt){
   let date=dateIx>=0?parseAutoDate(r[dateIx]):null,time=timeIx>=0?parseAutoTime(r[timeIx]):null;
   if(!date){for(const v of r){date=parseAutoDate(v);if(date)break}}
   if(!time){for(const v of r){time=parseAutoTime(v);if(time)break}}
   if(date&&time)dt=new Date(date.y,date.m-1,date.d,time.h,time.m,time.s,0)
  }
  if(!dt||Number.isNaN(dt.getTime())){unparsedRows++;continue}
  const date=autoIsoDate(dt);if(date<periodStart||date>periodEnd){outsideRows++;continue}
  recognizedRows++;const key=line+'|'+date,a=events.get(key)||[];a.push(dt);events.set(key,a)
 }
 if(!recognizedRows)throw new Error(periodStart+'～'+periodEnd+' にAuto01／Auto02／Hand01のスキャンデータを確認できませんでした。');
 const daily=[];
 for(const [key,arr] of events){
  const [line,date]=key.split('|');arr.sort((a,b)=>a-b);let activeSeconds=0;
  for(let i=1;i<arr.length;i++){const gap=(arr[i]-arr[i-1])/1000;if(gap>=0&&gap<900)activeSeconds+=gap}
  daily.push({line,date,start_time:autoTimeText(arr[0]),end_time:autoTimeText(arr[arr.length-1]),count:arr.length,active_seconds:Number(activeSeconds.toFixed(3)),active_minutes:Number((activeSeconds/60).toFixed(2)),lap_seconds:arr.length&&activeSeconds?Number((activeSeconds/arr.length).toFixed(4)):null})
 }
 daily.sort((a,b)=>a.date.localeCompare(b.date)||a.line.localeCompare(b.line));
 const summary={};for(const line of ['Auto01','Auto02','Hand01'])summary[line]=autoLineSummary(daily.filter(x=>x.line===line));
 if(!summary.Auto01.count&&!summary.Auto02.count)throw new Error('Auto01／Auto02の対象データがありません。');
 return{fileName:file.name,periodStart,periodEnd,sourceRows,recognizedRows,outsideRows,unparsedRows,daily,summary,detected:{headers:head,line_column:lineIx>=0?head[lineIx]:null,datetime_column:dtIx>=0?head[dtIx]:null,date_column:dateIx>=0?head[dateIx]:null,time_column:timeIx>=0?head[timeIx]:null}}
}
async function tdStaffMaps(){const rows=await rest('logistics_staff',`owner_id=eq.${user.id}&select=id,name`);const byCode=new Map(),byName=new Map();for(const r of rows||[]){const full=String(r.name||'').normalize('NFKC').trim(),m=full.match(/^([A-Za-z]*\d+)/);if(m)byCode.set(m[1],r.id);const nm=normalizeWorkerName(full);if(nm)byName.set(nm,r.id)}return{byCode,byName}}
async function parseTimeDesignerFile(file){
 const text=await readShiftJisCsv(file),lines=text.replace(/\r/g,'').split('\n').filter(x=>x.trim());
 if(lines.length<2)throw new Error('CSVにデータがありません。');
 const head=DailyImportPlan.headers(lines[0]),find=name=>head.indexOf(name);
 const ix={name:find('作業履歴_作業担当者'),dept:find('作業履歴_作業担当者_部署名'),emp:find('作業履歴_作業担当者_従業員番号'),start:find('作業履歴_作業開始日時'),min:find('作業履歴_作業時間(分)'),task:find('タスク_タスク名')};
 const missing=Object.entries(ix).filter(([k,v])=>['name','emp','start','min','task'].includes(k)&&v<0).map(([k])=>k);
 if(missing.length)throw new Error('必要な列が見つかりません: '+missing.join(', '));
 const [periodStart,periodEnd]=monthRange(currentBundle.ym),staff=await tdStaffMaps(),agg=new Map(),unmapped=new Map(),unmatchedStaff=new Set();
 let periodRows=0,mappedSourceRows=0,outsideRows=0;const dateValues=[];
 for(let i=1;i<lines.length;i++){
  const r=DailyImportPlan.csvRow(lines[i],head.length);dateValues.push(r[ix.start]);const date=normalizeDateCell(r[ix.start]);if(!date)continue;
  if(date<periodStart||date>periodEnd){outsideRows++;continue}
  periodRows++;
  const task=String(r[ix.task]||'').trim(),map=TD_ACTIVITY_MAP[task];
  const minuteText=String(r[ix.min]??'').trim().replace(/,/g,'');if(!minuteText||!Number.isFinite(Number(minuteText))||Number(minuteText)<0)throw new Error('TimeDesigner CSVの作業時間が不正です');const mins=Number(minuteText);
  if(!map){if(task){const x=unmapped.get(task)||{count:0,minutes:0};x.count++;x.minutes+=mins;unmapped.set(task,x)}continue}
  const employeeNo=(String(r[ix.emp]||'').normalize('NFKC').trim().replace(/\.0$/,'')||null);
  const sourceDepartment=ix.dept>=0?(String(r[ix.dept]||'').normalize('NFKC').trim()||null):null;
  const workerName=normalizeWorkerName(r[ix.name])||String(r[ix.name]||'').trim()||'不明';
  const workerKey=employeeNo||workerName;
  const staffId=(employeeNo&&staff.byCode.get(employeeNo))||staff.byName.get(workerName)||null;
  if(!staffId&&sourceDepartment==='物流部')unmatchedStaff.add((employeeNo?employeeNo+' ':'')+workerName);
  const key=[date,workerKey,map.key].join('|'),x=agg.get(key)||{owner_id:user.id,work_date:date,staff_id:staffId,worker_key:workerKey,employee_no:employeeNo,worker_name:workerName,source_department:sourceDepartment,activity_key:map.key,activity_label:map.label,event_count:0,work_minutes:0};
  x.event_count++;x.work_minutes+=mins;if(!x.staff_id&&staffId)x.staff_id=staffId;agg.set(key,x);mappedSourceRows++;
 }
 const rows=[...agg.values()].map(x=>({...x,work_minutes:Number(x.work_minutes.toFixed(4))}));
 if(!rows.length)throw new Error(`${periodStart}～${periodEnd} に自動振分できるデータがありません。`);
 return{dates:DailyImportPlan.planDates(dateValues,periodStart,periodEnd),fileName:file.name,periodStart,periodEnd,periodRows,mappedSourceRows,outsideRows,rows,unmapped:[...unmapped.entries()].map(([task,v])=>({task,...v})),unmatchedStaff:[...unmatchedStaff].sort()};
}
async function replaceCostImportBatchForMonth(monthYm,source,payload){
 await rest('logistics_cost_import_batches',`owner_id=eq.${user.id}&month_ym=eq.${monthYm}&source=eq.${source}`,{method:'DELETE',headers:{Prefer:'return=minimal'}});
 await rest('logistics_cost_import_batches','',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({...payload,month_ym:monthYm,source})});
}
async function replaceCostImportBatch(source,payload){return replaceCostImportBatchForMonth(currentBundle.ym,source,payload)}
async function restAll(table,params,pageSize=1000){
 const out=[];for(let from=0;;from+=pageSize){
  const rows=await rest(table,params,{headers:{Range:from+'-'+(from+pageSize-1)}});
  out.push(...(rows||[]));if(!rows||rows.length<pageSize)break
 }return out
}
async function deleteRowsByIds(table,ids){
 for(let i=0;i<ids.length;i+=150){
  const chunk=ids.slice(i,i+150);if(!chunk.length)continue;
  await rest(table,'id=in.('+chunk.join(',')+')',{method:'DELETE',headers:{Prefer:'return=minimal'}})
 }
}
async function importTimeDesigner(){
 const m=currentBundle?.monthly||{};if(m.status==='confirmed'){$('tdImportMessage').className='message bad';$('tdImportMessage').dataset.importStatus='error';$('tdImportMessage').textContent='確定済み月には取り込めません。ロック解除後に再度お試しください。';return}
 const file=$('tdImportFile').files?.[0];if(!file){$('tdImportMessage').className='message bad';$('tdImportMessage').dataset.importStatus='error';$('tdImportMessage').textContent='CSVを選択してください。';return}
 const btn=$('tdImportBtn');let saving=false;btn.disabled=true;$('tdImportMessage').dataset.importStatus='validating';delete $('tdImportMessage').dataset.importDates;$('tdImportMessage').className='message';$('tdImportMessage').textContent='CSVを確認しています…';
 try{
  const parsed=await parseTimeDesignerFile(file);tdLastPreview=parsed;
  if(!confirm(`TimeDesigner：対象日 ${parsed.dates.join('、')}\n対象明細 ${parsed.periodRows.toLocaleString()} 行\n\n対象日の全作業を含むCSVであることを確認してください。対象日だけを置き換えます。\n\n取り込みますか？`)){$('tdImportMessage').dataset.importStatus='cancelled';$('tdImportMessage').textContent='取込を中止しました。';return;}
  $('tdImportMessage').textContent='DBへ保存しています…';$('tdImportMessage').dataset.importStatus='saving';saving=true;
  await rest('rpc/cost_replace_csv_dates','',{method:'POST',body:JSON.stringify({p_source:'timedesigner',p_month:currentBundle.ym,p_dates:parsed.dates,p_payload:{filename:parsed.fileName,source_rows:parsed.mappedSourceRows,rows:parsed.rows,metadata:{period_rows:parsed.periodRows,outside_rows:parsed.outsideRows,unmapped_tasks:parsed.unmapped,unmatched_staff:parsed.unmatchedStaff}}})});
  saving=false;const rows=parsed.rows;
  $('tdImportMessage').dataset.importStatus='success';$('tdImportMessage').dataset.importDates=parsed.dates.join(',');$('tdImportMessage').className='message ok';$('tdImportMessage').textContent=`取込完了：${parsed.dates.join('、')} / ${parsed.mappedSourceRows.toLocaleString()}行 → ${rows.length.toLocaleString()}集計行`;
  await loadAll()
 }catch(e){console.error(e);$('tdImportMessage').className='message bad';$('tdImportMessage').dataset.importStatus=saving?'unknown':'error';$('tdImportMessage').textContent=saving?'保存結果を確認できません。再読込して取込履歴を確認してください。':e.message}
 finally{btn.disabled=false}
}

function wmsSupplementWorkerFromName(fileName,rows){
 const clean=String(fileName||'').normalize('NFKC').replace(/\.(xlsx|xlsm)$/i,'').trim();
 const m=clean.match(/^([A-Za-z]*\d+)[\s　]+(.+)$/);
 let code=m?m[1]:null,name=m?m[2].trim():null;
 if(!code||!name){
  const text=(rows||[]).flat().filter(v=>v!=null).map(v=>String(v)).join('\n').normalize('NFKC');
  const fm=text.match(/\[作業者名\][^\n]*?が\s*([^\n]+?)\s*である/);if(!name&&fm)name=fm[1].trim()
 }
 return{code:code?String(code).trim():null,name:name||'不明'}
}
function wmsSupplementYear(rows){
 const text=(rows||[]).flat().filter(v=>v!=null).map(v=>String(v)).join('\n').normalize('NFKC');
 const m=text.match(/\[年\][^\n]*?(20\d{2})/);if(m)return Number(m[1]);
 const y=Number(String(currentBundle?.ym||'').slice(0,4));return y||new Date().getFullYear()
}
function parseWmsSupplementWorkbook(fileName,buffer){
 if(typeof XLSX==='undefined')throw new Error('Excel読込ライブラリを読み込めませんでした。再読み込みしてください。');
 const wb=XLSX.read(buffer,{type:'array'}),sheet=wb.Sheets[wb.SheetNames[0]];
 if(!sheet)throw new Error(fileName+'：シートがありません。');
 const rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null});
 if(rows.length<3)throw new Error(fileName+'：月次表を読み取れません。');
 const worker=wmsSupplementWorkerFromName(fileName,rows),year=wmsSupplementYear(rows),head=rows[0]||[],months=[];
 for(let c=1;c<head.length;c++){
  const mm=String(head[c]||'').normalize('NFKC').match(/^(\d{1,2})月度$/);
  if(mm){const m=Number(mm[1]);months.push({col:c,ym:year+'-'+String(m).padStart(2,'0')})}
 }
 if(!worker.code)throw new Error(fileName+'：ファイル名から作業者コードを取得できません。');
 if(!months.length)throw new Error(fileName+'：3月度などの月度列が見つかりません。');
 const candidates=[];
 for(let r=1;r<rows.length;r++){
  const raw=String(rows[r]?.[0]||'').normalize('NFKC').trim();if(!raw||raw==='Total'||raw==='作業区分')continue;
  const map=WMS_ACTIVITY_MAP[raw];if(!map)continue;
  for(const m of months){
   const v=rows[r]?.[m.col],count=v==null||v===''?0:Number(String(v).replace(/,/g,''));
   if(!Number.isFinite(count)||count<0)continue;
   candidates.push({worker_code:worker.code,worker_name:worker.name,month_ym:m.ym,activity_key:map.key,activity_label:map.label,action_count:Math.round(count)})
  }
 }
 return{fileName,worker,candidates}
}
async function expandWmsSupplementFiles(files){
 const out=[];
 for(const file of files){
  const lower=String(file.name||'').toLowerCase(),buf=await file.arrayBuffer();
  if(lower.endsWith('.zip')){
   if(typeof JSZip==='undefined')throw new Error('ZIP読込ライブラリを読み込めませんでした。再読み込みしてください。');
   const zip=await JSZip.loadAsync(buf),entries=Object.values(zip.files).filter(x=>!x.dir&&/\.xlsx$/i.test(x.name));
   for(const e of entries)out.push({name:e.name.split('/').pop(),buffer:await e.async('arraybuffer')})
  }else if(lower.endsWith('.xlsx'))out.push({name:file.name,buffer:buf})
 }
 if(!out.length)throw new Error('ZIP内または選択ファイルにExcel（.xlsx）がありません。');
 return out
}
async function pruneWmsSupplementsForPeriod(periodStart,periodEnd){
 const rows=await restAll('oplh_wms_daily',`owner_id=eq.${user.id}&work_date=gte.${periodStart}&work_date=lte.${periodEnd}&select=id,work_date,worker_key,worker_code,activity_key`);
 const daily=new Set(),supp=[];
 for(const r of rows||[]){
  const ym=companyYmFromDate(r.work_date),key=[ym,r.worker_code||'',r.activity_key].join('|');
  if(String(r.worker_key||'').startsWith('BI_SUPPLEMENT:'))supp.push({...r,_key:key});else daily.add(key)
 }
 const ids=supp.filter(r=>daily.has(r._key)).map(r=>r.id);if(ids.length)await deleteRowsByIds('oplh_wms_daily',ids);
 return ids.length
}
async function importWmsSupplement(){
 const m=currentBundle?.monthly||{};if(m.status==='confirmed'){alert('確定済み月を選択中です。補完取込は運用中月を選択して実行してください。');return}
 const files=[...($('wmsSupplementImportFile').files||[])];if(!files.length){$('wmsSupplementImportMessage').className='message bad';$('wmsSupplementImportMessage').textContent='WMS月次補完のExcelまたはZIPを選択してください。';return}
 const btn=$('wmsSupplementImportBtn');btn.disabled=true;$('wmsSupplementImportMessage').className='message';$('wmsSupplementImportMessage').textContent='月次補完ファイルを確認しています…';
 try{
  const entries=await expandWmsSupplementFiles(files),parsed=[];
  for(const e of entries)parsed.push(parseWmsSupplementWorkbook(e.name,e.buffer));
  const staff=await tdStaffMaps(),all=parsed.flatMap(x=>x.candidates),months=[...new Set(all.map(x=>x.month_ym))].sort(),codes=[...new Set(all.map(x=>x.worker_code))];
  if(!all.length)throw new Error('補完できるWMS月次数値がありません。');
  const minYm=months[0],maxYm=months[months.length-1],[minStart]=monthRange(minYm),[,maxEnd]=monthRange(maxYm);
  const monthRows=await rest('logistics_cost_monthly',`owner_id=eq.${user.id}&month_ym=gte.${minYm}&month_ym=lte.${maxYm}&select=month_ym,status`).catch(()=>[]);
  const locked=new Set((monthRows||[]).filter(x=>x.status==='confirmed').map(x=>x.month_ym));
  const existing=await restAll('oplh_wms_daily',`owner_id=eq.${user.id}&work_date=gte.${minStart}&work_date=lte.${maxEnd}&worker_code=in.(${codes.join(',')})&select=id,work_date,worker_key,worker_code,activity_key`);
  const daily=new Set(),suppByKey=new Map();
  for(const r of existing||[]){
   const ym=companyYmFromDate(r.work_date),key=[ym,r.worker_code||'',r.activity_key].join('|');
   if(String(r.worker_key||'').startsWith('BI_SUPPLEMENT:'))suppByKey.set(key,r);else daily.add(key)
  }
  const rows=[],deleteIds=[],unmatched=new Set(),perMonth=new Map();let skippedDaily=0,skippedLocked=0,zeroed=0;
  for(const x of all){
   const key=[x.month_ym,x.worker_code,x.activity_key].join('|'),stat=perMonth.get(x.month_ym)||{source:0,adopted:0,daily:0,locked:0,zero:0};stat.source++;perMonth.set(x.month_ym,stat);
   const staffId=staff.byCode.get(x.worker_code);
   if(!staffId){unmatched.add(x.worker_code+' '+x.worker_name);continue}
   if(locked.has(x.month_ym)){skippedLocked++;stat.locked++;continue}
   if(daily.has(key)){skippedDaily++;stat.daily++;if(suppByKey.get(key)?.id)deleteIds.push(suppByKey.get(key).id);continue}
   if(!x.action_count){zeroed++;stat.zero++;if(suppByKey.get(key)?.id)deleteIds.push(suppByKey.get(key).id);continue}
   rows.push({owner_id:user.id,work_date:monthRange(x.month_ym)[1],staff_id:staffId,worker_key:'BI_SUPPLEMENT:'+x.worker_code,worker_code:x.worker_code,worker_name:x.worker_name,activity_key:x.activity_key,activity_label:x.activity_label,action_count:x.action_count,quantity:0,batch_id:null,updated_at:new Date().toISOString()});stat.adopted++
  }
  if(deleteIds.length)await deleteRowsByIds('oplh_wms_daily',[...new Set(deleteIds)]);
  for(let i=0;i<rows.length;i+=300){
   $('wmsSupplementImportMessage').textContent='DBへ保存しています… '+Math.min(i+300,rows.length).toLocaleString()+' / '+rows.length.toLocaleString()+'件';
   await rest('oplh_wms_daily','on_conflict=owner_id%2Cwork_date%2Cworker_key%2Cactivity_key',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(rows.slice(i,i+300))})
  }
  const pruned=await pruneWmsSupplementsForPeriod(minStart,maxEnd);
  const sourceName=files.map(f=>f.name).join(' + ');
  for(const [ym,s] of perMonth){
   if(locked.has(ym))continue;
   const [ps,pe]=monthRange(ym);
   await replaceCostImportBatchForMonth(ym,'wms_monthly_supplement',{owner_id:user.id,source_filename:sourceName,source_rows:s.source,period_start:ps,period_end:pe,metadata:{excel_files:entries.length,adopted_rows:s.adopted,skipped_daily_rows:s.daily,zero_rows:s.zero,unmatched_staff:[...unmatched],priority_rule:'WMS日次 > WMS月次補完',storage_rule:'日次が無い月度×作業者×作業区分のみ作業回数を補完。実績数は0'}})
  }
  $('wmsSupplementImportMessage').className='message ok';$('wmsSupplementImportMessage').textContent='取込完了：Excel '+entries.length+'件 / 補完 '+rows.length+'件 / 日次優先で除外 '+skippedDaily+'件'+(skippedLocked?' / 確定済み月を除外 '+skippedLocked+'件':'');
  $('wmsSupplementImportSummary').innerHTML=[
   '<div class="source-row"><div><strong>優先ルール</strong><small>WMS日次がある区分は月次補完を使用しません。</small></div><span class="badge auto">日次優先</span></div>',
   '<div class="source-row"><div><strong>対象作業者</strong><small>'+codes.length+'名 / Excel '+entries.length+'件</small></div><span class="badge auto">'+rows.length+'補完</span></div>',
   '<div class="source-row"><div><strong>マスタ未一致</strong><small>'+([...unmatched].length?[...unmatched].map(esc).join(' / '):'なし')+'</small></div><span class="badge '+(unmatched.size?'missing':'auto')+'">'+unmatched.size+'名</span></div>',
   '<div class="source-row"><div><strong>重複除去</strong><small>日次との競合補完 '+pruned+'件を削除</small></div><span class="badge auto">自動</span></div>'
  ].join('');
  await loadAll()
 }catch(e){console.error(e);$('wmsSupplementImportMessage').className='message bad';$('wmsSupplementImportMessage').textContent=e.message}
 finally{btn.disabled=false}
}
async function importWms(){
 const file=$('wmsImportFile').files?.[0],msg=$('wmsImportMessage'),btn=$('wmsImportBtn');
 if(!file){msg.className='message bad';msg.dataset.importStatus='error';msg.textContent='WMS作業履歴CSVを選択してください。';return}
 btn.disabled=true;let saving=false;
 msg.dataset.importStatus='validating';delete msg.dataset.importDates;msg.className='message';msg.textContent='CSVの日付を確認しています…';
 try{
  let head=null,dateColumn=-1;const months=new Set();
  await streamShiftJisLines(file,line=>{
   if(!head){head=DailyImportPlan.headers(line);dateColumn=head.indexOf('業務日付');if(dateColumn<0)throw Error('業務日付列がありません');return}
   const row=DailyImportPlan.csvRow(line,head.length),date=DailyImportPlan.calendarDate(row[dateColumn]);months.add(companyYmFromDate(date));
  });
  if(!months.size)throw Error('CSVに明細がありません。');
  const imports=[];
  for(const month of [...months].sort()){
   msg.textContent=month+'月度を集計しています…';
   const p=await parseWmsFile(file,null,month);
   imports.push({month,dates:p.dates,payload:{filename:p.fileName,source_rows:p.recognizedRows,inventory_source_rows:p.periodRows,inventory_period_rows:p.periodRows,rows:p.rows,timee:p.timeeHistory,inventory_headers:p.inventoryHeaders,inventory_records:p.inventoryRecords,picking_details:p.pickingDetails,metadata:{file_size_bytes:p.fileSize,period_rows:p.periodRows,outside_rows:0,unparsed_rows:p.unparsedRows,activities:p.summary,unmapped_activities:p.unmapped}}});
  }
  const dates=imports.flatMap(x=>x.dates);
  if(!confirm('WMS対象月度：'+imports.map(x=>x.month).join('、')+'\n対象業務日：'+dates.join('、')+'\n\n対象日の全作業を含むCSVであることを確認してください。対象日のデータを更新します。')){msg.dataset.importStatus='cancelled';msg.textContent='取込を中止しました。';return}
  msg.textContent='DBへ保存しています…';msg.dataset.importStatus='saving';saving=true;
  await rest('rpc/cost_replace_wms_months','',{method:'POST',body:JSON.stringify({p_imports:imports})});
  saving=false;msg.dataset.importStatus='success';msg.dataset.importDates=dates.join(',');msg.className='message ok';
  msg.textContent='取込完了：'+imports.map(x=>x.month+'月度 '+x.payload.source_rows.toLocaleString()+'行').join(' / ')+'　対象日 '+dates.join('、');
  await loadAll();
 }catch(e){console.error(e);msg.className='message bad';msg.dataset.importStatus=saving?'unknown':'error';msg.textContent=saving?'保存結果を確認できません。再読込して取込履歴を確認してください。':e.message}
 finally{btn.disabled=false}
}
async function importAutoPacking(){
 const m=currentBundle?.monthly||{};if(m.status==='confirmed'){alert('確定済み月には取り込めません。ロック解除後に再度お試しください。');return}
 const file=$('autoPackImportFile').files?.[0];if(!file){$('autoPackImportMessage').className='message bad';$('autoPackImportMessage').textContent='自動梱包機CSVを選択してください。';return}
 const btn=$('autoPackImportBtn');btn.disabled=true;$('autoPackImportMessage').className='message';$('autoPackImportMessage').textContent='CSVを集計しています…';
 try{
  const parsed=await parseAutoPackingFile(file),existing=(currentBundle.imports||[]).find(x=>x.source==='auto_packing');
  if(existing&&!confirm(currentBundle.ym+'月度には自動梱包機データが既にあります。\nCSVに含まれる日付のみ置き換えますか？')){$('wmsImportMessage').dataset.importStatus='cancelled';$('wmsImportMessage').textContent='取込を中止しました。';return;}
  const a1=parsed.summary.Auto01,a2=parsed.summary.Auto02,body={auto1_lap_seconds:a1.lap_seconds,auto1_count:a1.count,auto2_lap_seconds:a2.lap_seconds,auto2_count:a2.count,updated_at:new Date().toISOString()};
  await rest('logistics_cost_monthly',`owner_id=eq.${user.id}&month_ym=eq.${currentBundle.ym}`,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(body)});
  await replaceCostImportBatch('auto_packing',{owner_id:user.id,month_ym:currentBundle.ym,source:'auto_packing',source_filename:parsed.fileName,source_rows:parsed.recognizedRows,period_start:parsed.periodStart,period_end:parsed.periodEnd,metadata:{idle_threshold_minutes:15,rule:'同一日・同一ラインで時刻順に並べ、前回スキャンから15分以上空いた区間を休止として除外',summary:parsed.summary,daily:parsed.daily,detected:parsed.detected,outside_rows:parsed.outsideRows,unparsed_rows:parsed.unparsedRows,replace_rule:'同月度の自動梱包機データを置換。同一ファイル再取込は二重計上しない'}});
  $('autoPackImportMessage').className='message ok';$('autoPackImportMessage').textContent='取込完了：Auto01 '+fmt(a1.count)+'件 / '+hours(a1.active_hours)+'、Auto02 '+fmt(a2.count)+'件 / '+hours(a2.active_hours);
  await loadAll()
 }catch(e){console.error(e);$('autoPackImportMessage').className='message bad';$('autoPackImportMessage').textContent=e.message}
 finally{btn.disabled=false}
}

const IMPORT_UNDO_LABELS={
 timedesigner:'TimeDesigner',
 wms:'WMS 日次作業履歴',
 wms_monthly_supplement:'WMS 月次補完',
 auto_packing:'自動梱包機',
 sagawa:'佐川急便',
 yamato:'ヤマト運輸',
 japanpost:'日本郵便'
};
const IMPORT_UNDO_SOURCES=new Set(Object.keys(IMPORT_UNDO_LABELS));
function importUndoDate(v){
 if(!v)return'—';
 const d=new Date(v);return Number.isNaN(d.getTime())?String(v):d.toLocaleString('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
}
function renderImportUndo(){
 const locked=currentBundle?.monthly?.status==='confirmed',rows=(currentBundle?.imports||[]).filter(x=>IMPORT_UNDO_SOURCES.has(x.source));
 $('importUndoLockedNotice').classList.toggle('hidden',!locked);
 $('importUndoLockedNotice').textContent=locked?'確定済み月は取り消せません。月度ロックを解除してから操作してください。':'';
 $('importUndoBody').innerHTML=rows.length?rows.map(x=>`
  <tr>
   <td><b>${esc(IMPORT_UNDO_LABELS[x.source]||x.source)}</b></td>
   <td>${esc(x.source_filename||'—')}</td>
   <td>${esc(Array.isArray(x.metadata?.dates)?x.metadata.dates.join('、'):(x.period_start||'—')+' ～ '+(x.period_end||'—'))}</td>
   <td>${esc(importUndoDate(x.imported_at))}</td>
   <td><button type="button" class="ghost" data-undo-source="${esc(x.source)}" ${locked||x.metadata?.scope==='csv_dates'?'disabled title="日付単位の取消は準備中"':''}>取込を取り消す</button></td>
  </tr>`).join(''):'<tr><td colspan="5">この月度に取り消せるファイル取込はありません。</td></tr>';
}
async function deleteImportBatchHistory(item){
 if(item?.id){
  await rest('logistics_cost_import_batches',`owner_id=eq.${user.id}&id=eq.${item.id}`,{method:'DELETE',headers:{Prefer:'return=minimal'}});
 }else{
  await rest('logistics_cost_import_batches',`owner_id=eq.${user.id}&month_ym=eq.${currentBundle.ym}&source=eq.${item.source}`,{method:'DELETE',headers:{Prefer:'return=minimal'}});
 }
}
async function matchingOplhBatchIds(source,item){
 const rows=await rest('oplh_import_batches',`owner_id=eq.${user.id}&source=eq.${source}&period_start=eq.${item.period_start}&period_end=eq.${item.period_end}&select=id`).catch(()=>[]);
 return(rows||[]).map(x=>x.id).filter(Boolean)
}
async function undoImportedSource(source){
 const item=(currentBundle?.imports||[]).find(x=>x.source===source);
 if(!item)return;
 if(item.metadata?.scope==='csv_dates'){alert('日付単位の取込取消は準備中です。');return;}
 if(currentBundle?.monthly?.status==='confirmed'){alert('確定済み月は取り消せません。ロック解除後に操作してください。');return}
 const label=IMPORT_UNDO_LABELS[source]||source,file=item.source_filename||'—';
 const extra=source==='wms'?'\n※WMS月次補完は自動復元されません。必要な場合は補完ファイルを再取込してください。':'';
 if(!confirm(`${currentBundle.ym}月度の「${label}」取込を取り消します。\nファイル：${file}\n\nこの月度の対象データを削除して未取込状態に戻します。元に戻せません。${extra}\n\n実行しますか？`))return;
 $('importUndoMessage').className='message';$('importUndoMessage').textContent=label+' の取込を取り消しています…';
 try{
  if(source==='timedesigner'){
   const ids=await matchingOplhBatchIds('timedesigner',item);
   if(!ids.length)throw new Error('このTimeDesigner取込は旧形式のため、安全に特定できません。再取込で置き換えるか、個別対応が必要です。');
   await rest('oplh_timedesigner_daily',`owner_id=eq.${user.id}&batch_id=in.(${ids.join(',')})`,{method:'DELETE',headers:{Prefer:'return=minimal'}});
   await rest('oplh_import_batches',`owner_id=eq.${user.id}&id=in.(${ids.join(',')})`,{method:'DELETE',headers:{Prefer:'return=minimal'}});
  }else if(source==='wms'){
   const ids=await matchingOplhBatchIds('wms',item);
   if(!ids.length)throw new Error('このWMS取込は旧形式のため、安全に特定できません。再取込で置き換えるか、個別対応が必要です。');
   await rest('oplh_wms_daily',`owner_id=eq.${user.id}&batch_id=in.(${ids.join(',')})`,{method:'DELETE',headers:{Prefer:'return=minimal'}});
   await rest('oplh_import_batches',`owner_id=eq.${user.id}&id=in.(${ids.join(',')})`,{method:'DELETE',headers:{Prefer:'return=minimal'}});
   await rest('inventory_wms_sources',`owner_id=eq.${user.id}&month_ym=eq.${currentBundle.ym}`,{method:'DELETE',headers:{Prefer:'return=minimal'}}).catch(()=>{});
   await rest('logistics_timee_wms_history',`owner_id=eq.${user.id}&work_date=gte.${item.period_start}&work_date=lte.${item.period_end}`,{method:'PATCH',body:JSON.stringify({is_active:false})});
  }else if(source==='wms_monthly_supplement'){
   const rows=await restAll('oplh_wms_daily',`owner_id=eq.${user.id}&work_date=gte.${item.period_start}&work_date=lte.${item.period_end}&select=id,worker_key`);
   const ids=(rows||[]).filter(x=>String(x.worker_key||'').startsWith('BI_SUPPLEMENT:')).map(x=>x.id);
   if(ids.length)await deleteRowsByIds('oplh_wms_daily',ids);
  }else if(source==='auto_packing'){
   await rest('logistics_cost_monthly',`owner_id=eq.${user.id}&month_ym=eq.${currentBundle.ym}`,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({auto1_lap_seconds:null,auto1_count:null,auto2_lap_seconds:null,auto2_count:null,updated_at:new Date().toISOString()})});
  }else if(['sagawa','yamato','japanpost'].includes(source)){
   await rest('logistics_shipping_monthly',`owner_id=eq.${user.id}&month_ym=eq.${currentBundle.ym}&carrier=eq.${source}`,{method:'DELETE',headers:{Prefer:'return=minimal'}});
  }else throw new Error('この取込種別は取り消し対象外です。');
  await deleteImportBatchHistory(item);
  $('importUndoMessage').className='message ok';$('importUndoMessage').textContent=label+' の取込を取り消しました。';
  await loadAll()
 }catch(e){
  console.error(e);$('importUndoMessage').className='message bad';$('importUndoMessage').textContent='取消に失敗しました: '+e.message
 }
}
function renderTDImport(){
 const m=currentBundle?.monthly||{},locked=m.status==='confirmed';
 $('tdImportBtn').disabled=locked;$('tdImportFile').disabled=locked;$('tdLockedNotice').classList.toggle('hidden',!locked);
 $('tdLockedNotice').textContent=locked?'確定済み月のTimeDesignerデータは変更できません。ロック解除後に修正できます。':'';
 $('wmsImportBtn').disabled=false;$('wmsImportFile').disabled=false;$('wmsLockedNotice').classList.add('hidden');
 $('wmsLockedNotice').textContent=locked?'確定済み月のWMS作業履歴は変更できません。ロック解除後に修正できます。':'';
 $('wmsSupplementImportBtn').disabled=locked;$('wmsSupplementImportFile').disabled=locked;$('wmsSupplementLockedNotice').classList.toggle('hidden',!locked);
 $('wmsSupplementLockedNotice').textContent=locked?'確定済み月を選択中です。運用中月へ移動して補完ファイルを取り込んでください。':'';
 $('autoPackImportBtn').disabled=locked;$('autoPackImportFile').disabled=locked;$('autoPackLockedNotice').classList.toggle('hidden',!locked);
 $('autoPackLockedNotice').textContent=locked?'確定済み月の自動梱包機データは変更できません。ロック解除後に修正できます。':'';
 const latest=(currentBundle.imports||[]).find(x=>x.source==='timedesigner'),totals={};
 for(const r of currentBundle.td||[]){const key=r.activity_key||r.activity_label||'other',x=totals[key]||{minutes:0,count:0};x.minutes+=Number(r.work_minutes)||0;x.count+=Number(r.event_count)||0;totals[key]=x}
 $('tdImportBody').innerHTML=TD_ACTIVITY_ORDER.filter(k=>totals[k]).map(k=>`<tr><td>${TD_ACTIVITY_LABELS[k]||k}</td><td>${hours(totals[k].minutes/60)}</td><td>${fmt(totals[k].count)}</td></tr>`).join('')||'<tr><td colspan="3">対象データはありません。</td></tr>';
 const meta=latest?.metadata||{},unmapped=meta.unmapped_tasks||[],unmatched=meta.unmatched_staff||[];
 const deptTotals={};for(const r of currentBundle.td||[]){const dept=tdDepartment(r);deptTotals[dept]=(deptTotals[dept]||0)+(Number(r.work_minutes)||0)}
 const deptText=Object.entries(deptTotals).sort((a,b)=>b[1]-a[1]).map(([dept,min])=>esc(dept)+' '+hours(min/60)).join(' / ')||'—';
 $('tdImportSummary').innerHTML=[
  `<div class="source-row"><div><strong>最新ファイル</strong><small>${latest?.source_filename?esc(latest.source_filename):'—'}</small></div><span class="badge ${currentBundle.td.length?'auto':'missing'}">${currentBundle.td.length?'取込済':'未取込'}</span></div>`,
  `<div class="source-row"><div><strong>部署別</strong><small>${deptText}</small></div><span class="badge auto">部署分離</span></div>`,
  `<div class="source-row"><div><strong>未振分タスク</strong><small>${unmapped.length?unmapped.map(x=>esc(x.task)+' ('+x.count+'件)').join(' / '):'なし'}</small></div><span class="badge ${unmapped.length?'missing':'auto'}">${unmapped.length}件</span></div>`,
  `<div class="source-row"><div><strong>物流部でマスタ未一致</strong><small>${unmatched.length?unmatched.map(esc).join(' / '):'なし'}</small></div><span class="badge ${unmatched.length?'missing':'auto'}">${unmatched.length}名</span></div>`
 ].join('');
 const wmsImport=(currentBundle.imports||[]).find(x=>x.source==='wms'),wm=wmsImport?.metadata||{},wActs=wm.activities||{};
 $('wmsImportBody').innerHTML=WMS_ACTIVITY_ORDER.map(k=>{const x=wActs[k];return x?`<tr><td>${esc(x.label||WMS_ACTIVITY_LABELS[k]||k)}</td><td>${fmt(x.actions)}</td><td>${fmt(x.quantity)}</td><td>${fmt(x.aggregate_rows)}</td></tr>`:''}).join('')||'<tr><td colspan="4">対象月度のWMS取込結果はありません。</td></tr>';
 const wSize=wm.file_size_bytes?fmt(wm.file_size_bytes/1024/1024,1)+'MB':'—',wUnmapped=wm.unmapped_activities||[];
 $('wmsImportSummary').innerHTML=[
  `<div class="source-row"><div><strong>最新ファイル</strong><small>${wmsImport?.source_filename?esc(wmsImport.source_filename):'—'}</small></div><span class="badge ${wmsImport?'auto':'missing'}">${wmsImport?'取込済':'未取込'}</span></div>`,
  `<div class="source-row"><div><strong>圧縮保存</strong><small>元 ${fmt(wmsImport?.source_rows)}行 → ${fmt(wm.aggregate_rows)}集計行 / ファイル ${wSize}</small></div><span class="badge auto">日付×作業者×区分</span></div>`,
  `<div class="source-row"><div><strong>対象外・未解析</strong><small>月度外 ${fmt(wm.outside_rows||0)}行 / 未解析 ${fmt(wm.unparsed_rows||0)}行</small></div><span class="badge ${(wm.unparsed_rows||0)?'missing':'auto'}">${fmt(wm.unparsed_rows||0)}行</span></div>`,
  `<div class="source-row"><div><strong>未対応作業区分</strong><small>${wUnmapped.length?wUnmapped.map(x=>esc(x.activity)+' ('+fmt(x.count)+'件)').join(' / '):'なし'}</small></div><span class="badge ${wUnmapped.length?'missing':'auto'}">${fmt(wUnmapped.length)}種類</span></div>`
 ].join('');
 const supplementImport=(currentBundle.imports||[]).find(x=>x.source==='wms_monthly_supplement'),sm=supplementImport?.metadata||{};
 if(!$('wmsSupplementImportMessage').textContent)$('wmsSupplementImportSummary').innerHTML=[
  `<div class="source-row"><div><strong>当月の月次補完</strong><small>${supplementImport?.source_filename?esc(supplementImport.source_filename):'—'}</small></div><span class="badge ${supplementImport?'auto':'missing'}">${supplementImport?'補完済':'未取込'}</span></div>`,
  `<div class="source-row"><div><strong>採用 / 日次優先除外</strong><small>${fmt(sm.adopted_rows||0)}件 / ${fmt(sm.skipped_daily_rows||0)}件</small></div><span class="badge auto">日次優先</span></div>`
 ].join('');
 const autoImport=(currentBundle.imports||[]).find(x=>x.source==='auto_packing'),am=autoImport?.metadata||{},sumAuto={...(am.summary||{})};
 if(!sumAuto.Auto01&&(m.auto1_count!=null||m.auto1_lap_seconds!=null)){const count=Number(m.auto1_count)||0,lap=Number(m.auto1_lap_seconds)||null;sumAuto.Auto01={count,lap_seconds:lap,active_hours:count&&lap?count*lap/3600:null,hourly_rate:lap?3600/lap:null}}
 if(!sumAuto.Auto02&&(m.auto2_count!=null||m.auto2_lap_seconds!=null)){const count=Number(m.auto2_count)||0,lap=Number(m.auto2_lap_seconds)||null;sumAuto.Auto02={count,lap_seconds:lap,active_hours:count&&lap?count*lap/3600:null,hourly_rate:lap?3600/lap:null}}
 const autoRows=['Auto01','Auto02','Hand01'].map(line=>{const x=sumAuto[line]||{};return `<tr><td>${line}</td><td>${x.count!=null?fmt(x.count):'—'}</td><td>${x.active_hours!=null?hours(x.active_hours):'—'}</td><td>${x.lap_seconds!=null?fmt(x.lap_seconds,2)+'秒':'—'}</td><td>${x.hourly_rate!=null?fmt(x.hourly_rate,1)+'件/h':'—'}</td></tr>`}).join('');
 $('autoPackImportBody').innerHTML=autoRows;
 const hasLegacyAuto=!autoImport&&(m.auto1_count!=null||m.auto2_count!=null);
 $('autoPackImportSummary').innerHTML=[
   `<div class="source-row"><div><strong>最新ファイル</strong><small>${autoImport?.source_filename?esc(autoImport.source_filename):(hasLegacyAuto?'旧スプレッド移行値':'—')}</small></div><span class="badge ${autoImport||hasLegacyAuto?'auto':'missing'}">${autoImport?'取込済':(hasLegacyAuto?'移行済':'未取込')}</span></div>`,
   `<div class="source-row"><div><strong>集計ルール</strong><small>15分以上の空白を休止として除外</small></div><span class="badge auto">固定</span></div>`,
   `<div class="source-row"><div><strong>対象外・未解析</strong><small>月度外 ${fmt(am.outside_rows||0)}行 / 未解析 ${fmt(am.unparsed_rows||0)}行</small></div><span class="badge ${(am.unparsed_rows||0)?'missing':'auto'}">${fmt(am.unparsed_rows||0)}行</span></div>`
 ].join('')
}

async function loadAll(){const ym=$('monthPick').value||companyMonthToday();$('monthPick').value=ym;const[start,end]=monthRange(ym);$('monthRange').textContent=`${start} ～ ${end}（21日～翌20日）`;try{
 const [cb,pb,yb,fy]=await Promise.all([loadBundle(ym,{create:true}),loadBundle(previousYm(ym)),loadBundle(priorYearYm(ym)),loadFiscalComparison()]);
 currentBundle=cb;prevBundle=pb;yearBundle=yb;fiscalCurrent=fy.current;fiscalPrior=fy.prior;fiscalMeta=fy.meta;fiscalMonthlyBundles=fy.monthly||[];
 clearTimeout(orderAutoSaveTimer);orderDirty=false;renderAll();await loadSagawaSizeHistory()
 }catch(e){console.error(e);alert('読み込みに失敗しました: '+e.message)}
}
function renderAll(){renderStatus();renderDashboard();renderMonthly();renderShipping();renderTDImport();renderImportUndo();renderWork();renderComparison()}
function renderStatus(){const m=currentBundle.monthly||{},locked=m.status==='confirmed';$('statusBadge').textContent=locked?'確定済':'運用中';$('statusBadge').className='badge '+(locked?'confirmed':'open');$('confirmBtn').disabled=locked;$('unlockBtn').classList.toggle('hidden',!locked)}
function renderDashboard(){const c=metrics(currentBundle),p=metrics(prevBundle),y=metrics(yearBundle),m=currentBundle.monthly||{},pm=prevBundle.monthly||{},ym=yearBundle.monthly||{};
 const vals=[
  ['kOrders','cOrders',n(m.orders),n(pm.orders),n(ym.orders),false,false],
  ['kShipments','cShipments',c.shipments,p.shipments,y.shipments,false,false],
  ['kOplh','cOplh',c.oplh,p.oplh,y.oplh,false,false],
  ['kShipCost','cShipCost',c.shipPer,p.shipPer,y.shipPer,true,false],
  ['kReceiving','cReceiving',n(m.receiving_rate),n(pm.receiving_rate),n(ym.receiving_rate),false,true],
  ['kPpm','cPpm',c.ppm,p.ppm,y.ppm,true,false]
 ];
 for(const [kid,cid,v,pv,yv,low,percent] of vals){$(kid).textContent=percent?pct(v):(kid==='kShipCost'?yen(v,2):fmt(v,kid==='kOplh'?2:1));$(cid).innerHTML='前月 '+diff(v,pv,low,percent)+'<br>前年 '+diff(v,yv,low,percent)}
 if(c.ppm!=null){$('kPpm').classList.toggle('good',c.ppm<=100);$('kPpm').classList.toggle('bad',c.ppm>100)}else{$('kPpm').classList.remove('good','bad')}
 const ord=c.ord;$('orderAm').textContent=hours(ord.am/60);$('orderZ').textContent=hours(ord.z/60);$('orderPm').textContent=hours(ord.pm/60);$('orderEvening').textContent=hours(ord.evening/60);$('orderNext').textContent=hours(ord.next/60);$('orderTotalHours').textContent=hours(c.orderTotalHours);$('orderHourlyRate').textContent=c.orderHourlyRate!=null?fmt(c.orderHourlyRate,1):'—';
 const deadline=orderDeadlineStats(currentBundle);$('orderDeadlineOk').textContent=deadline.total?deadline.ok+'日':'—';$('orderDeadlineTotal').textContent=deadline.total?deadline.total+'日':'—';$('orderDeadlineRate').textContent=deadline.rate!=null?pct(deadline.rate):'—';$('orderDeadlineRate').classList.toggle('good',deadline.rate!=null&&deadline.rate>=0.9);$('orderDeadlineRate').classList.toggle('bad',deadline.rate!=null&&deadline.rate<0.9);$('orderDeadlineLegacyNote').textContent=deadline.source==='legacy'?'旧受注処理作業管理表の○を達成日として月度集計しています。':'○＝達成、×＝未達。未入力日は分母に含めません。';renderOrderDaily();
 const mth=currentBundle.monthly||{},ship=currentBundle.shipping||[],imports=currentBundle.imports||[];
 const ptSpan=dateSpan(currentBundle.pt),tdSpan=dateSpan(currentBundle.td),tdImport=imports.find(x=>x.source==='timedesigner');
 const tdPeriod=tdImport?.period_start&&tdImport?.period_end
   ? mdLabel(tdImport.period_start)+'〜'+mdLabel(tdImport.period_end)
   : mdLabel(tdSpan.min)+'〜'+mdLabel(tdSpan.max);
 const status=[
  ['月次手入力',mth.orders!=null&&mth.complaint_count!=null&&mth.receiving_rate!=null,'受注・品質'],
  ['資材費・シルバー人材費',mth.material_cost!=null&&mth.silver_cost!=null,`資材費 ${mth.material_cost==null?'未入力':'入力済'} / シルバー人材費 ${mth.silver_cost==null?'未入力':'入力済'}`],
  ['TimeDesigner',currentBundle.td.length>0,currentBundle.td.length?`社員作業時間＋受注処理（${tdPeriod}）`:'社員作業時間＋受注処理：未取込'],
  ['自動梱包機',imports.some(x=>x.source==='auto_packing')||mth.auto1_count!=null||mth.auto2_count!=null,imports.some(x=>x.source==='auto_packing')?'Auto01・Auto02月次CSV集計済':((mth.auto1_count!=null||mth.auto2_count!=null)?'過去移行値あり':'月次CSV未取込')],
  ['物流PT',currentBundle.pt.length>0,currentBundle.pt.length?`物流PT作業時間管理（${mdLabel(ptSpan.min)}〜${mdLabel(ptSpan.max)}・${currentBundle.pt.length}件）`:'物流PT作業時間管理：未入力'],
  ['発送費',ship.filter(x=>['yamato','sagawa','japanpost'].includes(x.carrier)&&x.adopted_count!=null&&x.net_cost!=null).length===3,'ヤマト・佐川・日本郵便']
 ];
 $('sourceStatus').innerHTML=status.map(x=>`<div class="source-row"><div><strong>${x[0]}</strong><small>${x[2]}</small></div><span class="badge ${x[1]?'auto':'missing'}">${x[1]?'取得済':'未完了'}</span></div>`).join('')
}
function setInput(id,v,percent=false){$(id).value=v==null?'':(percent?Number(v)*100:v)}
function renderMonthly(){const m=currentBundle.monthly||{},locked=m.status==='confirmed';
 setInput('mOrders',m.orders);setInput('mComplaints',m.complaint_count);setInput('mReceiving',m.receiving_rate,true);setInput('mShippingWork',m.shipping_work_count);setInput('mPickComplaints',m.picking_complaint_count);setInput('mMaterialCost',m.material_cost);setInput('mSilverCost',m.silver_cost);setInput('mTimeeCost',m.timee_cost);
 ['mOrders','mComplaints','mReceiving','mShippingWork','mPickComplaints','mTimeeCost'].forEach(id=>$(id).disabled=locked);
 $('saveMonthlyBtn').disabled=false;$('legacyNotice').classList.toggle('hidden',m.origin!=='legacy_spreadsheet');$('legacyNotice').textContent=m.origin==='legacy_spreadsheet'?(locked?'旧スプレッドシートから移行した値です。修正する場合は上部の「ロック解除」を押してください。':'旧スプレッドシート由来の月度をロック解除中です。修正後は「月度確定」で再ロックしてください。'):''
}
function inputNum(id,divide=1){const v=$(id).value.trim();return v===''?null:Number(v)/divide}
async function saveMonthly(){const m=currentBundle.monthly;if(m.status==='confirmed'){try{await rest('logistics_cost_monthly',`owner_id=eq.${user.id}&month_ym=eq.${currentBundle.ym}`,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({material_cost:inputNum('mMaterialCost'),silver_cost:inputNum('mSilverCost'),updated_at:new Date().toISOString()})});await loadAll();$('monthlyMessage').className='message ok';$('monthlyMessage').textContent='資材費・シルバー人材費を保存しました。'}catch(e){$('monthlyMessage').className='message bad';$('monthlyMessage').textContent=e.message}return}const body={owner_id:user.id,month_ym:currentBundle.ym,period_start:currentBundle.start,period_end:currentBundle.end,status:'open',origin:m.origin||'app',orders:inputNum('mOrders'),complaint_count:inputNum('mComplaints'),receiving_rate:inputNum('mReceiving',100),shipping_work_count:inputNum('mShippingWork'),picking_complaint_count:inputNum('mPickComplaints'),material_cost:inputNum('mMaterialCost'),silver_cost:inputNum('mSilverCost'),timee_cost:inputNum('mTimeeCost'),updated_at:new Date().toISOString()};
 try{await rest('logistics_cost_monthly','on_conflict=owner_id%2Cmonth_ym',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(body)});$('monthlyMessage').className='message ok';$('monthlyMessage').textContent='保存しました。';await loadAll()}catch(e){$('monthlyMessage').className='message bad';$('monthlyMessage').textContent=e.message}}

async function parseSagawaFile(file){
 const acc=SagawaSizes.parse(await readShiftJisCsv(file),file.name);
 if(acc.months.size!==1)throw new Error('通常取込は1か月分の明細を選択してください。');
 const x=[...acc.months.values()][0];
 if(!x.shipping.totalInvoices)throw new Error('集計対象の佐川明細がありません。');
 return{fileName:file.name,month:x.month,sizeBreakdown:x,sourceRows:x.all.totalInvoices,invoiceCount:x.shipping.totalInvoices,excludedCount:x.excludedInvoices,netCost:Number(x.netCost.toFixed(3)),grossCost:Number((x.netCost*1.1).toFixed(3))};
}
async function importSagawa(){
 const m=currentBundle?.monthly||{};if(m.status==='confirmed'){alert('確定済み月には取り込めません。ロック解除後に再度お試しください。');return}
 const file=$('sagawaImportFile').files?.[0];if(!file){$('sagawaImportMessage').className='message bad';$('sagawaImportMessage').textContent='佐川CSVを選択してください。';return}
 const btn=$('sagawaImportBtn');btn.disabled=true;$('sagawaImportMessage').className='message';$('sagawaImportMessage').textContent='佐川CSVを集計しています…';
 try{
  const x=await parseSagawaFile(file),old=currentBundle.shipping.find(r=>r.carrier==='sagawa');
  if(x.month!==currentBundle.ym)throw new Error(`請求締め月は${x.month}です。対象月度を切り替えてください。`);
  const adoptedCount=(old?.metadata?.adopted_count_source==='wms'||old?.metadata?.adopted_count_source==='manual')?Number(old.adopted_count):x.invoiceCount;
  const metadata={...old?.metadata,size_breakdown:x.sizeBreakdown,source_rows:x.sourceRows,excluded_maruoka:x.excludedCount,adopted_count_source:(adoptedCount===x.invoiceCount?'invoice_rows':old.metadata.adopted_count_source),rule:'着店=丸岡 かつ 集荷店≠丸岡を除外'};
  const body={owner_id:user.id,month_ym:currentBundle.ym,carrier:'sagawa',adopted_count:adoptedCount,invoice_count:x.invoiceCount,gross_cost:x.grossCost,net_cost:x.netCost,source_kind:'invoice_file',source_filename:x.fileName,imported_at:new Date().toISOString(),metadata,updated_at:new Date().toISOString()};
  await rest('logistics_shipping_monthly','on_conflict=owner_id%2Cmonth_ym%2Ccarrier',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(body)});
  await replaceCostImportBatch('sagawa',{owner_id:user.id,month_ym:currentBundle.ym,source:'sagawa',source_filename:x.fileName,source_rows:x.sourceRows,period_start:currentBundle.start,period_end:currentBundle.end,metadata:{...metadata,replace_rule:'同月度の佐川データを置換。同一ファイル再取込は二重計上しない'}});
  $('sagawaImportMessage').className='message ok';$('sagawaImportMessage').textContent=`取込完了：${x.invoiceCount.toLocaleString()}件 / 税抜 ${yen(x.netCost)}`;
  await loadAll()
 }catch(e){console.error(e);$('sagawaImportMessage').className='message bad';$('sagawaImportMessage').textContent=e.message}
 finally{btn.disabled=false}
}


function fileAsBase64(file){return new Promise((resolve,reject)=>{const fr=new FileReader();fr.onerror=()=>reject(fr.error||new Error('ファイル読込に失敗しました'));fr.onload=()=>resolve(String(fr.result||'').split(',')[1]||'');fr.readAsDataURL(file)})}
async function extractPdfText(file,retry=true){
 const data=await fileAsBase64(file);
 let r=await fetch('/api/parse-pdf',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({name:file.name,data})});
 if(r.status===401&&retry&&await refreshSession())return extractPdfText(file,false);
 const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||('PDF解析エラー '+r.status));return j.text||''
}
function parseYamatoText(text){
 const normalized=String(text||'').normalize('NFKC').replace(/\r/g,'');
 const number='(?:0|[1-9]\\d{0,2}(?:,\\d{3})+|[1-9]\\d*)';
 const toNum=x=>Number(x.replace(/,/g,''));
 // pdf-parse emits the six total cells before the label, sometimes without spaces.
 // Consider only cells adjacent to that label and require accounting reconciliation.
 const validTotals=v=>v.length===6&&v.every(Number.isSafeInteger)&&v[0]>0&&v[1]>0&&v[2]>0&&
  v[3]>=0&&v[4]>=0&&v[5]>=0&&v[1]===v[2]+v[3]+v[4]+v[5]&&
  (Math.abs(v[5]-Math.floor(v[2]*.1))<=1||Math.abs(v[5]-Math.floor(v[2]*.08))<=1);
 function totalCandidates(raw){
  const s=raw.trim(),parts=s.split(/\s+/);
  if(parts.length===6&&parts.every(x=>new RegExp('^'+number+'$').test(x))){
   const v=parts.map(toNum);return validTotals(v)?[v]:[]
  }
  // Do not remove spaces: existing cell boundaries must remain boundaries.
  const out=[],cell=new RegExp('^'+number+'$');
  function visit(pos,values){
   while(/\s/.test(s[pos]||'')&&pos<s.length)pos++;
   if(values.length===6){if(pos===s.length&&validTotals(values))out.push(values);return}
   for(let end=pos+1;end<=s.length&&end-pos<=15;end++){
    const token=s.slice(pos,end);
    if(/\s/.test(token))break;
    if(cell.test(token))visit(end,[...values,toNum(token)])
   }
  }
  if(s.length<=100)visit(0,[]);
  return out
 }
 const label=/合\s*計\s*\(\s*税\s*込\s*\)/g;
 let totals=null;
 for(const match of normalized.matchAll(label)){
  const before=normalized.slice(0,match.index).match(/[\d,\s]+$/)?.[0]||'';
  const after=normalized.slice(match.index+match[0].length).match(/^[\d,\s]+/)?.[0]||'';
  const candidates=[];
  for(const block of [before,after]){
   // Whole line, six separated cells, or cells split over several lines.
   const lines=block.trim().split('\n').map(x=>x.trim()).filter(Boolean);
   for(let size=1;size<=Math.min(6,lines.length);size++){
    const raw=block===before?lines.slice(-size).join('\n'):lines.slice(0,size).join('\n');
    candidates.push(...totalCandidates(raw));
   }
  }
  const unique=new Map(candidates.map(v=>[v.join(','),v]));
  if(unique.size!==1)throw new Error('ヤマト請求書の合計を一意に確認できませんでした。');
  const found=[...unique.values()][0];
  if(totals&&totals.join(',')!==found.join(','))throw new Error('ヤマト請求書に異なる請求合計があります。');
  totals=found
 }
 if(!totals)throw new Error('ヤマト請求書の件数または金額を読み取れませんでした。');
 let adoptedCount=0,codExcludedCount=0,codExcludedNet=0;
 const detail=new RegExp('^\\s*('+number+')\\s+('+number+')\\s+('+number+')\\s+('+number+')\\s+('+number+')(?![\\d,])');
 for(const match of normalized.matchAll(/ネコポス|宅急便着払(?:い)?/g)){
  const cells=normalized.slice(match.index+match[0].length).match(detail);
  if(!cells)throw new Error('ヤマト請求書の'+match[0]+'明細を読み取れませんでした。');
  const v=cells.slice(1).map(toNum);
  // Web明細: 運賃等合計, 個数, 運賃等, 立替金, 保険料.
  // Older text layout: 個数, 運賃等, 立替金, 保険料, 運賃等合計.
  let count,amount;
  if(v[0]===v[2]+v[3]+v[4]&&v[1]>0){count=v[1];amount=v[0]}
  else if(v[4]===v[1]+v[2]+v[3]&&v[0]>0){count=v[0];amount=v[4]}
  else throw new Error('ヤマト請求書の明細金額が一致しませんでした。');
  if(match[0]==='ネコポス')adoptedCount+=count;
  else{codExcludedCount+=count;codExcludedNet+=amount}
 }
 const [invoiceCount,originalGrossCost,originalNetCost,,,taxCost]=totals;
 if(!adoptedCount||adoptedCount+codExcludedCount>invoiceCount||codExcludedNet>originalNetCost){
  throw new Error('ヤマト請求書の件数または金額が請求合計と一致しませんでした。')
 }
 const netCost=originalNetCost-codExcludedNet;
 const taxRate=Math.abs(taxCost-Math.floor(originalNetCost*.1))<=1?.1:.08;
 const grossCost=codExcludedNet>0?netCost+Math.floor(netCost*taxRate+1e-8)+totals[3]+totals[4]:originalGrossCost;
 return{
  adoptedCount,invoiceCount,grossCost,netCost,otherCount:invoiceCount-adoptedCount,
  codExcludedCount,codExcludedNet,codExcludedGross:originalGrossCost-grossCost,
  originalGrossCost,originalNetCost,taxCost
 }
}
function isoDate(y,m,d){return Number(y)+'-'+String(Number(m)).padStart(2,'0')+'-'+String(Number(d)).padStart(2,'0')}
function summarizeJapanPostRows(rows){
 let prepaidCount=0,codCount=0,grossCost=0,codCost=0;
 for(const x of rows||[]){prepaidCount+=Number(x.prepaidCount)||0;codCount+=Number(x.codCount)||0;grossCost+=Number(x.prepaidCost)||0;codCost+=Number(x.codCost)||0}
 return{adoptedCount:prepaidCount+codCount,invoiceCount:prepaidCount+codCount,prepaidCount,codCount,grossCost,netCost:grossCost/1.1,codCost,days:(rows||[]).length,dailyRows:rows||[]}
}
function parseJapanPostTexts(texts,start,end){
 const byDate=new Map();
 const re=/(\d{4})\/\s*(\d{1,2})\/\s*(\d{1,2})\s+([\d,]+)\s+([\d,]+)\s+(\d{4})\/\s*(\d{1,2})\/\s*(\d{1,2})\s+([\d,]+)\s+([\d,]+)/g;
 for(const text of texts){for(const m of text.matchAll(re)){const date=isoDate(m[1],m[2],m[3]);if(date<start||date>end)continue;byDate.set(date,{date,prepaidCount:Number(m[4].replace(/,/g,''))||0,prepaidCost:Number(m[5].replace(/,/g,''))||0,codCount:Number(m[9].replace(/,/g,''))||0,codCost:Number(m[10].replace(/,/g,''))||0})}}
 const dailyRows=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
 const x=summarizeJapanPostRows(dailyRows);
 if(!x.days||!x.adoptedCount)throw new Error(start+'～'+end+' の日本郵便日別明細を読み取れませんでした。');
 return x
}
async function saveShippingImport(carrier,fileNames,x,metadata){
 const body={owner_id:user.id,month_ym:currentBundle.ym,carrier,adopted_count:x.adoptedCount,invoice_count:x.invoiceCount,gross_cost:x.grossCost,net_cost:x.netCost,source_kind:'invoice_file',source_filename:fileNames,imported_at:new Date().toISOString(),metadata,updated_at:new Date().toISOString()};
 await rest('logistics_shipping_monthly','on_conflict=owner_id%2Cmonth_ym%2Ccarrier',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(body)});
 await replaceCostImportBatch(carrier,{owner_id:user.id,month_ym:currentBundle.ym,source:carrier,source_filename:fileNames,source_rows:x.invoiceCount||0,period_start:currentBundle.start,period_end:currentBundle.end,metadata:{...metadata,replace_rule:carrier==='japanpost'?'日付単位で置換・追加。同日再取込は二重計上しない':'同月度の同一配送会社データを置換。同一ファイル再取込は二重計上しない'}})
}
async function importYamato(){
 const m=currentBundle?.monthly||{};if(m.status==='confirmed')return;
 const file=$('yamatoImportFile').files?.[0];if(!file){$('pdfImportMessage').className='message bad';$('pdfImportMessage').textContent='ヤマトPDFを選択してください。';return}
 const btn=$('yamatoImportBtn');btn.disabled=true;$('pdfImportMessage').className='message';$('pdfImportMessage').textContent='ヤマトPDFを解析しています…';
 try{const text=await extractPdfText(file),x=parseYamatoText(text),metadata={
  rule:'ネコポス明細個数を採用件数。発送費は請求書合計から「宅急便着払／宅急便着払い」明細の運賃等合計を除外',
  non_neko_count:x.otherCount,
  excluded_cod_count:x.codExcludedCount,
  excluded_cod_net:x.codExcludedNet,
  excluded_cod_gross:x.codExcludedGross,
  invoice_net_before_exclusion:x.originalNetCost,
  invoice_gross_before_exclusion:x.originalGrossCost
 };
  await saveShippingImport('yamato',file.name,x,metadata);$('pdfImportMessage').className='message ok';$('pdfImportMessage').textContent=`ヤマト取込完了：ネコポス ${fmt(x.adoptedCount)}件 / 宅急便着払 ${fmt(x.codExcludedCount)}件・税抜 ${yen(x.codExcludedNet)}除外 / 税抜 ${yen(x.netCost)}`;await loadAll()
 }catch(e){console.error(e);$('pdfImportMessage').className='message bad';$('pdfImportMessage').textContent=e.message}finally{btn.disabled=false}
}
async function importJapanPost(){
 const m=currentBundle?.monthly||{};if(m.status==='confirmed')return;
 const files=[...($('japanPostImportFile').files||[])];if(!files.length){$('pdfImportMessage').className='message bad';$('pdfImportMessage').textContent='日本郵便PDFを選択してください。';return}
 const btn=$('japanPostImportBtn');btn.disabled=true;$('pdfImportMessage').className='message';$('pdfImportMessage').textContent='日本郵便PDFを解析しています…';
 try{
  const texts=[];for(const f of files){$('pdfImportMessage').textContent='日本郵便PDFを解析中：'+f.name;texts.push(await extractPdfText(f))}
  const incoming=parseJapanPostTexts(texts,currentBundle.start,currentBundle.end),existing=currentBundle.shipping.find(r=>r.carrier==='japanpost'),oldMeta=existing?.metadata||{},oldRows=Array.isArray(oldMeta.daily_rows)?oldMeta.daily_rows:[];
  const merged=new Map(oldRows.filter(r=>r?.date&&r.date>=currentBundle.start&&r.date<=currentBundle.end).map(r=>[r.date,r]));
  for(const r of incoming.dailyRows)merged.set(r.date,r);
  const mergedRows=[...merged.values()].sort((a,b)=>a.date.localeCompare(b.date)),x=summarizeJapanPostRows(mergedRows);
  const oldFiles=Array.isArray(oldMeta.source_files)?oldMeta.source_files:(existing?.source_filename?[existing.source_filename]:[]),sourceFiles=[...new Set([...oldFiles,...files.map(f=>f.name)])];
  const metadata={rule:'21日～翌20日。採用件数=元払+着払個数、発送費=元払金額のみ（着払金額除外）。日付単位で追加入力し、同日再取込は置換',prepaid_count:x.prepaidCount,cod_count:x.codCount,cod_cost_excluded:x.codCost,days:x.days,daily_rows:x.dailyRows,source_files:sourceFiles};
  await saveShippingImport('japanpost',sourceFiles.join(' / '),x,metadata);
  $('pdfImportMessage').className='message ok';$('pdfImportMessage').textContent=`日本郵便取込完了：今回${incoming.days}日分を反映 → 月度累計 ${x.days}日 / ${fmt(x.adoptedCount)}件 / 元払税込 ${yen(x.grossCost)}`;
  await loadAll()
 }catch(e){console.error(e);$('pdfImportMessage').className='message bad';$('pdfImportMessage').textContent=e.message}finally{btn.disabled=false}
}


function renderShipping(){const c=metrics(currentBundle),rows=['yamato','sagawa','japanpost'].map(car=>currentBundle.shipping.find(x=>x.carrier===car)||{carrier:car});const labels={yamato:'ヤマト運輸',sagawa:'佐川急便',japanpost:'日本郵便'};$('shippingBody').innerHTML=rows.map(r=>{const count=n(r.adopted_count),net=n(r.net_cost),gross=n(r.gross_cost),unit=count&&net?net/count:null;return `<tr><td>${labels[r.carrier]}</td><td>${fmt(count)}</td><td>${fmt(n(r.invoice_count))}</td><td>${yen(gross)}</td><td>${yen(net)}</td><td>${yen(unit,2)}</td><td>${c.shipments&&count?pct(count/c.shipments):'—'}</td><td>${r.source_kind==='legacy_spreadsheet'?'旧スプレッド':(r.source_filename?esc(r.source_filename):'—')}</td></tr>`}).join('');$('shipNetTotal').textContent=yen(c.shipNet);$('shipUnitTotal').textContent=yen(c.shipPer,2);
 const m=currentBundle.monthly||{},locked=m.status==='confirmed';$('sagawaImportBtn').disabled=locked;$('sagawaImportFile').disabled=locked;$('sagawaLockedNotice').classList.toggle('hidden',!locked);$('sagawaLockedNotice').textContent=locked?'確定済み月の発送費は変更できません。ロック解除後に修正できます。':'';
 const sagawa=currentBundle.shipping.find(r=>r.carrier==='sagawa'),meta=sagawa?.metadata||{};$('sagawaImportSummary').innerHTML=sagawa?`<div class="source-row"><div><strong>現在の佐川データ</strong><small>${esc(sagawa.source_filename||'—')}</small></div><span class="badge auto">取込済</span></div><div class="source-row"><div><strong>請求明細 / 丸岡除外</strong><small>${fmt(sagawa.invoice_count)}件 / ${fmt(meta.excluded_maruoka||0)}件除外</small></div><span class="badge">税抜 ${yen(sagawa.net_cost)}</span></div>`:'<div class="source-row"><div><strong>現在の佐川データ</strong><small>未取込</small></div><span class="badge missing">未取込</span></div>';
 ['yamatoImportBtn','japanPostImportBtn','yamatoImportFile','japanPostImportFile'].forEach(id=>$(id).disabled=locked);
 const ya=currentBundle.shipping.find(r=>r.carrier==='yamato'),jpRow=currentBundle.shipping.find(r=>r.carrier==='japanpost'),yam=ya?.metadata||{},jpm=jpRow?.metadata||{};
 $('pdfImportSummary').innerHTML=[
  ya?`<div class="source-row"><div><strong>ヤマト</strong><small>${esc(ya.source_filename||'—')} / 請求${fmt(ya.invoice_count)}件・ネコポス${fmt(ya.adopted_count)}件 / 宅急便着払${fmt(yam.excluded_cod_count||0)}件・税抜${yen(yam.excluded_cod_net||0)}除外</small></div><span class="badge auto">税抜 ${yen(ya.net_cost)}</span></div>`:'<div class="source-row"><div><strong>ヤマト</strong><small>未取込</small></div><span class="badge missing">未取込</span></div>',
  jpRow?`<div class="source-row"><div><strong>日本郵便</strong><small>${esc(jpRow.source_filename||'—')} / 着払${fmt(jpm.cod_count||0)}件（着払金額は除外）</small></div><span class="badge auto">税抜 ${yen(jpRow.net_cost)}</span></div>`:'<div class="source-row"><div><strong>日本郵便</strong><small>未取込</small></div><span class="badge missing">未取込</span></div>'
 ].join('');
 renderShippingFiscalMonthly()
}
function renderShippingFiscalMonthly(){
 const fy=fiscalMeta?.fy||fiscalStartYear(companyMonthToday()),rows=fiscalMonthlyBundles||[];
 $('shippingFiscalMonthlyNote').textContent=fy+'年度（'+fy+'年3月度～'+(fy+1)+'年2月度）';
 $('shippingFiscalMonthlyBody').innerHTML=rows.map(b=>{
  const m=b.monthly||{},exists=!!b.monthly,status=!exists?'未入力':(m.status==='confirmed'?'確定済':'運用中'),badgeClass=!exists?'missing':(m.status==='confirmed'?'confirmed':'open');
  const byCarrier=Object.fromEntries(['yamato','sagawa','japanpost'].map(car=>[car,(b.shipping||[]).find(x=>x.carrier===car)||null]));
  const cell=(r,type)=>{
   if(!r)return '—';
   const count=n(r.adopted_count),net=n(r.net_cost),unit=count&&net!=null?net/count:null;
   if(type==='count')return count!=null?fmt(count):'—';
   if(type==='net')return net!=null?yen(net):'—';
   return unit!=null?yen(unit,2):'—'
  };
  const totalCount=(b.shipping||[]).reduce((a,r)=>a+(Number(r.adopted_count)||0),0);
  const totalNet=(b.shipping||[]).reduce((a,r)=>a+(Number(r.net_cost)||0),0);
  const totalUnit=totalCount?totalNet/totalCount:null,monthNum=Number(b.ym.split('-')[1]);
  return `<tr>
   <td><b>${monthNum}月度</b></td>
   <td><span class="badge ${badgeClass}">${status}</span></td>
   <td>${cell(byCarrier.yamato,'count')}</td><td>${cell(byCarrier.yamato,'net')}</td><td>${cell(byCarrier.yamato,'unit')}</td>
   <td>${cell(byCarrier.sagawa,'count')}</td><td>${cell(byCarrier.sagawa,'net')}</td><td>${cell(byCarrier.sagawa,'unit')}</td>
   <td>${cell(byCarrier.japanpost,'count')}</td><td>${cell(byCarrier.japanpost,'net')}</td><td>${cell(byCarrier.japanpost,'unit')}</td>
   <td>${totalCount?fmt(totalCount):'—'}</td><td>${totalNet?yen(totalNet):'—'}</td><td>${totalUnit!=null?yen(totalUnit,2):'—'}</td>
  </tr>`
 }).join('')
}
function renderWork(){const c=metrics(currentBundle),d=c.detail,m=currentBundle.monthly||{},ship=currentBundle.shipping||[];
 $('wPick').textContent=hours(c.pickHours);$('wPack').textContent=hours(c.packHours);$('wTotal').textContent=hours(c.totalHours);$('wOplh').textContent=fmt(c.oplh,2);
 const rows=[
  ['ピッキング','オーダーピッキング',d.logOrderPick,d.helpOrderPick,d.ptOrderPick,0,true],
  ['ピッキング','パスソート',d.logPass,d.helpPass,d.ptPass,0,true],
  ['ピッキング','トータルピッキング',d.logTotalPick,d.helpTotalPick,d.ptTotalPick,0,true],
  ['ピッキング','出荷検品',d.logCheck,d.helpCheck,0,0,true],
  ['ピッキング','タイミー ピッキング',0,0,0,c.timeePickHours,true],
  ['梱包','手動梱包',d.logHandPack,d.helpHandPack,d.ptHandPack,0,true],
  ['梱包','自動梱包機',d.logAutoPack,d.helpAutoPack,d.ptAutoPack,0,true],
  ['梱包','タイミー 梱包',0,0,0,c.timeePackHours,true],
  ['その他','仕分け',0,0,d.ptSorting,0,true],
  ['在庫','入庫',d.logReceiving,d.helpReceiving,d.ptStockMove,0,false],
  ['在庫','在庫移動',d.logStockMove,d.helpStockMove,0,0,false]
 ];
 $('workDetailBody').innerHTML=rows.map(r=>`<tr><td>${r[0]}</td><td>${r[1]}</td><td>${hours(r[2])}</td><td>${hours(r[3])}</td><td>${hours(r[4])}</td><td>${hours(r[5])}</td><td><b>${hours(r[2]+r[3]+r[4]+r[5])}</b></td><td><span class="badge ${r[6]?'auto':''}">${r[6]?'含む':'対象外'}</span></td></tr>`).join('');

 const yamato=ship.find(x=>x.carrier==='yamato'),jpRow=ship.find(x=>x.carrier==='japanpost'),sagawa=ship.find(x=>x.carrier==='sagawa');
 const yCount=Number(yamato?.adopted_count)||0,jpCount=Number(jpRow?.adopted_count)||0,sCount=Number(sagawa?.adopted_count)||0;
 const lap1=Number(m.auto1_lap_seconds)||0,lap2=Number(m.auto2_lap_seconds)||0,count1=Number(m.auto1_count)||0,count2=Number(m.auto2_count)||0;
 const rate1=lap1?3600/lap1:null,rate2=lap2?3600/lap2:null;
 const auto1Hours=rate1?yCount/rate1:null,auto2Hours=rate2?jpCount/rate2:null;
 let handCount=Math.max(0,sCount+Math.max(0,yCount-count1)+Math.max(0,jpCount-count2));
 let handHours=Math.max(0,(c.empPackHours+c.ptPackHours)-(auto1Hours||0)-(auto2Hours||0));
 let handRate=handHours?handCount/handHours:null,handLap=handRate?3600/handRate:null;
 if(m.origin==='legacy_spreadsheet'&&m.hand_pack_lap_seconds!=null){
  handLap=Number(m.hand_pack_lap_seconds);handRate=handLap?3600/handLap:null;
  if(m.hand_pack_hours_legacy!=null)handHours=Number(m.hand_pack_hours_legacy);
  else if(handRate)handHours=handCount/handRate;
  if(handHours>0&&handRate)handCount=handHours*handRate
 }
 const packRows=[
  ['Auto1 ポスト便',lap1||null,rate1,count1||null,auto1Hours,rate1?fmt(rate1/3,1)+'件/h（3名換算）':'—'],
  ['Auto2 ゆうパック',lap2||null,rate2,count2||null,auto2Hours,rate2?fmt(rate2/3,1)+'件/h（3名換算）':'—'],
  ['手梱包',handLap,handRate,handCount||null,handHours,'佐川＋自動機以外']
 ];
 $('packingDetailBody').innerHTML=packRows.map(r=>`<tr><td>${r[0]}</td><td>${r[1]!=null?fmt(r[1],2)+'秒':'—'}</td><td>${r[2]!=null?fmt(r[2],1)+'件/h':'—'}</td><td>${fmt(r[3])}</td><td>${r[4]!=null?hours(r[4]):'—'}</td><td>${r[5]}</td></tr>`).join('');

 const legacy=m.origin==='legacy_spreadsheet',hasTdDept=(currentBundle.td||[]).some(r=>r.source_department);
 const hp=hasTdDept?c.help.pickHours:(legacy?(Number(m.help_picking_hours)||0):c.help.pickHours),
       hk=hasTdDept?c.help.packHours:(legacy?(Number(m.help_packing_hours)||0):c.help.packHours),
       hr=hasTdDept?c.help.receivingHours:(legacy?(Number(m.help_receiving_hours)||0):c.help.receivingHours);
 $('helpDetailBody').innerHTML=[
  ['ピッキング',hp,c.totalHours?hp/c.totalHours:null],['梱包',hk,c.totalHours?hk/c.totalHours:null],['入庫',hr,null]
 ].map(r=>`<tr><td>${r[0]}</td><td>${hours(r[1])}</td><td>${r[2]!=null?pct(r[2]):'—'}</td></tr>`).join('');
 const deptRows=Object.entries(c.help.departments||{}).sort((a,b)=>b[1].total-a[1].total);
 $('helpDepartmentBody').innerHTML=deptRows.length
   ? deptRows.map(([dept,x])=>`<tr><td>${esc(dept)}</td><td>${hours(x.pick)}</td><td>${hours(x.pack)}</td><td>${hours(x.receiving)}</td><td><b>${hours(x.total)}</b></td></tr>`).join('')
   : (legacy?'<tr><td colspan="5">この過去月は部署別TimeDesignerデータ未登録です。</td></tr>':'<tr><td colspan="5">他部署応援データはありません。</td></tr>')
}
function fiscalValue(v,type='number',partial=false){let s=type==='percent'?pct(v):(type==='yen'?yen(v):fmt(v,1));if(v!=null&&partial)s+=' ※';return s}
function renderComparison(){
 const c=metrics(currentBundle),p=metrics(prevBundle),y=metrics(yearBundle),m=currentBundle.monthly||{},pm=prevBundle.monthly||{},ym=yearBundle.monthly||{},od=orderDeadlineStats(currentBundle),op=orderDeadlineStats(prevBundle),oy=orderDeadlineStats(yearBundle);
 const rows=[['受注件数',n(m.orders),n(pm.orders),n(ym.orders),false,false],['受注処理能力（件/h）',c.orderHourlyRate,p.orderHourlyRate,y.orderHourlyRate,false,false],['送り状期限達成率',od.rate,op.rate,oy.rate,false,true],['出荷件数',c.shipments,p.shipments,y.shipments,false,false],['誤出荷PPM（低いほど良い）',c.ppm,p.ppm,y.ppm,true,false],['48H以内入庫率',n(m.receiving_rate),n(pm.receiving_rate),n(ym.receiving_rate),false,true],['発送費合計',c.shipNet,p.shipNet,y.shipNet,true,false],['発送費/件',c.shipPer,p.shipPer,y.shipPer,true,false],['資材費',n(m.material_cost),n(pm.material_cost),n(ym.material_cost),true,false],['タイミー費',n(m.timee_cost),n(pm.timee_cost),n(ym.timee_cost),true,false],['OPLH',c.oplh,p.oplh,y.oplh,false,false]];
 $('compareBody').innerHTML=rows.map(r=>`<tr><td>${r[0]}</td><td>${r[5]?pct(r[1]):fmt(r[1],1)}</td><td>${r[5]?pct(r[2]):fmt(r[2],1)}</td><td>${diff(r[1],r[2],r[4],r[5])}</td><td>${r[5]?pct(r[3]):fmt(r[3],1)}</td><td>${diff(r[1],r[3],r[4],r[5])}</td></tr>`).join('');
 if(!fiscalMeta?.endYm||!fiscalCurrent){$('fiscalPeriodNote').textContent='今年度の確定済み月はまだありません。';$('fiscalCompareBody').innerHTML='<tr><td colspan="4">年度集計データはありません。</td></tr>';renderFiscalMonthly();return}
 const endMonth=Number(fiscalMeta.endYm.split('-')[1]),monthsLabel='3〜'+endMonth+'月度';
 $('fiscalCurrentHead').textContent=fiscalMeta.fy+'年度 '+monthsLabel;
 $('fiscalPriorHead').textContent=fiscalMeta.priorFy+'年度 '+monthsLabel;
 $('fiscalPeriodNote').textContent=fiscalMeta.fy+'年度 '+fiscalMeta.startYm.replace('-','/')+'〜'+fiscalMeta.endYm.replace('-','/')+'（確定済み '+fiscalCurrent.months+'か月）';
 const fc=fiscalCurrent,fp=fiscalPrior||{};
 const fyRows=[
  ['受注件数',fc.orders,fp.orders,false,'number',!fc.ordersComplete,!fp.ordersComplete],
  ['受注処理能力（件/h）',fc.orderHourlyRate,fp.orderHourlyRate,false,'number',false,false],
  ['送り状期限達成率',fc.deadlineRate,fp.deadlineRate,false,'percent',false,false],
  ['出荷件数',fc.shipments,fp.shipments,false,'number',false,false],
  ['誤出荷PPM（低いほど良い）',fc.ppm,fp.ppm,true,'number',false,false],
  ['48H以内入庫率（平均）',fc.receivingAvg,fp.receivingAvg,false,'percent',fc.receivingCount<fc.months,fp.receivingCount<fp.months],
  ['発送費合計',fc.shipNet,fp.shipNet,true,'yen',false,false],
  ['発送費/件',fc.shipPer,fp.shipPer,true,'yen',false,false],
  ['資材費',fc.materialCost,fp.materialCost,true,'yen',!fc.materialComplete,!fp.materialComplete],
  ['タイミー費',fc.timeeCost,fp.timeeCost,true,'yen',!fc.timeeComplete,!fp.timeeComplete],
  ['OPLH',fc.oplh,fp.oplh,false,'number',false,false]
 ];
 $('fiscalCompareBody').innerHTML=fyRows.map(r=>`<tr><td>${r[0]}</td><td>${fiscalValue(r[1],r[4],r[5])}</td><td>${fiscalValue(r[2],r[4],r[6])}</td><td>${diff(r[1],r[2],r[3],r[4]==='percent')}</td></tr>`).join('');
 renderFiscalMonthly()
}
function renderFiscalMonthly(){
 const fy=fiscalMeta?.fy||fiscalStartYear(companyMonthToday()),rows=fiscalMonthlyBundles||[];
 $('fiscalMonthlyNote').textContent=fy+'年度（'+fy+'年3月度～'+(fy+1)+'年2月度）';
 $('fiscalMonthlyBody').innerHTML=rows.map(b=>{
  const m=b.monthly||{},c=metrics(b),d=orderDeadlineStats(b),exists=!!b.monthly,status=!exists?'未入力':(m.status==='confirmed'?'確定済':'運用中');
  const badgeClass=!exists?'missing':(m.status==='confirmed'?'confirmed':'open');
  const monthNum=Number(b.ym.split('-')[1]);
  return `<tr>
   <td><b>${monthNum}月度</b></td>
   <td><span class="badge ${badgeClass}">${status}</span></td>
   <td>${fmt(n(m.orders))}</td>
   <td>${c.orderHourlyRate!=null?fmt(c.orderHourlyRate,1)+'件/h':'—'}</td>
   <td>${c.pickingHourlyRate!=null?fmt(c.pickingHourlyRate,1)+'件/h':'—'}</td>
   <td>${pct(d.rate)}</td>
   <td>${c.shipments?fmt(c.shipments):'—'}</td>
   <td class="${c.ppm!=null?(c.ppm<=100?'good':'bad'):''}">${fmt(c.ppm,1)}</td>
   <td>${pct(n(m.receiving_rate))}</td>
   <td>${c.shipPer!=null?yen(c.shipPer,2):'—'}</td>
   <td>${fmt(c.oplh,2)}</td>
  </tr>`
 }).join('')
}
async function unlockMonth(){
 const m=currentBundle.monthly||{};if(m.status!=='confirmed')return;
 if(!confirm(currentBundle.ym+'月度のロックを解除しますか？\nデータは変更せず、編集可能な状態にします。修正後は「月度確定」で再ロックしてください。'))return;
 const body={status:'open',confirmed_at:null,updated_at:new Date().toISOString()};
 await rest('logistics_cost_monthly',`owner_id=eq.${user.id}&month_ym=eq.${currentBundle.ym}`,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(body)});
 await loadAll()
}
async function confirmMonth(){const m=currentBundle.monthly||{};if(m.status==='confirmed')return;if(m.origin==='legacy_spreadsheet'){if(!confirm(currentBundle.ym+'月度を再確定してロックしますか？'))return;const body={status:'confirmed',confirmed_at:new Date().toISOString(),updated_at:new Date().toISOString()};await rest('logistics_cost_monthly',`owner_id=eq.${user.id}&month_ym=eq.${currentBundle.ym}`,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(body)});await loadAll();return}const c=metrics(currentBundle);const missing=[];if(m.orders==null)missing.push('受注件数');if(m.complaint_count==null)missing.push('クレーム件数');if(m.receiving_rate==null)missing.push('48H以内入庫率');if(!currentBundle.td.length)missing.push('TimeDesigner');if(!currentBundle.pt.length)missing.push('物流PT');if(currentBundle.shipping.filter(x=>['yamato','sagawa','japanpost'].includes(x.carrier)&&x.adopted_count!=null&&x.net_cost!=null).length<3)missing.push('発送費3社');if(orderDeadlineStats(currentBundle).total===0)missing.push('送り状○/×判定');if(missing.length){alert('未完了: '+missing.join('、'));return}if(!confirm(currentBundle.ym+'月度を確定しますか？'))return;const body={status:'confirmed',confirmed_at:new Date().toISOString(),updated_at:new Date().toISOString()};await rest('logistics_cost_monthly',`owner_id=eq.${user.id}&month_ym=eq.${currentBundle.ym}`,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(body)});await loadAll()}
const TAB_NAMES=['dashboard','monthly','shipping','timedesigner','work','comparison'];
function activateTab(name){
 const tab=TAB_NAMES.includes(name)?name:'dashboard';
 document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x.dataset.tab===tab));
 TAB_NAMES.forEach(t=>$(t+'Tab').classList.toggle('hidden',t!==tab))
}
async function initApp(){$('monthPick').value=companyMonthToday();await loadAll();activateTab(new URLSearchParams(location.search).get('tab')||'dashboard')}

document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>activateTab(b.dataset.tab));
$('importUndoBody').onclick=e=>{const b=e.target.closest('[data-undo-source]');if(b&&!b.disabled)undoImportedSource(b.dataset.undoSource)};
$('loginBtn').onclick=login;$('logoutBtn').onclick=logout;$('reloadBtn').onclick=async()=>{await flushOrderAutoSave();await loadAll()};$('monthPick').onchange=async()=>{await flushOrderAutoSave();await loadAll()};$('prevMonthBtn').onclick=async()=>{await flushOrderAutoSave();$('monthPick').value=shiftYm($('monthPick').value,-1);await loadAll()};$('nextMonthBtn').onclick=async()=>{await flushOrderAutoSave();$('monthPick').value=shiftYm($('monthPick').value,1);await loadAll()};$('saveMonthlyBtn').onclick=saveMonthly;$('unlockBtn').onclick=unlockMonth;$('confirmBtn').onclick=confirmMonth;$('tdImportBtn').onclick=importTimeDesigner;$('wmsImportBtn').onclick=importWms;$('wmsSupplementImportBtn').onclick=importWmsSupplement;$('autoPackImportBtn').onclick=importAutoPacking;$('sagawaImportBtn').onclick=importSagawa;$('yamatoImportBtn').onclick=importYamato;$('japanPostImportBtn').onclick=importJapanPost;
async function restoreLogin(){session=loadSession();if(session?.refresh_token){try{if(!session?.access_token||accessTokenNearExpiry())await refreshSession();user=await req('/auth/v1/user');showApp();await initApp();return}catch(e){console.warn('session restore failed',e)}}saveSession(null);session=null;user=null;showApp()}
setInterval(()=>{if(session?.refresh_token&&accessTokenNearExpiry())refreshSession()},5*60*1000);
window.addEventListener('online',()=>{if(session?.refresh_token)refreshSession()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&session?.refresh_token&&accessTokenNearExpiry())refreshSession()});
restoreLogin();


async function importComplaintOrderMap(){
 const input=$('complaintMapFile'),message=$('complaintMapMessage'),button=$('complaintMapBtn'),file=input.files?.[0];
 if(!file){message.dataset.importStatus='error';message.textContent='ピッキング照会CSVを選択してください。';return}
 button.disabled=true;message.dataset.importStatus='validating';message.textContent='CSVを確認しています…';
 let saving=false;
 try{
  let headers=null,index=null,sourceRows=0;const grouped=new Map();
  await streamShiftJisLines(file,line=>{
   if(!headers){headers=DailyImportPlan.headers(line);index={date:headers.indexOf('出荷日'),slip:headers.indexOf('出荷伝票No'),order:headers.indexOf('伝票備考7'),alternate:headers.indexOf('伝票備考9')};if([index.date,index.slip,index.order].some(x=>x<0))throw Error('出荷日・出荷伝票No・伝票備考7が必要です。');return}
   const row=DailyImportPlan.csvRow(line,headers.length),date=DailyImportPlan.calendarDate(row[index.date]),slip=String(row[index.slip]||'').trim(),primaryOrder=String(row[index.order]||'').trim(),alternate=String(index.alternate>=0?row[index.alternate]||'':'').trim(),order=primaryOrder||(/^\d{3}-\d{7}-\d{7}$/.test(alternate)?alternate:'');sourceRows++;
   if(!slip||!order)throw Error('注文番号または出荷伝票Noが空の明細があります。元データをご確認ください。');
   grouped.set(JSON.stringify([date,slip,order]),{ship_date:date,slip_no:slip,ec_order_no:order});
  });
  const rows=[...grouped.values()],dates=[...new Set(rows.map(r=>r.ship_date))].sort();if(!rows.length)throw Error('CSVに明細がありません。');
  if(!confirm('対象出荷日：'+dates.join('、')+'\n'+sourceRows.toLocaleString()+'明細 / '+rows.length.toLocaleString()+'組\n\n各日の全明細を含むことを確認してください。対象日の対応データを更新します。')){message.dataset.importStatus='cancelled';message.textContent='取込を中止しました。';return}
  message.dataset.importStatus='saving';message.textContent='保存しています…';saving=true;
  await rest('rpc/complaint_replace_order_slips','',{method:'POST',body:JSON.stringify({p_dates:dates,p_rows:rows})});
  saving=false;message.dataset.importStatus='success';message.className='message ok';message.textContent='取込完了：'+dates.join('、')+' / '+rows.length.toLocaleString()+'組';
 }catch(e){message.dataset.importStatus=saving?'unknown':'error';message.className='message bad';message.textContent=saving?'保存結果を確認できません。取込状況を確認してください。':e.message}
 finally{button.disabled=false}
}
$('complaintMapBtn').onclick=importComplaintOrderMap;
