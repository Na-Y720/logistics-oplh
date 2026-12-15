'use strict';
const reasons={delay:{unknown:'入荷未定のためおろしました。',scheduled:null,other:null},discontinued:{ended:'終了のためおろしました。',none:'入荷予定なしのためおろしました。',other:null}};
const clean=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max&&!/[\u0000-\u001f\u007f]/.test(v.trim())?v.trim():null;
const today=(now=Date.now())=>new Date(now+9*3600000).toISOString().slice(0,10);
function validDate(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;}
function parse(b){
 if(!b||typeof b!=='object'||!['delay','discontinued'].includes(b.kind)||typeof b.reason!=='string'||!Object.hasOwn(reasons[b.kind],b.reason)||b.zero!==true)return null;
 const sku=clean(b.sku,100),name=clean(b.name,300),variant=b.variant===''||b.variant==null?'':clean(b.variant,150);
 if(!sku||!name||variant===null||/[\[\]]/.test(sku))return null;
 let reasonText=reasons[b.kind][b.reason];
 if(b.reason==='other'){reasonText=clean(b.note,300);if(!reasonText)return null;}
 if(b.reason==='scheduled'){if(!validDate(b.note))return null;reasonText=b.note.replace(/-/g,'/')+'入荷予定のためおろしました。';}
 return {sku,name,variant,kind:b.kind,reason:b.reason,reasonText};
}
// Neutralize Chatwork bracket markup; SKU is left exact for duplicate detection.
const safe=v=>String(v).replace(/\[/g,'［').replace(/\]/g,'］');
const taskBody=p=>[p.sku,safe(p.name),safe(p.variant||''),safe(p.reasonText)].filter(Boolean).join('\n');
const deadline=d=>Math.floor(Date.parse(d+'T23:59:59+09:00')/1000);
module.exports={parse,today,taskBody,deadline,clean};
