const SB_URL='https://qfcgxefymdodjrprhfvu.supabase.co';
const SB_KEY='sb_publishable_KzELBvq1CkhnHL_CXN99GA_5-an2G6m';
const SESSION_KEY='logistics_monthly_oplh_session_v1';

let session=null,user=null,refreshPromise=null;
function saveSession(s){session=s;if(s)localStorage.setItem(SESSION_KEY,JSON.stringify(s));else localStorage.removeItem(SESSION_KEY)}
function loadSession(){try{return JSON.parse(localStorage.getItem(SESSION_KEY)||'null')}catch{return null}}
function accessTokenNearExpiry(){const exp=Number(session?.expires_at||0);return !!(exp&&Date.now()>=(exp*1000-5*60*1000))}
async function refreshSession(){if(refreshPromise)return refreshPromise;if(!session?.refresh_token)return false;refreshPromise=(async()=>{try{const res=await fetch(SB_URL+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:SB_KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:session.refresh_token})});const d=await res.json().catch(()=>null);if(!res.ok||!d?.access_token)return false;saveSession(d);user=d.user||user;return true}catch{return false}finally{refreshPromise=null}})();return refreshPromise}
async function req(path,opt={}){const{skipRefresh=false,...fo}=opt;if(!skipRefresh&&session?.refresh_token&&(!session?.access_token||accessTokenNearExpiry())&&!path.includes('grant_type='))await refreshSession();const headers={apikey:SB_KEY,'Content-Type':'application/json',...(fo.headers||{})};if(session?.access_token)headers.Authorization='Bearer '+session.access_token;let res=await fetch(SB_URL+path,{...fo,headers});if(res.status===401&&!skipRefresh&&session?.refresh_token&&!path.includes('grant_type=')){if(await refreshSession())return req(path,{...fo,skipRefresh:true})}const txt=await res.text();let data=null;try{data=txt?JSON.parse(txt):null}catch{data=txt}if(!res.ok)throw new Error(data?.message||data?.error_description||data?.error||('HTTP '+res.status));return data}

// Authentication helpers are copied from the existing WMS app below during authoring.
'use strict';
const ui=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const F=ShippingAgent.fmt;let runs=[],selected=null;
function today(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function show(){const on=!!user;ui('authView').hidden=on;ui('appView').hidden=!on;ui('logoutBtn').hidden=!on;ui('userLabel').textContent=user?.email||'';if(!on){selected=null;runs=[];ui('report').hidden=true;ui('aiReport').textContent='';}}
function stamp(x){return new Date(x).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});}
function render(r){
 selected=r;ui('aiReport').textContent='';ui('aiStatus').textContent='';ui('runMeta').textContent=r?stamp(r.created_at)+' JST / '+(r.trigger_kind==='scheduled'?'定期':'手動')+' / 集計版 '+r.version:'';
 ui('report').hidden=!r||r.status!=='ready';if(!r)return;
 if(r.status!=='ready'){ui('historyError').textContent='この実行は失敗しました（'+r.error_code+'）。最新データで再実行してください。';return;}
 ui('historyError').textContent='';const s=r.snapshot,a=ShippingAgent.analyze(s),f=a.forecast[0];
 ui('kpis').innerHTML=[['前日出荷実績',a.yesterday?F(a.yesterday.actual,0)+' 件':'未登録','forecast365_daily'],['当日の出荷予測',f&&f.final_forecast!==null?F(f.final_forecast,0)+' 件':'未登録','既存の最終予測'],['当日の必要人時',f&&f.required!==null?F(f.required)+' h':'未判定','月度の目標OPLHと安全余裕']].map(([title,value,source])=>'<div class="kpi">'+esc(title)+'<strong>'+esc(value)+'</strong><small>'+esc(source)+'</small></div>').join('');
 ui('alerts').innerHTML=a.alerts.length?a.alerts.map(x=>'<article class="notice"><strong>優先'+x.priority+' · '+esc(x.title)+'</strong><p>'+esc(x.evidence)+'</p><small>根拠: '+esc(x.source)+'</small></article>').join(''):'<p>取得したデータの範囲では設定したルールに該当する異常はありません。データの完全性を保証する表示ではありません。</p>';
 ui('forecastBody').innerHTML=a.forecast.map(x=>'<tr><td>'+esc(x.date)+'<br>'+esc(x.event_type||'未登録')+'</td><td>'+F(x.final_forecast,0)+'</td><td>'+F(x.average,0)+'</td><td>'+(x.lo===null?'未判定':F(x.lo,0)+'〜'+F(x.hi,0))+' / '+x.samples+'日</td><td>'+F(x.required)+'</td><td>'+F(x.secured)+'</td><td class="'+(x.gap<0?'bad':'')+'">'+F(x.gap)+'</td><td>'+(x.shift_rows?F(x.people,0):'未登録')+'</td></tr>').join('');
 ui('monthBody').innerHTML=a.months.map(x=>'<tr><td>'+esc(x.ym)+'</td><td>'+esc(x.period_start)+'〜'+esc(x.period_end)+'</td><td>'+F(x.shipments,0)+'</td><td>'+F(x.hours)+'</td><td>'+F(x.oplh,2)+(x.legacy?'（旧資料）':'')+'</td><td>'+(x.complete?'確定':'未確定・参考')+'</td></tr>').join('');
 const labels={picking:'ピッキング',stock_move:'在庫移動',shipping_check:'出荷検品',adjustment_out:'調整出庫',receiving:'入庫',receiving_check:'入荷検品',pass_sort:'パスソート',total_picking:'トータル回収',hand_pack:'手梱包',auto_pack:'自動梱包'};
 const activityKeys=[...new Set([...(s.activities||[]),...(s.times||[])].map(x=>x.month+'|'+x.activity_key))].sort();
 ui('activityBody').innerHTML=activityKeys.map(k=>{const[month,act]=k.split('|'),x=s.activities.find(z=>z.month===month&&z.activity_key===act),t=s.times.find(z=>z.month===month&&z.activity_key===act);return '<tr><td>'+esc(month+' / '+(labels[act]||act))+'</td><td>'+F(x?.actions,0)+'</td><td>'+F(x?.quantity,0)+'</td><td>'+F(x?.days,0)+'</td><td>'+F(x?.monthly_supplements,0)+'</td><td>'+F(t?.hours)+'</td></tr>';}).join('');
 ui('proposals').innerHTML=a.proposals.length?a.proposals.map(x=>'<article class="proposal"><h3>'+esc(x.title)+'</h3><p>根拠: '+esc(x.evidence)+'</p><p>担当: '+esc(x.owner)+' / 時期: '+esc(x.timing)+'</p><small>'+esc(x.source)+'</small></article>').join(''):'<p>ルールに基づく追加提案はありません。</p>';
 ui('sources').innerHTML=a.freshness.map(x=>'<p><b>'+esc(x.source)+'</b> 最新対象日 '+esc(x.latest||'未取得')+' / '+esc(x.table)+'</p>').join('');
 ui('limitations').innerHTML=a.limitations.map(x=>'<li>'+esc(x)+'</li>').join('');
}
async function load(){
 const uid=user.id;const [history,settings]=await Promise.all([req('/rest/v1/shipping_agent_runs?owner_id=eq.'+uid+'&select=*&order=created_at.desc&limit=60'),req('/rest/v1/shipping_agent_settings?owner_id=eq.'+uid+'&select=*')]);
 if(user?.id!==uid)return;runs=history||[];ui('historySelect').innerHTML=runs.length?runs.map(x=>'<option value="'+esc(x.id)+'">'+esc(stamp(x.created_at)+' / '+x.analysis_date+' / '+(x.trigger_kind==='scheduled'?'定期':'手動')+' / '+x.status)+'</option>').join(''):'<option value="">履歴なし：最新データで分析してください</option>';
 ui('scheduleEnabled').checked=settings?.[0]?.enabled??false;ui('scheduleHour').value=settings?.[0]?.hour_jst??7;render(runs[0]||null);
}
async function action(btn,fn){btn.disabled=true;try{await fn();}catch(e){ui('status').textContent='処理できませんでした: '+e.message;ui('status').className='error';}finally{btn.disabled=false;}}
ui('loginForm').onsubmit=async e=>{e.preventDefault();await action(ui('loginBtn'),async()=>{ui('authError').textContent='';try{const d=await req('/auth/v1/token?grant_type=password',{method:'POST',skipRefresh:true,body:JSON.stringify({email:ui('email').value.trim(),password:ui('password').value})});saveSession(d);user=d.user;ui('password').value='';show();await load();}catch(err){ui('authError').textContent=err.message;}});};
ui('logoutBtn').onclick=async()=>{try{await req('/auth/v1/logout',{method:'POST'});}catch{}saveSession(null);user=null;show();};
ui('runBtn').onclick=()=>action(ui('runBtn'),async()=>{ui('status').className='';ui('status').textContent='データを照合し、分析履歴を保存しています…';const r=await req('/rest/v1/rpc/shipping_agent_run',{method:'POST',body:JSON.stringify({p_date:ui('analysisDate').value})});await load();render(r);ui('historySelect').value=r.id;ui('status').textContent='分析履歴を保存しました。業務データは変更していません。';});
ui('aiBtn').onclick=()=>action(ui('aiBtn'),async()=>{
 if(!selected||selected.status!=='ready'){ui('aiStatus').textContent='先に分析履歴を選択してください。';return}
 if(!confirm('選択した分析の集計値を外部AIへ送信します。氏名やメールアドレスは送信しません。実行しますか？'))return;
 ui('aiStatus').textContent='AIが集計値を調査しています…';ui('aiReport').textContent='';
 if(accessTokenNearExpiry())await refreshSession();
 try{const response=await fetch('/api/shipping-ai',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({run_id:selected.id})});const result=await response.json();if(!response.ok)throw Error(result.error||'AI調査に失敗しました');ui('aiReport').textContent=result.report;ui('aiStatus').textContent='調査が完了しました。内容は根拠を確認してご利用ください。'}catch(e){ui('aiStatus').textContent=e.message}
});
ui('reloadBtn').onclick=()=>action(ui('reloadBtn'),async()=>{await load();ui('status').className='';ui('status').textContent='最新の履歴を読み込みました。';});
ui('historySelect').onchange=()=>{try{render(runs.find(x=>x.id===ui('historySelect').value));}catch(e){ui('historyError').textContent=e.message;}};
ui('saveSchedule').onclick=()=>action(ui('saveSchedule'),async()=>{await req('/rest/v1/shipping_agent_settings?on_conflict=owner_id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates'},body:JSON.stringify({owner_id:user.id,enabled:ui('scheduleEnabled').checked,hour_jst:+ui('scheduleHour').value,updated_at:new Date().toISOString()})});ui('scheduleStatus').textContent=ui('scheduleEnabled').checked?'毎日 '+ui('scheduleHour').value+':05（日本時間）に集計します。':'定期実行を停止しました。';});
ui('analysisDate').value=today();ui('analysisDate').max=today();ui('scheduleHour').innerHTML=Array.from({length:24},(_,h)=>'<option value="'+h+'">'+String(h).padStart(2,'0')+':05</option>').join('');
(async()=>{session=loadSession();if(session){try{if(accessTokenNearExpiry())await refreshSession();user=await req('/auth/v1/user');}catch{saveSession(null);user=null;}}show();if(user)await action(ui('reloadBtn'),load);})();
window.addEventListener('storage',e=>{if(e.key===SESSION_KEY&&!e.newValue){session=null;user=null;show();}});


