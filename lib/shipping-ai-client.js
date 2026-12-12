'use strict';
const {selectAggregates}=require('./shipping-ai-data');
// The caller must fetch the snapshot for the authenticated owner and enforce a durable quota.
function buildRequest(snapshot,model){
 if(typeof model!=='string'||!/^[-a-zA-Z0-9._]{1,80}$/.test(model))throw Error('model not configured');
 const aggregates=selectAggregates(snapshot);
 return {model,store:false,max_output_tokens:3000,reasoning:{effort:'low'},instructions:'あなたは物流の分析補助です。提供された集計値だけを根拠に日本語で分析してください。事実、仮説、未確認事項、次に確認することを区別し、欠損をゼロと扱わず、因果関係を断定しないでください。数値の出典（日付・項目）を示し、個人を推測しないでください。必要人時は予測件数÷目標OPLH×(1＋安全余裕率÷100)で計算し、条件が欠ける場合は未判定としてください。実績と予測は同じ日付で両方が存在する日を比較し、予測の取得時点は未確認なら断定しないでください。文章は読みやすい平文で記載し、Markdown記号や表は使わないでください。',input:JSON.stringify(aggregates)};
}
function responseText(body){if(!body||body.status!=='completed'||!Array.isArray(body.output))throw Error('analysis incomplete');const texts=[];for(const item of body.output){if(item.type!=='message'||!Array.isArray(item.content))continue;for(const c of item.content)if(c.type==='output_text'&&typeof c.text==='string')texts.push(c.text)}if(!texts.length)throw Error('empty analysis');return texts.join('\n').slice(0,12000)}
module.exports={buildRequest,responseText};
