/* Build an exact, fail-closed replacement scope before any database write. */
(function(root){
'use strict';
function calendarDate(value){
 const s=String(value??'').trim();
 const m=/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})(?:[ T].*)?$/.exec(s);
 if(!m)throw new Error('業務日付または作業開始日時を判定できません');
 const y=+m[1],n=+m[2],d=+m[3],date=new Date(Date.UTC(y,n-1,d));
 if(y<1900||date.getUTCFullYear()!==y||date.getUTCMonth()!==n-1||date.getUTCDate()!==d)throw new Error('日付が不正です');
 return `${m[1]}-${String(n).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}
function planDates(values,start,end){
 if(!Array.isArray(values)||!values.length)throw new Error('CSVに明細がありません');
 if(calendarDate(start)!==start||calendarDate(end)!==end||start>end)throw new Error('対象月度が不正です');
 const all=values.map(calendarDate);
 const outside=all.filter(d=>d<start||d>end);
 if(outside.length)throw new Error('対象月度外の日付を含むため取込を中止しました');
 return [...new Set(all)].sort();
}
function csvRow(line,expected){
 const cells=[];let cell='',quoted=false,closed=false,atStart=true;
 for(let i=0;i<line.length;i++){const c=line[i];
  if(quoted){if(c==='"'){if(line[i+1]==='"'){cell+='"';i++}else{quoted=false;closed=true}}else cell+=c;continue}
  if(c===','){cells.push(cell);cell='';atStart=true;closed=false;continue}
  if(c==='"'){if(!atStart||closed)throw new Error('CSVの引用符が不正です');quoted=true;atStart=false;continue}
  if(closed)throw new Error('CSVの引用符の後に不正な文字があります');cell+=c;atStart=false;
 }
 if(quoted)throw new Error('CSVの引用符が閉じていません');cells.push(cell);
 if(expected!==undefined&&cells.length!==expected)throw new Error('CSVの列数が一致しません');
 return cells;
}
function headers(line){const result=csvRow(line).map(x=>String(x).replace(/^\uFEFF/,'').trim());const present=result.filter(Boolean);if(new Set(present).size!==present.length)throw new Error('CSVの列名が重複しています');return result}
const api={calendarDate,planDates,csvRow,headers};if(typeof module!=='undefined')module.exports=api;else root.DailyImportPlan=api;
})(typeof globalThis!=='undefined'?globalThis:this);
