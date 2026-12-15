'use strict';
const crypto = require('node:crypto');
const BASE = 'https://asp754.assist-tencho.com/suteteko';
const CALLBACK = 'https://logistics-oplh.vercel.app/api/smaregi/callback';
const COOKIE = '__Host-smaregi_setup';
const FORM_COOKIE = '__Host-smaregi_form';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hash = s => crypto.createHash('sha256').update(String(s)).digest();
const equal = (a,b) => crypto.timingSafeEqual(hash(a),hash(b));
const sign = (s, key) => crypto.createHmac('sha256',key).update(s).digest('base64url');
const cookie = (value,age,name=COOKIE) => name+'='+value+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax';
function page(res,status,title,body){
  return res.status(status).send('<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><h1>'+esc(title)+'</h1>'+body+'</html>');
}
function fail(res,msg,status=400){return page(res,status,'接続テスト未完了','<p>'+esc(msg)+'</p><p><a href="/api/smaregi/callback">テスト画面に戻る</a></p>');}
function getCookie(req,name=COOKIE){
  return (req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||'';
}
function config(){
  const {SMAREGI_CLIENT_ID:id,SMAREGI_CLIENT_SECRET:secret,SMAREGI_REDIRECT_URI:redirect,SMAREGI_SETUP_KEY:key}=process.env;
  if(!id||!secret||redirect!==CALLBACK||!key||key.length<32)return null;
  return {id,secret,redirect,key:sign('smaregi-setup-v1',secret+'\n'+key),setup:key};
}
module.exports=async function(req,res){
  res.setHeader('Cache-Control','no-store, max-age=0');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'none'; form-action 'self' https://asp754.assist-tencho.com; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader('Content-Type','text/html; charset=utf-8');
  const c=config();
  if(!c)return fail(res,'接続テストの環境変数が未設定です。',503);
  const q=req.query||{};
  if(req.method==='POST'){
    const origin=req.headers.origin;
    const site=req.headers['sec-fetch-site'];
    if((origin&&origin!=='null'&&origin!==new URL(CALLBACK).origin)||(site&&site!=='same-origin'&&site!=='none'))return fail(res,'不正な送信元です。',403);
    const body=typeof req.body==='string'?Object.fromEntries(new URLSearchParams(req.body)):req.body||{};
    const form=getCookie(req,FORM_COOKIE).split('.');
    res.setHeader('Set-Cookie',cookie('',0,FORM_COOKIE));
    if(form.length!==3||!/^[A-Za-z0-9_-]{43}$/.test(form[0])||!/^\d{13}$/.test(form[1])||Number(form[1])<Date.now()||!equal(sign('form:'+form[0]+'.'+form[1],c.key),form[2])||typeof body.form_nonce!=='string'||!equal(body.form_nonce,form[0]))return fail(res,'フォームの有効期限または認証状態を確認してください。テスト画面から再実行してください。',403);
    if(typeof body.setup_key!=='string'||!equal(body.setup_key,c.setup))return fail(res,'セットアップキーが一致しません。',403);
    const sku=typeof body.sku==='string'?body.sku.trim():'';
    if(!sku||sku.length>100||/[\x00-\x1f\x7f]/.test(sku))return fail(res,'SKUコードを確認してください。');
    const state=crypto.randomBytes(32).toString('base64url');
    const data=Buffer.from(JSON.stringify({state,sku,expires:Date.now()+600000})).toString('base64url');
    res.setHeader('Set-Cookie',[cookie('',0,FORM_COOKIE),cookie(data+'.'+sign(data,c.key),600)]);
    const params=new URLSearchParams({client_id:c.id,redirect_uri:c.redirect,response_type:'code',state});
    return res.redirect(303,BASE+'/api/oauth/authorize.php?'+params);
  }
  if(req.method!=='GET')return fail(res,'GET/POSTのみ対応しています。',405);
  if(q.code===undefined&&q.error===undefined&&q.state===undefined){
    res.setHeader('Referrer-Policy','same-origin');
    const nonce=crypto.randomBytes(32).toString('base64url');
    const form=nonce+'.'+(Date.now()+600000);
    res.setHeader('Set-Cookie',cookie(form+'.'+sign('form:'+form,c.key),600,FORM_COOKIE));
    return page(res,200,'スマレジEC 読み取り専用接続テスト','<p>在庫変更、Chatwork登録、トークン保存は行いません。</p><form method="post" action="/api/smaregi/callback"><input type="hidden" name="form_nonce" value="'+esc(nonce)+'"><p><label>セットアップキー <input type="password" name="setup_key" required autocomplete="off"></label></p><p><label>確認する商品SKUコード <input name="sku" maxlength="100" required></label></p><button type="submit">スマレジECで認証する</button></form>');
  }
  const raw=getCookie(req);
  res.setHeader('Set-Cookie',cookie('',0));
  let saved;
  try{
    const parts=raw.split('.');
    if(parts.length!==2||!equal(sign(parts[0],c.key),parts[1]))throw Error();
    saved=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
    if(saved.expires<Date.now()||typeof q.state!=='string'||!equal(q.state,saved.state))throw Error();
  }catch{return fail(res,'認証状態が無効または期限切れです。初めからやり直してください。',403);}
  if(q.error||typeof q.code!=='string'||!q.code||q.code.length>2048)return fail(res,'スマレジECの認証が完了していません。');
  let stage='token';
  try{
    const tokenResponse=await fetch(BASE+'/api/oauth/token.php',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:c.id,client_secret:c.secret,code:q.code,grant_type:'client_credentials',redirect_uri:c.redirect}),redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!tokenResponse.ok)return fail(res,'トークン取得に失敗しました。HTTP '+tokenResponse.status,502);
    const token=await tokenResponse.json();
    if(typeof token.access_token!=='string'||!token.access_token)return fail(res,'トークン取得結果にアクセストークンがありません。',502);
    stage='search';
    await new Promise(resolve=>setTimeout(resolve,1100));
    const result=await fetch(BASE+'/api/v2/skus/search',{method:'POST',headers:{Authorization:'Bearer '+token.access_token,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({'search_options[product_sku_code]':saved.sku,'response_options[response_type]':'json'}),redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!result.ok)return fail(res,'商品検索に失敗しました。HTTP '+result.status,502);
    const data=await result.json();
    if(data.success!=='ok'||!Array.isArray(data.response?.skus))return fail(res,'商品検索の応答形式または結果が正常ではありません。',502);
    const found=data.response.skus.map(x=>x?.sku).filter(x=>x&&x.product_sku_code===saved.sku&&x.shipper_name==='すててこ株式会社');
    if(found.length!==1)return fail(res,'荷主とSKUが完全一致する商品を1件に特定できませんでした。件数: '+found.length,404);
    const x=found[0];
    return page(res,200,'商品情報取得成功','<dl>'+[['商品SKU ID',x.product_sku_id],['商品SKUコード',x.product_sku_code],['商品SKU名',x.product_sku_name],['実在庫数',x.stock_quantity],['有効在庫数',x.stock_quantity_logical],['モール在庫',x.basic_stock_quantity]].map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v??'未取得')+'</dd>').join('')+'</dl><p>読み取りのみ。実在庫は変更していません。</p>');
  }catch(e){console.error('smaregi_readonly_test_failure',stage);return fail(res,'接続処理に失敗しました。段階: '+stage,502);}
};
