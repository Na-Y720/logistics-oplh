'use strict';
const crypto=require('node:crypto');
const ORIGIN='https://logistics-oplh.vercel.app';
const PATH='/api/chatwork/task-test';
const COOKIE='__Host-chatwork_task_test';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eq=(a,b)=>crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(),crypto.createHash('sha256').update(String(b)).digest());
const sign=(v,key)=>crypto.createHmac('sha256',key).update('chatwork-task-test:'+v).digest('base64url');
const cookie=(v,age)=>COOKIE+'='+v+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age;
function page(res,status,title,body){return res.status(status).send('<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><h1>'+esc(title)+'</h1>'+body+'</html>');}
function fail(res,status,msg){return page(res,status,'Chatwork タスク登録テスト', '<p>'+esc(msg)+'</p><p><a href="'+PATH+'">戻る</a></p>');}
const reasons={delay:{unknown:'入荷未定のためおろしました。'},discontinued:{ended:'終了のためおろしました。',none:'入荷予定なしのためおろしました。'}};
const names={delay:'遅延商品連絡用',discontinued:'廃番商品連絡用'};
const day=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
function formCookie(res,key){
 const nonce=crypto.randomBytes(32).toString('base64url'), value=nonce+'.'+(Date.now()+600000);
 res.setHeader('Set-Cookie',cookie(value+'.'+sign(value,key),600));
 return '<input type="hidden" name="nonce" value="'+esc(nonce)+'">';
}
function field(k,v){return '<input type="hidden" name="'+esc(k)+'" value="'+esc(v)+'">';}
function password(){return '<p><label>セットアップキー <input type="password" name="key" required autocomplete="off"></label></p>';}
function verifyForm(req,key,body){
 const raw=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
 const [nonce,expiry,signature,...extra]=raw.split('.');
 return !!(!extra.length&&nonce&&expiry&&signature&&/^\d{13}$/.test(expiry)&&Number(expiry)>=Date.now()&&eq(sign(nonce+'.'+expiry,key),signature)&&typeof body.nonce==='string'&&eq(body.nonce,nonce)&&typeof body.key==='string'&&eq(body.key,key));
}
function clean(v,max){return typeof v==='string'&&v.trim().length>0&&v.trim().length<=max&&!/[\u0000-\u001f\u007f\[\]]/.test(v.trim())?v.trim():null;}
function payload(b){
 const sku=clean(b.sku,100), name=clean(b.name,300), kind=b.kind, reason=b.reason;
 if(!sku||!name||!['delay','discontinued'].includes(kind)||!Object.hasOwn(reasons[kind],reason)||b.zero!=='yes')return null;
 return {sku,name,kind,reason};
}
function textBody(p){return p.sku+'\n'+p.name+'\n'+reasons[p.kind][p.reason];}
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Referrer-Policy','same-origin');
 res.setHeader('Content-Security-Policy',"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Type','text/html; charset=utf-8');
 const {CHATWORK_API_TOKEN:token,CHATWORK_DELAY_ROOM_ID:delay,CHATWORK_DISCONTINUED_ROOM_ID:discontinued,CHATWORK_BUYER_ID:buyer,SMAREGI_SETUP_KEY:key}=process.env;
 if(!token||!key||key.length<32||![delay,discontinued,buyer].every(v=>typeof v==='string'&&/^\d+$/.test(v)))return fail(res,503,'環境変数が未設定です');
 if(req.method==='GET'){
  return page(res,200,'Chatwork タスク登録テスト（1 SKU）','<p>実際の未報告商品でテストします。確認画面までは送信されません。スマレジECの在庫は変更しません。</p><form method="post" action="'+PATH+'">'+formCookie(res,key)+field('action','preview')+password()+'<p><label>区分 <select name="kind"><option value="delay">遅延</option><option value="discontinued">廃番</option></select></label></p><p><label>理由 <select name="reason"><option value="unknown">入荷未定（遅延）</option><option value="ended">終了（廃番）</option><option value="none">入荷予定なし（廃番）</option></select></label></p><p><label>SKU <input name="sku" required maxlength="100"></label></p><p><label>商品SKU名 <input name="name" required maxlength="300" size="60"></label></p><p><label><input type="checkbox" name="zero" value="yes" required>スマレジECの在庫0処理が完了しており、未報告である</label></p><button type="submit">内容を確認（まだ送信しない）</button></form>');
 }
 if(req.method!=='POST')return fail(res,405,'GET/POSTのみ対応');
 const origin=req.headers.origin,site=req.headers['sec-fetch-site'];
 if((origin&&origin!=='null'&&origin!==ORIGIN)||(site&&site!=='same-origin'&&site!=='none'))return fail(res,403,'不正な送信元です');
 const input=Buffer.isBuffer(req.body)?req.body.toString('utf8'):req.body;
 const b=typeof input==='string'?Object.fromEntries(new URLSearchParams(input)):input||{};
 res.setHeader('Set-Cookie',cookie('',0));
 if(!verifyForm(req,key,b))return fail(res,403,'キーまたはフォーム有効期限を確認してください');
 const p=payload(b);
 if(!p)return fail(res,400,'SKU・商品名・区分と理由の組み合わせ・在庫0確認を確認してください');
 const room=p.kind==='delay'?delay:discontinued;
 if(b.action==='preview'){
  const stamp=day();
  const proof=sign(JSON.stringify([p,stamp,room,buyer]),key);
  return page(res,200,'送信前確認','<p>送信先：'+esc(names[p.kind])+'／担当者ID：'+esc(buyer)+'／期限：'+esc(stamp)+'（日本時間）</p><pre>'+esc(textBody(p))+'</pre><p>次のボタンで本物のタスクが1件登録されます。テスト用の架空商品は登録しないでください。</p><form method="post" action="'+PATH+'">'+formCookie(res,key)+field('action','send')+field('sku',p.sku)+field('name',p.name)+field('kind',p.kind)+field('reason',p.reason)+field('zero','yes')+field('stamp',stamp)+field('proof',proof)+password()+'<p>APIで確認できる未完了タスクは最大100件です。上限に達している場合、全件の重複確認はできません。</p><p><label><input type="checkbox" name="manual_duplicate_check" value="yes">Chatworkで対象SKUを検索し、今回の報告が未登録であることを確認しました（100件上限時に必要）</label></p><button type="submit">実際にChatworkへ1件登録する</button></form><p><a href="'+PATH+'">中止</a></p>');
 }
 if(b.action!=='send'||b.stamp!==day()||typeof b.proof!=='string'||!eq(b.proof,sign(JSON.stringify([p,b.stamp,room,buyer]),key)))return fail(res,400,'送信内容または日付が変わりました。最初から確認してください');
 const headers={'X-ChatWorkToken':token,Accept:'application/json'};
 const url='https://api.chatwork.com/v2/rooms/'+room+'/tasks';
 let stage='check';
 try{
  const check=await fetch(url+'?status=open&account_id='+encodeURIComponent(buyer),{headers,redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!check.ok)return fail(res,502,'既存タスク確認に失敗しました。HTTP '+check.status+'。送信していません。');
  const rows=check.status===204?[]:await check.json();
  if(!Array.isArray(rows))return fail(res,502,'既存タスク確認の応答が不正です。送信していません。');
  if(rows.some(x=>String(x.body||'').split(/\r?\n/)[0].trim()===p.sku))return fail(res,409,'同一SKUの未完了タスクが見つかりました。送信していません。');
  if(rows.length>=100&&b.manual_duplicate_check!=='yes')return fail(res,409,'APIの取得上限100件に達しました。ChatworkでSKUを検索し、未報告であることを確認してから再実行してください。送信していません。');
  if(b.stamp!==day())return fail(res,409,'日付が変わりました。最初から確認してください。送信していません。');
  stage='send';
  const limit=Math.floor(Date.parse(b.stamp+'T23:59:59+09:00')/1000);
  const reply=await fetch(url,{method:'POST',headers:{...headers,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({body:textBody(p),to_ids:buyer,limit:String(limit),limit_type:'date'}),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!reply.ok)return fail(res,502,'登録応答 HTTP '+reply.status+'。再送前にChatworkで登録状況を確認してください。');
  const result=await reply.json();
  if(!Array.isArray(result.task_ids)||result.task_ids.length!==1)return fail(res,502,'登録結果が不明です。再送せずChatworkを確認してください。');
  return page(res,200,'Chatwork タスク登録成功','<p>送信先：'+esc(names[p.kind])+'／期限：'+esc(b.stamp)+'／タスクID：'+esc(result.task_ids[0])+'</p><pre>'+esc(textBody(p))+'</pre><p>Chatworkでタスクをご確認ください。スマレジECの変更は行っていません。</p>');
 }catch{return fail(res,502,stage==='send'?'送信結果が不明です。再送せずChatworkを確認してください。':'既存タスク確認中に通信エラーが発生しました。送信していません。');}
};
