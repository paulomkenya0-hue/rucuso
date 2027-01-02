/* Self-contained UI. Deadline is exclusive: 5 Jan 2027 00:00 EAT. */
(function (root) {
  'use strict';
  const expiresAt = Date.parse('2027-01-05T00:00:00+03:00');
  const startsAt = Date.parse('2027-01-02T00:00:00+03:00');
  function isActive(now = Date.now()) { return now >= startsAt && now < expiresAt; }
  if (typeof module === 'object' && module.exports) { module.exports = { isActive, expiresAt, startsAt }; return; }
  const doc = root.document;
  function init() {
    const body = doc.body;
    const home = body.classList.contains('ru-v2-home');
    const admin = body.classList.contains('ru-v2-admin');
    const service = body.classList.contains('ru-v2-service');
    let host = home ? doc.getElementById('homeview') : admin && /\/dashboard\/(?:index\.html)?$/.test(root.location.pathname) ? doc.querySelector('main .pagehead') : service ? doc.querySelector('main .study-header') : null;
    let notice;
    function refresh() {
      if (!host || !isActive()) { if (notice) { notice.remove(); notice = null; } return; }
      if (notice) return;
      notice = doc.createElement('section');
      notice.className = 'v2-notice';
      notice.setAttribute('aria-label','Tangazo muhimu la Serikali ya Wanafunzi RUCUSO');
      // Static, trusted copy only; no external input or HTML from the database.
      notice.innerHTML = '<div><div class="v2-kicker">Serikali ya Wanafunzi RUCUSO · Taarifa muhimu</div><h2>Lipa ADA na BIMA kwa wakati</h2><p>Rais wa Serikali ya Wanafunzi RUCUSO anakukumbusha kulipa ADA na BIMA kabla ya <strong class="v2-deadline">05/01/2027</strong> ili kuepuka PENALTY. Hakikisha umekamilisha usajili wa SIMS.</p><p>Kuhusu ada iliyorudi HESLB, mtajulishwa rasmi.</p></div><a href="https://sims.rucu.ac.tz/login">Fungua SIMS</a>';
      if (home) host.prepend(notice); else host.after(notice);
    }
    refresh();
    if (host && Date.now() < expiresAt) {
      const timer = root.setInterval(() => { refresh(); if (Date.now() >= expiresAt) root.clearInterval(timer); }, 15000);
      doc.addEventListener('visibilitychange', refresh);
      root.addEventListener('pageshow', refresh);
    }
    if (!home || doc.querySelector('.v2-bottom')) return;
    const nav = doc.createElement('nav'); nav.className = 'v2-bottom'; nav.setAttribute('aria-label','Huduma za haraka kwenye simu');
    const items = [
      ['Nyumbani','M3 10l9-8 9 8v10H3zM9 20v-7h6v7','home'],
      ['Huduma','M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z','home-priority'],
      ['Taarifa','M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4','sec-announcements'],
      ['Fuatilia','M21 21l-4-4M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0','track']
    ];
    for (const [label,path,target] of items) {
      const el = doc.createElement('button'); el.type = 'button';
      el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg><span>'+label+'</span>';
      el.addEventListener('click', () => {
        if (target === 'home' || target === 'track') { if (typeof root.go === 'function') root.go(target); else if(target==='home') root.location.href='/'; }
        else if(typeof root.goSection === 'function') root.goSection(target); else doc.getElementById(target)?.scrollIntoView();
      }); nav.append(el);
    }
    body.append(nav);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded',init,{once:true}); else init();
})(typeof window === 'object' ? window : globalThis);
