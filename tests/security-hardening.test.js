const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{stripTypeScriptTypes}=require('node:module');
const read=p=>fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n');
async function gate({role='super_admin',position='minister',forced=false,active=true,permission=false,token=true,ministry='WIZARA YA MIKOPO NA UWEZESHAJI'}={}){
 let ministryReads=0;
 const ctx={Request,Response,json:(_req,value,status=200)=>new Response(JSON.stringify(value),{status}),crypto:require('node:crypto').webcrypto,console};vm.createContext(ctx);vm.runInContext(stripTypeScriptTypes(read('supabase/functions/_shared/admin.ts').replace(/^import .*;\n/gm,'').replace(/^export /gm,'')),ctx);
 const profile={id:'synthetic-id',full_name:'Synthetic Person',role,position,active,must_change_password:forced,permissions:{manage_heslb_beneficiaries:permission},ministry_id:'synthetic-loans'};
 const api={auth:{getUser:async()=>({data:{user:{id:profile.id}}})},from:table=>{if(table==='ministries')ministryReads++;const q={select(){return q},eq(){return q},maybeSingle:async()=>({data:table==='profiles'?profile:{name:ministry,active:true}})};return q;}};
 const req=new Request('https://synthetic.test',{headers:token?{authorization:'Bearer synthetic'}:{}});
 return{super:await ctx.requireSuperAdmin(req,api),loans:await ctx.requireHeslbManager(req,api),ministryReads};
}
function rules(selector){const css=read('css/public-milk.css').replace(/\/\*[\s\S]*?\*\//g,'');const map={};for(const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))if(m[1].trim()===selector)for(const p of m[2].matchAll(/(--[\w-]+)\s*:\s*(#[a-f0-9]{3,6})\s*;/gi))map[p[1]]=p[2].length===4?'#'+p[2].slice(1).split('').map(c=>c+c).join(''):p[2];return map;}
function luminance(hex){const a=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return a[0]*.2126+a[1]*.7152+a[2]*.0722;}
function contrast(a,b){const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
(async()=>{
 assert.equal((await gate({forced:true})).super.status,403);assert.equal((await gate({forced:true})).loans.status,403);assert.equal((await gate({token:false})).super.status,401);assert.equal((await gate({active:false})).super.status,403);assert.equal((await gate()).super.id,'synthetic-id');
 for(const pos of ['minister','deputy_minister'])assert.equal((await gate({role:'leader',position:pos})).loans.id,'synthetic-id');
 for(const pos of ['ministry_secretary','president','representative'])assert.equal((await gate({role:'leader',position:pos,permission:true})).loans.status,403);
 assert.equal((await gate({role:'admin',permission:true})).loans.id,'synthetic-id');assert.equal((await gate({role:'admin',permission:false})).loans.status,403);assert.equal((await gate({role:'student'})).loans.status,403);assert.equal((await gate({role:'leader',ministry:'WIZARA YA ELIMU'})).loans.status,403);
 const light=rules('.public-milk'),dark={...light,...rules(':root[data-theme="dark"] .public-milk')};
 for(const[mode,tokens]of [['light',light],['dark',dark]]){
  for(const key of ['--text','--text-strong','--muted','--muted-2'])for(const bg of ['--bg','--surface','--bg-alt'])assert(contrast(tokens[key],tokens[bg])>=4.5,`${mode} ${key}/${bg}`);
  assert(contrast(tokens['--brand-button'],tokens['--brand-button-ink'])>=4.5,mode+' brand button');assert(contrast(tokens['--brand-heading'],tokens['--bg'])>=4.5,mode+' navy heading');for(const key of ['ok','warn','crit','info'])assert(contrast(tokens['--'+key],tokens['--'+key+'-bg'])>=4.5,`${mode} ${key}`);
  for(const bg of ['--bg','--surface']){assert(contrast(tokens['--focus-ring'],tokens[bg])>=3,`${mode} focus`);assert(contrast(tokens['--border-strong'],tokens[bg])>=3,`${mode} control boundary`);}
 }
 console.log('Security/colour: real Edge gates reject forced-password/inactive/unprivileged roles; minister/deputy/explicit admins remain authorized; light/dark text and feedback >=4.5:1 and focus/control boundaries >=3:1.');
})().catch(e=>{console.error(e);process.exitCode=1;});
