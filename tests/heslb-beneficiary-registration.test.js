const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),cp=require('node:child_process');
class Node{constructor(){this.textContent='';this.value='';this.checked=false;this.hidden=true;this.disabled=false;this.children=[];this.events={};this.elements={};}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}addEventListener(k,f){this.events[k]=f;}setAttribute(){}reset(){this.wasReset=true;}focus(){this.focused=true;}click(){}}
const flush=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));};

// --- Unit tests for normalize/validate/error ---
(function(){
 const w={};vm.runInNewContext(fs.readFileSync('js/community-common.js','utf8'),{window:w,document:{getElementById:()=>new Node(),createElement:()=>new Node()},console});
 const w2={RucusoCommunity:w.RucusoCommunity};vm.runInNewContext(fs.readFileSync('js/heslb-beneficiary-common.js','utf8'),{window:w2});
 const{normalize,validate}=w2.RucusoHeslbBeneficiary;

 // Valid registration numbers
 for(const reg of['RU/BAFIT/2025/0001','RU/FASS/2024/0123','RU/LAW/2023/9999','RU/ICT-ENG/2024/0001']){
  const p=normalize({full_name:'One Two Three',registration_number:reg,form_four_index:'S5230.0178.2021',gender:'F',phone:'0622222222',heslb_confirmed:true,consent:true});
  assert.equal(validate(p),'','expected valid reg: '+reg);
 }
 // Invalid registration numbers
 for(const reg of['BAFIT/2025/0001','RU/BAFIT/2025','RU//2025/0001','RU/BAFIT/25/0001','RU/BAFIT/2025/']){
  const p=normalize({full_name:'One Two Three',registration_number:reg,form_four_index:'S5230.0178.2021',gender:'F',phone:'0622222222',heslb_confirmed:true,consent:true});
  assert.equal(validate(p),'INVALID_REG','expected INVALID_REG for: '+reg);
 }
 // Valid form four index numbers
 for(const idx of['S5230.0178.2021','P1234.0001.2000','S0001.9999.2024']){
  const p=normalize({full_name:'One Two Three',registration_number:'RU/BAFIT/2025/0001',form_four_index:idx,gender:'F',phone:'0622222222',heslb_confirmed:true,consent:true});
  assert.equal(validate(p),'','expected valid index: '+idx);
 }
 // Invalid form four index numbers
 for(const idx of['S/P1234.0001.2021','1234.0001.2021','S1234.00001.2021','X1234.0001.2021']){
  const p=normalize({full_name:'One Two Three',registration_number:'RU/BAFIT/2025/0001',form_four_index:idx,gender:'F',phone:'0622222222',heslb_confirmed:true,consent:true});
  assert.equal(validate(p),'INVALID_INDEX','expected INVALID_INDEX for: '+idx);
 }
 // Lowercase input normalized correctly
 const norm=normalize({full_name:' Student Test Name ',registration_number:'ru/bafit/2025/0001',form_four_index:'p5230.0178.2021',gender:'f',phone:'0622222222',heslb_confirmed:true,consent:true});
 assert.equal(norm.registration_number,'RU/BAFIT/2025/0001');
 assert.equal(norm.form_four_index,'P5230.0178.2021');
 assert.equal(norm.gender,'F');
 assert.equal(norm.full_name,'Student Test Name');
})();

async function setup(admin=false,allowed=true){const nodes={},calls=[],$=id=>nodes[id]||=new Node();let first=true,exported;
 const payload={full_name:' Student Test Name ',registration_number:'ru/bafit/2025/0001',form_four_index:'p5230.0178.2021',gender:'F',phone:'0622222222',heslb_confirmed:true,consent:true};
 for(const[k,v]of Object.entries(payload)){const n=new Node();n.value=typeof v==='string'?v:'';n.checked=v===true;$('hbr-form').elements[k]=n;}
 const rows=Array.from({length:606},(_,i)=>({id:'id-'+i,reference:'HBR-'+i,full_name:'Synthetic Beneficiary '+i,registration_number:'RU/BAFIT/2025/'+i,form_four_index:'S5230.0178.'+String(2000+i).slice(0,4),gender:'M',phone:'0622222222',created_at:'2026-12-15T00:00:00Z'}));
 const client={rpc:async(name,args)=>{calls.push({name,args});
  if(name==='submit_heslb_beneficiary_registration'){if(first){first=false;return{error:{message:'network error'}};}return{data:{reference:'HBR-TEST'}};}
  if(name==='heslb_beneficiary_registration_info')return{data:{is_open:true}};
  if(name==='can_manage_beneficiary_registrations')return{data:allowed};
  if(name==='list_heslb_beneficiary_registrations'){const filtered=args.p_search?rows.filter(r=>r.full_name.includes(args.p_search)):rows;const start=args.p_before_id?filtered.findIndex(r=>r.id===args.p_before_id)+1:0;return{data:{rows:filtered.slice(start,start+200),total:filtered.length,snapshot:'2026-12-16T00:00:00Z'}};}
  if(name==='delete_heslb_beneficiary_registration')return{data:null};
  return{data:null};}};
 const window={RucusoAPI:{client},RucusoGuard:{requireRole:async()=>({profile:{role:'super_admin'}})},RucusoHeslbBeneficiaryExcel:{workbook:s=>{exported=s;return new Uint8Array();}},confirm:()=>true};
 const context={window,crypto:require('node:crypto').webcrypto,document:{getElementById:$,createElement:()=>new Node()},console,Blob,URL:{createObjectURL:()=>'',revokeObjectURL(){}},setTimeout:f=>f(),navigator:{clipboard:{writeText:async()=>{}}}};
 for(const file of['js/community-common.js','js/heslb-beneficiary-common.js',admin?'js/heslb-beneficiary-admin.js':'js/heslb-beneficiary.js'])vm.runInNewContext(fs.readFileSync(file,'utf8'),context);
 await flush();return{$,calls,exported:()=>exported};}

(async()=>{
 // --- Public form flow ---
 const u=await setup();const form=u.$('hbr-form');assert.equal(form.hidden,false);
 // Invalid phone rejected client-side
 form.elements.phone.value='255622222222';await form.events.submit({preventDefault(){}});assert.match(u.$('hbr-status').textContent,/TARAKIMU 10/);assert.equal(u.calls.filter(c=>c.name==='submit_heslb_beneficiary_registration').length,0);
 form.elements.phone.value='0622222222';
 // First attempt: network error
 await form.events.submit({preventDefault(){}});assert.equal(form.hidden,false);assert.equal(u.$('hbr-status').className,'ts-error');
 // Second attempt: success (same idempotency key)
 await form.events.submit({preventDefault(){}});
 const saves=u.calls.filter(c=>c.name==='submit_heslb_beneficiary_registration');assert.equal(saves[0].args.p_key,saves[1].args.p_key);
 assert.equal(saves[1].args.p_payload.registration_number,'RU/BAFIT/2025/0001');
 assert.equal(saves[1].args.p_payload.form_four_index,'P5230.0178.2021');
 assert.equal(form.hidden,true);assert(form.wasReset);
 assert.equal(u.$('hbr-reference').textContent,'HBR-TEST');assert.equal(u.$('hbr-success').hidden,false);
 // Saved flag: third submit does nothing
 await form.events.submit({preventDefault(){}});assert.equal(u.calls.filter(c=>c.name==='submit_heslb_beneficiary_registration').length,2);

 // --- Denied admin access ---
 const no=await setup(true,false);assert.equal(no.$('hbr-inbox').hidden,true);assert(!no.calls.some(c=>c.name==='list_heslb_beneficiary_registrations'));

 // --- Admin list, search, delete, export ---
 const a=await setup(true);assert.equal(a.$('hbr-list').children.length,200);
 assert(a.$('hbr-list').children[0].children.some(n=>n.textContent==='FUTA KWENYE ORODHA'));
 // Search
 a.$('hbr-search').value='605';await a.$('hbr-search-form').events.submit({preventDefault(){}});await flush();assert.equal(a.$('hbr-list').children.length,1);
 // Export all 606
 await a.$('hbr-excel').events.click();await flush();assert.equal(a.exported()[0].rows.length,606);
 // Pagination fetched multiple pages
 assert(a.calls.filter(c=>c.name==='list_heslb_beneficiary_registrations'&&c.args.p_before_id).length>=3);
 // SMS phone deduplication
 await a.$('hbr-phones').events.click();await flush();assert.match(a.$('hbr-status').textContent,/Namba tofauti 1/);

 // --- ID coverage check ---
 for(const[file,html]of[['js/heslb-beneficiary.js','heslb/index.html'],['js/heslb-beneficiary-admin.js','admin/heslb-registrations/index.html']]){
  const src=fs.readFileSync(file,'utf8'),page=fs.readFileSync(html,'utf8');
  new vm.Script(src);
  assert(!src.includes('innerHTML'));
  const ids=[...page.matchAll(/id="([^"]+)"/g)].map(x=>x[1]);
  assert.equal(ids.length,new Set(ids).size,'duplicate ids in '+html);
  for(const m of src.matchAll(/\$\('([^']+)'\)/g))assert(ids.includes(m[1]),'missing id in '+html+': '+m[1]);
 }

 // --- Excel test via Python ---
 const w={};vm.runInNewContext(fs.readFileSync('js/heslb-beneficiary-excel.js','utf8'),{window:w,TextEncoder,Uint8Array,DataView});
 const bytes=w.RucusoHeslbBeneficiaryExcel.workbook([{name:'Wanufaika HESLB',rows:[{full_name:'=Sample Test Name',form_four_index:'P5230.0178.2021',registration_number:'RU/BAFIT/2025/0001',gender:'F',phone:'0622222222',reference:'HBR-X'}]}]);
 const out=cp.spawnSync('python',['-c',`import sys,io,zipfile,xml.etree.ElementTree as E
z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()));s=E.fromstring(z.read('xl/worksheets/sheet1.xml'));ns={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
cells={c.attrib['r']:c for c in s.findall('.//s:c',ns)}
for c in cells.values():assert c.attrib['t']=='inlineStr'
assert cells['F2'].find('.//s:t',ns).text=='0622222222'
assert cells['G2'].find('.//s:t',ns).text=='255622222222'
assert cells['B2'].find('.//s:t',ns).text=='=Sample Test Name'
assert cells['C2'].find('.//s:t',ns).text=='P5230.0178.2021','col C should be form_four_index'
assert cells['D2'].find('.//s:t',ns).text=='RU/BAFIT/2025/0001','col D should be registration_number'
assert s.find('s:autoFilter',ns).attrib['ref']=='A1:H2'
`],{input:Buffer.from(bytes),encoding:'utf8'});assert.equal(out.status,0,out.stderr);

 console.log('HESLB beneficiary registration tests passed: validation, normalization, form flow, idempotent retry, hidden completed form, denied access, search, all-606 export, deduplicated SMS numbers, text-safe eight-column XLSX with correct column order.');
})().catch(e=>{console.error(e);process.exitCode=1;});
