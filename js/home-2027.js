/* Progressive public-home enhancement. Existing forms and record IDs stay intact. */
(function(){
 'use strict';
 function directory(gridId,selector,inputId){
  const grid=document.getElementById(gridId),input=document.getElementById(inputId);if(!grid)return;
  let limit=12;
  const more=document.createElement('button');more.type='button';more.className='btn btn--ghost';more.textContent='Onyesha zaidi';more.hidden=true;grid.after(more);
  function draw(){
   const q=(input?.value||'').trim().toLocaleLowerCase(),cards=[...grid.querySelectorAll(selector)];let found=0;
   for(const card of cards){const match=card.textContent.toLocaleLowerCase().includes(q);card.hidden=!match||found++>=limit;}
   for(const band of grid.querySelectorAll('.leadertier,.ministrycol'))band.hidden=!band.querySelector(selector+':not([hidden])');
   more.hidden=found<=limit;
   if(gridId==='leaderGrid')document.getElementById('home-leader-count').textContent=cards.length?`${Math.min(found,limit)} kati ya ${found} · Fungua kadi kuona wasifu.`:'';
  }
  new MutationObserver(()=>{limit=12;draw();}).observe(grid,{childList:true,subtree:true});
  input?.addEventListener('input',()=>{limit=12;draw();});more.addEventListener('click',()=>{limit+=12;draw();});draw();
 }
 directory('leaderGrid','.leadercard','home-leader-search');
 directory('parliamentGrid','.parlcard','parliamentSearch');
 // Existing deep links also work on initial page load/back-forward navigation.
 function reveal(){const id=decodeURIComponent(location.hash.slice(1));const target=document.getElementById(id);if(target)target.closest('details.home-disclosure')?.setAttribute('open','');}
 window.addEventListener('hashchange',reveal);reveal();
})();
