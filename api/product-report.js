'use strict';
const {parse,today,taskBody,deadline,clean}=require('../lib/product-report');
const SB='https://qfcgxefymdodjrprhfvu.supabase.co';
const PUB='sb_publishable_KzELBvq1CkhnHL_CXN99GA_5-an2G6m';
const ORIGIN='https://logistics-oplh.vercel.app';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const id=v=>typeof v==='string'&&/^\d+$/.test(v);
const url=(path,params={})=>SB+path+'?'+new URLSearchParams(params);
const error=(status,message)=>Object.assign(new Error(message),{status});
function obj(body){if(typeof body==='string')try{return JSON.parse(body)}catch{return null}return body;}
async function read(res){const t=await res.text();return t?JSON.parse(t):null;}
async function db(path,params={},opts={}){
 const headers={apikey:process.env.PRODUCT_REPORT_DB_SECRET,'Content-Type':'application/json',...(opts.headers||{})};
 const res=await fetch(url('/rest/v1/'+path,params),{method:opts.method||'GET',headers,body:opts.body===undefined?undefined:JSON.stringify(opts.body),redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!res.ok){if(res.status===409)throw error(409,'同一SKUの処理済みまたは処理中の記録があります');throw error(502,'報告データベースの処理に失敗しました');}
 return read(res);
}
async function authorize(req){
 const token=(req.headers.authorization||'').match(/^Bearer ([A-Za-z0-9._~-]+)$/)?.[1];if(!token)throw error(401,'ログインしてください');
 const r=await fetch(SB+'/auth/v1/user',{headers:{apikey:PUB,Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw error(401,'ログインし直してください');
 const u=await r.json();if(!uuid(u.id))throw error(401,'ユーザー確認に失敗しました');
 const members=await db('product_report_members',{user_id:'eq.'+u.id,select:'user_id',limit:'1'});
 if(!Array.isArray(members)||members.length!==1)throw error(403,'このアプリの利用権限がありません');
 return u;
}
async function active(){const a=await db('product_report_imports',{status:'eq.active',select:'id,expected_count,activated_at,filename',limit:'1'});return a?.[0]||null;}
async function lookup(sku,a){if(!a)return null;const r=await db('product_report_master',{import_id:'eq.'+a.id,sku:'eq.'+sku,select:'sku,name,horizontal,vertical,maker',limit:'1'});return r?.[0]||null;}
function masterRow(row){if(!row||typeof row!=='object')return null;const sku=clean(row.sku,100),name=clean(row.name,300);if(!sku||!name||/[\[\]]/.test(sku))return null;const out={sku,name};for(const [k,n] of [['horizontal',70],['vertical',70],['maker',150]]){const v=row[k];if(v==null||v==='')out[k]='';else{out[k]=clean(v,n);if(out[k]===null)return null;}}return out;}
async function finish(r,status,detail,taskId=null){
 const out=await db('product_report_history',{id:'eq.'+r.id,status:'eq.pending'},{method:'PATCH',headers:{Prefer:'return=representation'},body:{status,detail,task_id:taskId,updated_at:new Date().toISOString()}});
 if(!Array.isArray(out)||out.length!==1)throw error(502,'送信結果の保存に失敗しました。再送せず履歴とChatworkを確認してください');
 return out[0];
}
async function send(b,user){
 const p=parse(b);if(!p)throw error(400,'SKU・商品名・区分・理由・在庫0処理済みを確認してください');
 if(b.confirmed!==true)throw error(400,'送信前の確認が必要です');
 const date=today(),room=p.kind==='delay'?process.env.CHATWORK_DELAY_ROOM_ID:process.env.CHATWORK_DISCONTINUED_ROOM_ID,buyer=process.env.CHATWORK_BUYER_ID,token=process.env.CHATWORK_API_TOKEN;
 if(b.reportDate!==date)throw error(409,'日付が変わりました。再確認してください');
 if(!id(room)||!id(buyer)||!token)throw error(503,'Chatwork設定が未完了です');
 // Acquire the durable reservation before checking or posting. Ambiguous outcomes never retry automatically.
 const rows=await db('product_report_history',{}, {method:'POST',headers:{Prefer:'return=representation'},body:{owner_id:user.id,sku:p.sku,product_name:p.name,variant:p.variant,kind:p.kind,reason:p.reason,reason_text:p.reasonText,report_date:date,status:'pending'}});
 const r=rows?.[0];if(!r?.id)throw error(502,'報告履歴の確保に失敗しました。送信していません');
 const headers={'X-ChatWorkToken':token,Accept:'application/json'},endpoint='https://api.chatwork.com/v2/rooms/'+room+'/tasks';
 let stage='check';
 try{
  const check=await fetch(endpoint+'?status=open&account_id='+encodeURIComponent(buyer),{headers,redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!check.ok)return await finish(r,'failed','既存タスク照合 HTTP '+check.status+'：未送信');
  const tasks=check.status===204?[]:await check.json();
  if(!Array.isArray(tasks))return await finish(r,'failed','既存タスク照合の応答不正：未送信');
  if(tasks.some(x=>String(x.body||'').split(/\r?\n/)[0].trim()===p.sku))return await finish(r,'failed','同一SKUの未完了タスクあり：未送信');
  if(tasks.length>=100&&b.manualDuplicateCheck!==true)return await finish(r,'failed','取得上限100件：Chatworkで未報告を確認してください');
  if(today()!==date)return await finish(r,'failed','日付が変わりました：未送信');
  stage='send';
  const reply=await fetch(endpoint,{method:'POST',headers:{...headers,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({body:taskBody(p),to_ids:buyer,limit:String(deadline(date)),limit_type:'date'}),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!reply.ok){const rejected=[400,401,403,404,429].includes(reply.status);return await finish(r,rejected?'failed':'unknown','登録応答 HTTP '+reply.status+(rejected?'：未送信':'：再送せず要確認'));}
  const result=await reply.json();if(!Array.isArray(result.task_ids)||result.task_ids.length!==1||!/^\d+$/.test(String(result.task_ids[0])))return await finish(r,'unknown','登録結果が不明：再送せず要確認');
  return await finish(r,'sent','登録成功',String(result.task_ids[0]));
 }catch(e){
  try{return await finish(r,stage==='send'?'unknown':'failed',stage==='send'?'送信結果不明：再送せずChatworkを確認':'照合中に通信エラー：未送信');}
  catch{throw error(502,'送信状態を保存できません。再送せず履歴とChatworkを確認してください');}
 }
}
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='POST')return res.status(405).json({error:'POSTのみ対応'});
 if(req.headers.origin&&req.headers.origin!==ORIGIN)return res.status(403).json({error:'送信元が不正です'});
 if(!process.env.PRODUCT_REPORT_DB_SECRET?.startsWith('sb_secret_'))return res.status(503).json({error:'データベースのサーバー接続設定が未完了です'});
 const b=obj(req.body);if(!b||typeof b!=='object')return res.status(400).json({error:'入力が不正です'});
 try{
  const user=await authorize(req);
  if(b.action==='info'){return res.json({master:await active(),reportDate:today()});}
  if(b.action==='history'){
   const q={select:'id,sku,product_name,variant,kind,reason_text,report_date,status,task_id,detail,created_at',order:'created_at.desc',limit:'100'};
   if(b.sku){const sku=clean(b.sku,100);if(!sku)throw error(400,'SKUを確認してください');q.sku='eq.'+sku;}
   return res.json({rows:await db('product_report_history',q)});
  }
  if(b.action==='lookup'){
   if(!Array.isArray(b.skus)||b.skus.length<1||b.skus.length>50||b.skus.some(s=>!clean(s,100)))throw error(400,'1〜50件のSKUを指定してください');
   const a=await active();if(!a)return res.json({master:null,rows:[]});
   // Exact-match query, bounded by the input count and quoted PostgREST values.
   const quoted=s=>'"'+s.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"';
   const rows=await db('product_report_master',{import_id:'eq.'+a.id,sku:'in.('+[...new Set(b.skus)].map(quoted).join(',')+')',select:'sku,name,horizontal,vertical,maker',limit:'50'});
   return res.json({master:a,rows});
  }
  if(b.action==='import-start'){
   const filename=clean(b.filename,255);if(!filename||!Number.isInteger(b.count)||b.count<1||b.count>100000)throw error(400,'ファイル情報が不正です');
   const rows=await db('product_report_imports',{}, {method:'POST',headers:{Prefer:'return=representation'},body:{owner_id:user.id,filename,expected_count:b.count}});
   return res.json({id:rows[0].id});
  }
  if(b.action==='import-append'){
   if(!uuid(b.id)||!Array.isArray(b.rows)||b.rows.length<1||b.rows.length>500)throw error(400,'取込データが不正です');
   const rows=b.rows.map(masterRow);if(rows.some(x=>!x)||new Set(rows.map(x=>x.sku)).size!==rows.length)throw error(400,'SKUまたは商品名に不正・重複があります');
   return res.json({count:await db('rpc/product_report_append',{}, {method:'POST',body:{p_id:b.id,p_owner:user.id,p_rows:rows}})});
  }
  if(b.action==='import-activate'){
   if(!uuid(b.id))throw error(400,'取込IDが不正です');
   const count=await db('rpc/product_report_activate',{}, {method:'POST',body:{p_id:b.id,p_owner:user.id}});
   return res.json({count,master:await active()});
  }
  if(b.action==='send')return res.json({row:await send(b,user)});
  throw error(400,'操作が不正です');
 }catch(e){return res.status(e.status||502).json({error:e.status?e.message:'通信エラー。送信操作の場合は再送せず履歴を確認してください'});}
};
