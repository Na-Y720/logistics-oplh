(function(root){
'use strict';
const num=v=>v===null||v===undefined||v===''?null:(Number.isFinite(Number(v))?Number(v):null);
const day=(d,n=0)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const dow=d=>new Date(d+'T00:00:00Z').getUTCDay();
const sum=a=>a.reduce((s,v)=>s+v,0);
const fmt=(v,d=1)=>num(v)===null?'未判定':Number(v).toLocaleString('ja-JP',{maximumFractionDigits:d});
function analyze(s){
 if(s.version!=='1.0.0')throw new Error('この履歴の分析バージョンには対応していません。');
 const alerts=[],proposals=[];
 const add=(priority,title,evidence,action,source)=>{alerts.push({priority,title,evidence,source});proposals.push({priority,title:action,evidence,source,owner:'出荷管理担当',timing:'本日の配置決定前'});};
 const freshness=(s.freshness||[]).map(x=>({...x,lag:x.latest?Math.round((Date.parse(s.as_of)-Date.parse(x.latest))/86400000):null}));
 for(const x of freshness)if(x.lag===null||x.lag>1)add(1,x.source+'の更新確認',x.latest?'最新対象日 '+x.latest+'（'+x.lag+'日前）':'参照できるデータなし',x.source+'の取込状況を確認し、欠損を解消して再分析する',x.table);
 const valid=(s.actuals||[]).filter(x=>num(x.actual)!==null&&x.actual>=0&&x.date<s.as_of);
 const forecast=(s.future||[]).map(f=>{
  const peers=valid.filter(x=>x.date>=day(s.as_of,-28)&&dow(x.date)===dow(f.date)&&x.event===f.event_type);
  const average=peers.length>=3?Math.round(sum(peers.map(x=>+x.actual))/peers.length):null;
  const lo=peers.length>=3?Math.min(...peers.map(x=>+x.actual)):null,hi=peers.length>=3?Math.max(...peers.map(x=>+x.actual)):null;
  const target=num(f.target_oplh),official=num(f.final_forecast),buffer=num(f.safety_buffer_pct);
  const required=official!==null&&official>=0&&target>0&&buffer!==null?official/target*(1+buffer/100):null;
  const secured=f.shift_rows>0&&f.invalid_schedules===0?(num(f.secured_hours)??(f.people===0?0:null)):null;
  const gap=required!==null&&secured!==null?secured-required:null;
  if(official===null)add(1,f.date+' 予測未登録','forecast365_dailyに確定予測がありません','既存出荷予測アプリで予測を確認する','forecast365_daily');
  if(gap!==null&&gap<0)add(1,f.date+' 人時不足',fmt(required)+'h必要 / '+fmt(secured)+'h確保 / '+fmt(-gap)+'h不足',f.date+'の追加人時 '+fmt(-gap)+'hを検討する（出荷品質を維持）','forecast365_daily / logistics_daily_shifts / logistics_monthly_staffing / logistics_monthly_plans');
  if(secured===null)add(2,f.date+' 配置未判定','シフト未登録または勤務時間・算入設定が不足','シフトと月別勤務設定を確認する','logistics_daily_shifts / logistics_monthly_staffing');
  return {...f,average,lo,hi,samples:peers.length,required,secured,gap};
 });
 const yesterday=valid.find(x=>x.date===day(s.as_of,-1));
 if(yesterday&&num(yesterday.forecast)>0){const deviation=(yesterday.actual-yesterday.forecast)/yesterday.forecast;if(Math.abs(deviation)>=.2)add(1,'前日実績と保存予測の乖離',yesterday.date+' 実績 '+fmt(yesterday.actual,0)+'件 / 保存予測 '+fmt(yesterday.forecast,0)+'件（'+fmt(deviation*100)+'%）','モール別受注・セール終了日・週末受注の翌日波動を照合する。予測は自動補正しない','forecast365_daily');}
 const months=(s.months||[]).map(m=>{
  const values=[m.td_hours,m.pt_hours,m.timee_picking_hours,m.timee_packing_hours].map(num);
  const hours=values.every(x=>x!==null&&x>=0)?sum(values):null;
  const legacy=m.origin==='legacy_spreadsheet'&&num(m.oplh_legacy)!==null;
  const oplh=legacy?num(m.oplh_legacy):(num(m.shipments)!==null&&hours>0?m.shipments/hours:null);
  return {...m,hours,oplh,legacy,complete:m.status==='confirmed'&&m.period_end<s.as_of};
 });
 const comparable=months.filter(m=>m.complete&&m.oplh!==null);
 if(comparable.length>=2){const a=comparable.at(-2),b=comparable.at(-1);if(b.oplh<a.oplh*.9)add(2,'確定月度のOPLH低下',a.ym+' '+fmt(a.oplh)+' → '+b.ym+' '+fmt(b.oplh),'工程別人時・梱包待ち・習熟者の配置を照合し、2週間の改善試行を検討する','logistics_cost_monthly / logistics_shipping_monthly / oplh_timedesigner_daily / logistics_work_time');}
 const completion=valid.filter(x=>x.completed_at),late=completion.filter(x=>x.completed_at>'15:30:00');
 if(late.length)add(2,'15:30以降の出荷完了あり','記録あり '+completion.length+'日中 '+late.length+'日（直近56日）','生産性だけで人員を減らさず、完了時刻と工程間の滞留を確認する','forecast365_daily.completed_at');
 return {forecast,months,alerts:alerts.sort((a,b)=>a.priority-b.priority),proposals:proposals.sort((a,b)=>a.priority-b.priority),freshness,yesterday,completion:{recorded:completion.length,late:late.length},limitations:[
 'AI推論と数値ルール分析は別表示です。ルール結果だけをAIの判断として扱いません。',
 '出荷予測は既存の最終予測を参照。同曜日・同イベントの直近28日平均は独立した参考値で、予測への加算補正ではありません。標本3日未満は表示しません。範囲は実績の最小〜最大で信頼区間ではありません。',
 '過去日を指定した分析も取得時点のDBを参照します。当時の予測精度のバックテストではありません。',
 '月度は前月21日〜当月20日。OPLHは配送件数÷（ピッキング・パスソート・トータル回収・出荷検品・手梱包・自動梱包の人時）。コスト管理と同じ算入範囲で、タイミーは月次入力を使用。旧資料値は別表示します。',
 'WMSの作業回数・商品数量と出荷件数は異なる指標です。月次補完や時間との対象者不一致があるため、工程の回数を総人時で割って生産性とは表示しません。',
 '勤怠・WMSが揃わない日の日次OPLHは未判定。新人教育、機械停止、誤出荷、モール別受注、工程間の滞留は今回のデータでは因果関係を断定できません。'
 ]};
}
const api={analyze,num,fmt,day};if(typeof module!=='undefined')module.exports=api;else root.ShippingAgent=api;
})(typeof globalThis!=='undefined'?globalThis:this);
