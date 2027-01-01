const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../js/admin-sms-fee.js'),'utf8');
const handler=source.slice(source.indexOf("$('feeSend').onclick=async()=>"),source.indexOf('\nbuttons();try{await history();}'));
async function run(states,existing=[]){
  const elements=new Map(); const $=id=>{if(!elements.has(id))elements.set(id,{value:'Ndg {NAME}',checked:true});return elements.get(id);};
  const calls=[];const statuses=new Map(existing.map(h=>[h,'accepted']));
  const ctx={$,statuses,stop:false,busy:false,locked:false,historyReady:true,blockers:()=>[],valid:()=>true,buttons:()=>{},render:()=>{},chosen:()=>states.map((_,i)=>({hash:String(i),phone:'test'+i})),confirm:()=>true,notice:(id,v)=>{$(id).text=v;},history:async()=>{},setTimeout:fn=>fn(),api:{smsConsole:async b=>{calls.push(b.row.hash);const v=states[Number(b.row.hash)];if(v instanceof Error)throw v;return v;}}};
  vm.runInNewContext(handler,ctx);await $('feeSend').onclick();return {calls,statuses,progress:$('feeProgress').text};
}
const ok={state:'accepted'},unknown={state:'unknown',error_code:'DARSMS_BAD_RESPONSE'};
test('single unknown is quarantined and subsequent recipient is sent',async()=>{const r=await run([ok,unknown,ok]);assert.deepEqual(r.calls,['0','1','2']);assert.equal(r.statuses.get('1'),'unknown');assert.match(r.progress,/Imepokelewa 2.*Unknown 1/);});
test('existing recipient never resubmitted',async()=>{const r=await run([ok,ok],['0']);assert.deepEqual(r.calls,['1']);});
test('transport failure stops without retry',async()=>{const r=await run([ok,new Error('network'),ok]);assert.deepEqual(r.calls,['0','1']);assert.match(r.progress,/Imesimama: network/);});
test('three consecutive unknowns stop systemic issue',async()=>{const r=await run([unknown,unknown,unknown,ok]);assert.deepEqual(r.calls,['0','1','2']);assert.match(r.progress,/DARSMS_REPEATED_BAD_RESPONSE/);});
test('rate limit stops without retry',async()=>{const r=await run([{state:'rejected',error_code:'DARSMS_RATE_LIMIT'},ok]);assert.deepEqual(r.calls,['0']);});
test('isolated explicit rejection is skipped, never retried',async()=>{const r=await run([ok,{state:'rejected',error_code:'DARSMS_REQUEST_FAILED'},ok]);assert.deepEqual(r.calls,['0','1','2']);assert.match(r.progress,/Imepokelewa 2.*Rejected 1/);});
