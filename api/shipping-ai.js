'use strict';
const {buildRequest,responseText}=require('../lib/shipping-ai-client');
const SB='https://qfcgxefymdodjrprhfvu.supabase.co';
const SB_KEY='sb_publishable_KzELBvq1CkhnHL_CXN99GA_5-an2G6m';
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'POSTのみ対応しています'});
 if(process.env.SHIPPING_AI_ENABLED!=='true'||!process.env.OPENAI_API_KEY||!process.env.SHIPPING_AI_MODEL)return res.status(503).json({error:'AI連携の設定が完了していません'});
 const token=(req.headers.authorization||'').match(/^Bearer ([A-Za-z0-9._~-]+)$/)?.[1];
 const runId=req.body?.run_id;
 if(!token||typeof runId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(runId))return res.status(400).json({error:'ログインと分析履歴を確認してください'});
 const headers={apikey:SB_KEY,Authorization:'Bearer '+token};
 let stage='history';try{
  const runs=await fetch(SB+'/rest/v1/shipping_agent_runs?id=eq.'+runId+'&select=status,snapshot',{headers,signal:AbortSignal.timeout(10000)});
  if(!runs.ok)return res.status(401).json({error:'認証を確認してください'});
  const records=await runs.json();if(records.length!==1||records[0].status!=='ready')return res.status(404).json({error:'分析履歴が見つかりません'});
  const payload=buildRequest(records[0].snapshot,process.env.SHIPPING_AI_MODEL);
  const target=process.env.SHIPPING_AI_ENDPOINT||'https://api.openai.com/v1/responses';
  const url=new URL(target);if(url.protocol!=='https:'||url.username||url.password||url.hash)throw Error('invalid endpoint');
  stage='quota';const claim=await fetch(SB+'/rest/v1/rpc/shipping_agent_claim_ai',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(10000)});
  if(!claim.ok)return res.status(503).json({error:'実行回数を確認できません'});
  if(await claim.json()!==true)return res.status(429).json({error:'AI調査は24時間に12回までです'});
  stage='openai_request';const answer=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(45000)});
  if(!answer.ok){console.error('shipping_ai_upstream_status',answer.status);return res.status(502).json({error:'AIへの接続に失敗しました。設定と利用状況を確認してください'})}
  stage='openai_response';const data=await answer.json();
  if(data.status!=='completed'){const reason=['max_output_tokens','content_filter'].includes(data.incomplete_details?.reason)?data.incomplete_details.reason:'other';console.error('shipping_ai_incomplete',reason);return res.status(502).json({error:'AIの回答が途中で終わりました。もう一度お試しください'})}
  return res.status(200).json({report:responseText(data)});
 }catch(e){console.error('shipping_ai_failure',stage,['TimeoutError','AbortError','TypeError'].includes(e?.name)?e.name:'Error');return res.status(502).json({error:'AIの調査を完了できませんでした。しばらくしてから確認してください'})}
};
