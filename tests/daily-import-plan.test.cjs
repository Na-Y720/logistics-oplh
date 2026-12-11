const {test}=require('node:test');const assert=require('node:assert/strict');const {planDates}=require('../daily-import-plan.js');
const plan=v=>planDates(v,'2026-11-21','2026-12-20');
test('日次・月度・非連続日を正確に区別',()=>{assert.deepEqual(plan(['2026/12/9 01:22','2026-12-09']),['2026-12-09']);assert.deepEqual(plan(['2026/12/10','2026/11/21','2026/12/01']),['2026-11-21','2026-12-01','2026-12-10'])});
test('空・不正日・月度外は書込前に拒否',()=>{for(const v of [[],[''],['2026-02-30'],['2026-12-21'],['2026-12-09','2026/12/99']])assert.throws(()=>plan(v))});
test('時刻を含むWMSと勤怠日付を扱う',()=>assert.deepEqual(plan(['2026/12/09 16:05:00','2026-12-09T12:00:00']),['2026-12-09']));
test('CSVの列数と引用符を検査',()=>{const {csvRow}=require('../daily-import-plan');assert.deepEqual(csvRow('a,"b,c","d""e"',3),['a','b,c','d"e']);for(const line of ['a,"b','a,b,c,d','a,b"c,c','a,"b"x,c'])assert.throws(()=>csvRow(line,3));});

test('必須列名が重複したCSVは拒否',()=>{const {headers}=require('../daily-import-plan');assert.throws(()=>headers('業務日付,業務日付'));assert.deepEqual(headers('業務日付,作業区分'),['業務日付','作業区分']);});
