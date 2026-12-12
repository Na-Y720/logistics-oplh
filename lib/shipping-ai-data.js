'use strict';
// Only explicitly enumerated, validated aggregate fields may leave the server.
const n=v=>v===null||v===undefined||v===''||typeof v==='boolean'||!Number.isFinite(Number(v))?null:Math.abs(Number(v))<=1e10?Number(v):null;
const date=v=>typeof v==='string'&&/^20\d\d-\d\d-\d\d$/.test(v)&&!Number.isNaN(Date.parse(v+'T00:00:00Z'))?v:null;
const month=v=>typeof v==='string'&&/^20\d\d-(0[1-9]|1[0-2])$/.test(v)?v:null;
const rows=(a,max,fn)=>(Array.isArray(a)?a:[]).slice(0,max).map(fn);
const act=new Set(['picking','stock_move','shipping_check','adjustment_out','receiving','receiving_check','pass_sort','total_picking','hand_pack','auto_pack']);
function selectAggregates(s){
 if(!s||s.version!=='1.0.0'||!date(s.as_of))throw Error('unsupported snapshot');
 return {as_of:date(s.as_of),future:rows(s.future,14,x=>({date:date(x.date),final_forecast:n(x.final_forecast),target_oplh:n(x.target_oplh),safety_buffer_pct:n(x.safety_buffer_pct),secured_hours:n(x.secured_hours),shift_rows:n(x.shift_rows),invalid_schedules:n(x.invalid_schedules)})),actuals:rows(s.actuals,56,x=>({date:date(x.date),actual:n(x.actual),forecast:n(x.forecast)})),months:rows(s.months,3,x=>({ym:month(x.ym),shipments:n(x.shipments),td_hours:n(x.td_hours),pt_hours:n(x.pt_hours),timee_picking_hours:n(x.timee_picking_hours),timee_packing_hours:n(x.timee_packing_hours),oplh_legacy:n(x.oplh_legacy),confirmed:x.status==='confirmed'})),activities:rows(s.activities,100,x=>({month:month(x.month),activity:act.has(x.activity_key)?x.activity_key:null,actions:n(x.actions),quantity:n(x.quantity),days:n(x.days),monthly_supplements:n(x.monthly_supplements)})),times:rows(s.times,100,x=>({month:month(x.month),activity:act.has(x.activity_key)?x.activity_key:null,hours:n(x.hours),days:n(x.days)}))};
}
module.exports={selectAggregates};
