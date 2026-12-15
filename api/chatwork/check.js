'use strict';
const crypto=require('node:crypto');
const ORIGIN='https://logistics-oplh.vercel.app';
const PATH='/api/chatwork/check';
const COOKIE='__Host-chatwork_check';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eq=(a,b)=>crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(),crypto.createHash('sha256').update(String(b)).digest());
const sign=(v,key)=>crypto.createHmac('sha256',key).update('chatwork-check:'+v).digest('base64url');
const cookie=(v,age)=>COOKIE+'='+v+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age;
function page(res,status,title,body){return res.status(status).send('<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><h1>'+esc(title)+'</h1>'+body+'</html>');}
function fail(res,status,msg){return page(res,status,'Chatwork 接続確認', '<p>'+esc(msg)+'</p><p><a href="'+PATH+'">戻る</a></p>');}
async function checkRoom(token,room,buyer,label){
  const headers={'X-ChatWorkToken':token,Accept:'application/json'};
  const request=path=>fetch('https://api.chatwork.com/v2/rooms/'+room+path,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(8000)});
  try{
    const a=await request('');
    if(!a.ok)return {label,ok:false,detail:'ルーム取得 HTTP '+a.status};
    const info=await a.json();
    if(String(info.room_id)!==room||info.name!==label)return {label,ok:false,detail:'ルームIDまたは名称が設定と一致しません'};
    const b=await request('/members');
    if(!b.ok)return {label,ok:false,detail:'メンバー取得 HTTP '+b.status};
    const list=await b.json();
    if(!Array.isArray(list))return {label,ok:false,detail:'メンバー取得結果が不正'};
    return {label,ok:list.some(x=>String(x.account_id)===buyer),detail:list.some(x=>String(x.account_id)===buyer)?'ルーム取得・担当者所属確認 OK':'担当者IDが見つかりません'};
  }catch{return {label,ok:false,detail:'通信エラー'};}
}
module.exports=async function(req,res){
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Type','text/html; charset=utf-8');
  const {CHATWORK_API_TOKEN:token,CHATWORK_DELAY_ROOM_ID:delay,CHATWORK_DISCONTINUED_ROOM_ID:discontinued,CHATWORK_BUYER_ID:buyer,SMAREGI_SETUP_KEY:key}=process.env;
  if(!token||!key||key.length<32||![delay,discontinued,buyer].every(v=>typeof v==='string'&&/^\d+$/.test(v)))return fail(res,503,'環境変数が未設定です');
  if(req.method==='GET'){
    const nonce=crypto.randomBytes(32).toString('base64url'), value=nonce+'.'+(Date.now()+600000);
    res.setHeader('Set-Cookie',cookie(value+'.'+sign(value,key),600));
    return page(res,200,'Chatwork 読み取り専用接続確認','<p>タスク登録・メッセージ送信は行いません。</p><form action="'+PATH+'" method="post"><input type="hidden" name="nonce" value="'+esc(nonce)+'"><label>セットアップキー（VercelのSMAREGI_SETUP_KEYに設定した値） <input type="password" name="key" autocomplete="off" required></label><p><button type="submit">接続確認</button></p></form>');
  }
  if(req.method!=='POST')return fail(res,405,'GET/POSTのみ対応');
  const origin=req.headers.origin, site=req.headers['sec-fetch-site'];
  if((origin&&origin!=='null'&&origin!==ORIGIN)||(site&&site!=='same-origin'&&site!=='none'))return fail(res,403,'不正な送信元です');
  const raw=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
  const [nonce,expiry,signature,...extra]=raw.split('.');
  res.setHeader('Set-Cookie',cookie('',0));
  const input=Buffer.isBuffer(req.body)?req.body.toString('utf8'):req.body;
  const body=typeof input==='string'?Object.fromEntries(new URLSearchParams(input)):input||{};
  if(!raw)return fail(res,403,'フォームのCookieが送信されていません。通常のブラウザでテスト画面を開き直してください。');
  if(extra.length||!nonce||!expiry||!signature||!/^\d{13}$/.test(expiry)||Number(expiry)<Date.now()||!eq(sign(nonce+'.'+expiry,key),signature))return fail(res,403,'フォームの有効期限切れ、または認証状態が変わりました。テスト画面を開き直してください。');
  if(typeof body.nonce!=='string'||!eq(body.nonce,nonce))return fail(res,403,'フォーム送信内容が一致しません。テスト画面を開き直してください。');
  if(typeof body.key!=='string'||!eq(body.key,key))return fail(res,403,'セットアップキーが一致しません。Vercelに登録した値（パスワード）を入力してください。');
  const results=await Promise.all([checkRoom(token,delay,buyer,'遅延商品連絡用'),checkRoom(token,discontinued,buyer,'廃番商品連絡用')]);
  return page(res,results.every(x=>x.ok)?200:502,results.every(x=>x.ok)?'Chatwork 接続成功':'Chatwork 接続確認未完了','<ul>'+results.map(x=>'<li>'+esc(x.label)+'：'+esc(x.detail)+'</li>').join('')+'</ul><p>投稿・タスク登録は行っていません。</p><p><a href="'+PATH+'">戻る</a></p>');
};
