/* Generálka zápočtu ze Statistiky 1: logika testu.
   Stav pokusu se ukládá do localStorage, výsledky se po odevzdání
   anonymně posílají do Google Sheetu přes Apps Script. */
(() => {
  'use strict';

  // ------------------------------------------------------------ zadání
  function decode(b64) {
    const bin = atob(b64);
    const k = new TextEncoder().encode('stat1-generalka-2026');
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i) ^ k[i % k.length];
    return JSON.parse(new TextDecoder().decode(u));
  }
  const Z = decode(window.ZADANI);
  const CFG = window.CONFIG || {};
  const LS_KEY = 'generalka-stat1-' + Z.verze;
  const params = new URLSearchParams(location.search);

  // Seznam otázek v pořadí Moodlu: 1–4 hypotézy, 5–24 teorie
  const Q = [
    ...Z.hypotezy.map((h) => ({ ...h, kind: 'hyp', max: 15, autoMax: 10 })),
    ...Z.teorie.map((t) => ({ ...t, kind: t.typ, max: 2, autoMax: 2 })),
  ];
  Q.forEach((q, i) => { q.n = i + 1; });
  // zobrazované číslo: hypotézy H1–H4, teorie 1–20
  Q.filter((q) => q.kind === 'hyp').forEach((q, i) => { q.idx = i + 1; q.label = 'H' + (i + 1); });
  Q.filter((q) => q.kind !== 'hyp').forEach((q, i) => { q.idx = i + 1; q.label = String(i + 1); });
  const PAGES = [
    ...Z.hypotezy.map((h, i) => ({ title: `Hypotéza ${i + 1}`, qs: [i] })),
    { title: 'Teoretická část', qs: Z.teorie.map((_, i) => Z.hypotezy.length + i) },
  ];
  const pageOf = (qi) => PAGES.findIndex((p) => p.qs.includes(qi));
  const AUTO_MAX = Q.reduce((s, q) => s + q.autoMax, 0); // 80
  const SEB_MAX = Z.hypotezy.length * 5; // 20

  // ------------------------------------------------------------ pomocné
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const strip = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent; };
  // HTML z textových polí: povolená jen kurzíva, tučné, indexy a zalomení
  const RTE_TAGS = new Set(['I', 'EM', 'B', 'STRONG', 'SUB', 'SUP', 'BR', 'DIV', 'P']);
  function clean(html) {
    const t = document.createElement('template');
    t.innerHTML = String(html ?? '');
    const walk = (node) => {
      [...node.childNodes].forEach((c) => {
        if (c.nodeType === 3) return;
        if (c.nodeType !== 1) { c.remove(); return; }
        walk(c);
        const italic = c.tagName === 'SPAN' && /italic/.test(c.getAttribute('style') || '');
        if (italic) { const i = document.createElement('i'); i.append(...c.childNodes); c.replaceWith(i); return; }
        if (!RTE_TAGS.has(c.tagName)) { c.replaceWith(...c.childNodes); return; }
        [...c.attributes].forEach((a) => c.removeAttribute(a.name));
      });
    };
    walk(t.content);
    return t.innerHTML;
  }
  const plain = (html) => strip(clean(html)).replace(/\u00a0/g, ' ').trim();
  const cz = (x, d = 2) => (Math.round(x * 100) / 100).toFixed(d).replace('.', ',');
  const letters = 'abcdefghij';
  const ICON_OK = '<span class="ico ok" title="Správně"><svg viewBox="0 0 512 512"><path fill="currentColor" d="M256 48a208 208 0 1 1 0 416 208 208 0 1 1 0-416zm0 464A256 256 0 1 0 256 0a256 256 0 1 0 0 512zm113-303c9.4-9.4 9.4-24.6 0-33.9s-24.6-9.4-33.9 0l-111 111-47-47c-9.4-9.4-24.6-9.4-33.9 0s-9.4 24.6 0 33.9l64 64c9.4 9.4 24.6 9.4 33.9 0L369 209z"/></svg></span>';
  const ICON_BAD = '<span class="ico bad" title="Nesprávně"><svg viewBox="0 0 384 512"><path fill="currentColor" d="M342.6 150.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L192 210.7 86.6 105.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3L146.7 256 41.4 361.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L192 301.3 297.4 406.6c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L237.3 256 342.6 150.6z"/></svg></span>';
  const icon = (ok) => (ok ? ICON_OK : ICON_BAD);

  function newId() {
    const a = new Uint8Array(8);
    crypto.getRandomValues(a);
    return Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 12);
  }
  const iso = (ms) => (ms ? new Date(ms).toISOString() : '');
  const fmtDate = (ms) => new Date(ms).toLocaleString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  function fmtDur(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return [h ? `${h} hod.` : '', m ? `${m} min.` : '', `${sec} s`].filter(Boolean).join(' ');
  }
  function fmtClock(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  const link = (url, text) => (url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>` : `${text} <span class="missing">(odkaz zatím chybí)</span>`);

  // ------------------------------------------------------------ čísla a hodnocení
  const DASH = /^[-–—−‐]+$/;
  function parseNum(raw) {
    let s = String(raw ?? '').trim().replace(/\s+/g, '');
    if (!s) return NaN;
    s = s.replace(/^[pP]?[<=]/, '').replace(/^\+/, '').replace(/%$/, '');
    s = s.replace(/^[–—−‐]/, '-').replace(',', '.');
    if (/^-?\.\d/.test(s)) s = s.replace('.', '0.');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
    return Number(s);
  }
  const isDash = (raw) => DASH.test(String(raw ?? '').trim());
  function numOk(raw, key, tol, absOk) {
    const x = parseNum(raw);
    if (Number.isNaN(x)) return false;
    const a = absOk ? Math.abs(x) : x;
    const b = absOk ? Math.abs(key) : key;
    return Math.abs(a - b) <= tol + 1e-9;
  }
  // p: tři desetinná místa s tolerancí .001, nebo správně zaokrouhlená dvě;
  // nula nikdy (p = .00 ani < .000 není správný zápis; .002 by se jinak
  // zaokrouhlením na dvě místa uznalo jako .00)
  function pOk(raw, key, op) {
    const x = parseNum(raw);
    if (Number.isNaN(x) || x <= 0) return false;
    if (op === '<') return x <= key + 0.001 + 1e-9;
    return Math.abs(x - key) <= 0.001 + 1e-9 || Math.abs(x - Math.round(key * 100) / 100) <= 1e-9;
  }
  // pole s klíčem: buď '-', nebo {v}
  function fieldOk(raw, key, tol = 0.01) {
    if (key === '-') return isDash(raw);
    if (key.pomlcka) return isDash(raw);
    if (key.pomlckaOk && isDash(raw)) return true;
    return numOk(raw, key.v, tol, key.absOk);
  }

  function emptyHyp(q) { return { test: '', stat: '', df1: '', df2: '', pop: '', p: '', ef: '', ph: q.posthocPary.map(() => ({ op: '', v: '' })), apa: '', int: '' }; }
  function emptyAns(q) {
    switch (q.kind) {
      case 'hyp': return emptyHyp(q);
      case 'match': return { sel: q.polozky.map(() => '') };
      case 'multi': return { chk: q.moznosti.map(() => false) };
      case 'single': return { sel: -1 };
      case 'numeric': return { v: q.casti.map(() => '') };
      default: return {};
    }
  }
  const ans = (q) => (S.ans[q.id] ||= emptyAns(q));

  function gradeHyp(q, a) {
    const k = q.klic;
    const r = { f: {}, pts: {}, total: 0 };
    r.f.test = a.test === k.test;
    r.f.stat = fieldOk(a.stat, k.stat);
    r.f.df1 = fieldOk(a.df1, k.df1);
    r.f.df2 = fieldOk(a.df2, k.df2);
    r.f.pop = a.pop === k.p.op;
    r.f.p = pOk(a.p, k.p.v, k.p.op);
    r.f.ef = fieldOk(a.ef, k.ef);
    r.pts.test = r.f.test ? 2 : 0;
    r.pts.stat = r.f.stat ? 2 : 0;
    r.pts.df = (r.f.df1 ? 1 : 0) + (r.f.df2 ? 1 : 0);
    r.pts.p = (r.f.pop ? 1 : 0) + (r.f.p ? 1 : 0);
    if (k.posthoc) {
      r.pts.ef = 0;
      r.f.ph = k.posthoc.map((pk, i) => {
        const pa = a.ph[i] || {};
        return pa.op === pk.op && pOk(pa.v, pk.v, pk.op);
      });
      r.pts.ph = (r.f.ph.filter(Boolean).length * 2) / k.posthoc.length;
    } else {
      r.pts.ef = r.f.ef ? 2 : 0;
      r.pts.ph = 0;
    }
    r.total = r.pts.test + r.pts.stat + r.pts.df + r.pts.p + r.pts.ef + r.pts.ph;
    return r;
  }

  function gradeTheory(q, a) {
    if (q.kind === 'match') {
      const per = q.polozky.map((p, i) => a.sel[i] === p.ok);
      return { per, pts: (per.filter(Boolean).length * 2) / per.length };
    }
    if (q.kind === 'multi') {
      const nOk = q.moznosti.filter((m) => m.ok).length;
      const nBad = q.moznosti.length - nOk;
      let pts = 0;
      const per = q.moznosti.map((m, i) => {
        if (!a.chk[i]) return null;
        pts += m.ok ? 2 / nOk : -2 / nBad;
        return !!m.ok;
      });
      return { per, pts: Math.max(0, Math.min(2, pts)) };
    }
    if (q.kind === 'single') {
      const ok = a.sel >= 0 && !!q.moznosti[a.sel].ok;
      return { per: [ok], pts: ok ? 2 : 0 };
    }
    if (q.kind === 'numeric') {
      const per = q.casti.map((c, i) => (c.p ? pOk(a.v[i], c.v, '=') : numOk(a.v[i], c.v, c.tol, false)));
      return { per, pts: (per.filter(Boolean).length * 2) / per.length };
    }
    return { per: [], pts: 0 };
  }
  const grade = (q) => (q.kind === 'hyp' ? gradeHyp(q, ans(q)).total : gradeTheory(q, ans(q)).pts);

  function answerState(q) {
    const a = ans(q);
    let filled = 0, total = 0;
    if (q.kind === 'hyp') {
      const f = ['test', 'stat', 'df1', 'df2', 'pop', 'p', 'ef', 'apa', 'int'];
      total = f.length; filled = f.filter((k) => (k === 'apa' || k === 'int' ? plain(a[k]) : String(a[k]).trim())).length;
    } else if (q.kind === 'match') { total = a.sel.length; filled = a.sel.filter(Boolean).length; }
    else if (q.kind === 'multi') { total = 1; filled = a.chk.some(Boolean) ? 1 : 0; }
    else if (q.kind === 'single') { total = 1; filled = a.sel >= 0 ? 1 : 0; }
    else if (q.kind === 'numeric') { total = a.v.length; filled = a.v.filter((v) => String(v).trim()).length; }
    if (!filled) return 'none';
    return filled === total ? 'full' : 'partial';
  }
  const STATE_TEXT = { none: 'Zatím nezodpovězeno', partial: 'Neúplná odpověď', full: 'Odpověď uložena' };

  // sebehodnocení
  // sebehodnocení: 0–5 bodů za zápis podle APA a interpretaci dohromady (null = zatím nevyplněno)
  const sebVal = (q) => (S.seb && typeof S.seb[q.id] === 'number' ? S.seb[q.id] : null);
  const sebPts = (q) => sebVal(q) ?? 0;
  function totals() {
    let praxe = 0, teorie = 0, seb = 0;
    Q.forEach((q) => {
      const g = grade(q);
      if (q.kind === 'hyp') { praxe += g; seb += sebPts(q); } else teorie += g;
    });
    return { praxe, teorie, auto: praxe + teorie, seb, celkem: praxe + teorie + seb };
  }
  // Do tabulky se posílají jen pokusy, kde je aspoň částečně zodpovězená aspoň polovina otázek:
  // rozdělané a opuštěné pokusy by kazily souhrnné statistiky.
  const MIN_PODIL = 0.5;
  const enoughForStats = () => Q.filter((q) => answerState(q) !== 'none').length >= MIN_PODIL * Q.length;

  // ------------------------------------------------------------ stav
  let S = null;
  function load() {
    try { S = JSON.parse(localStorage.getItem(LS_KEY)); } catch { S = null; }
  }
  function save() { if (S) localStorage.setItem(LS_KEY, JSON.stringify(S)); }
  const TEST_MODE = params.has('test');

  function startAttempt() {
    const limitMin = TEST_MODE && params.get('limit') ? Number(params.get('limit')) : Z.limitMin;
    S = {
      id: newId(), start: Date.now(), limitMs: limitMin * 60000, end: null, finished: false, auto: false,
      ans: {}, flags: {}, page: 0, view: 'attempt', consent: true, test: TEST_MODE,
      seb: {}, outbox: [], sent: {},
    };
    save();
    render();
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------ odesílání výsledků
  function hypRaw(a) {
    return a.ph.map((x) => `${x.op || '?'} ${x.v || ''}`.trim()).join(' | ');
  }
  function theoryRaw(q, a) {
    if (q.kind === 'match') return a.sel.map((v) => v || '-').join(' | ');
    if (q.kind === 'multi') return a.chk.map((c, i) => (c ? letters[i] : '')).filter(Boolean).join(',');
    if (q.kind === 'single') return a.sel >= 0 ? letters[a.sel] : '';
    if (q.kind === 'numeric') return a.v.map((v) => v || '-').join(' | ');
    return '';
  }
  const r2 = (x) => Math.round(x * 100) / 100;

  function payloadSubmit() {
    const t = totals();
    const p = {
      typ: 'odevzdani', id: S.id, verze: Z.verze, test: S.test ? 1 : 0,
      zacatek: iso(S.start), konec: iso(S.end), doba_min: r2((S.end - S.start) / 60000), vyprselo: S.auto ? 1 : 0,
      body_auto: r2(t.auto), body_praxe_auto: r2(t.praxe), body_teorie: r2(t.teorie),
      body_seb: '', body_celkem: '',
    };
    Z.hypotezy.forEach((h) => {
      const q = Q.find((x) => x.id === h.id);
      const a = ans(q);
      const g = gradeHyp(q, a);
      const id = h.id;
      Object.assign(p, {
        [`${id}_b_auto`]: r2(g.total), [`${id}_b_apa`]: '', [`${id}_b_int`]: '',
        [`${id}_test`]: a.test, [`${id}_test_b`]: g.pts.test,
        [`${id}_stat`]: a.stat, [`${id}_stat_b`]: g.pts.stat,
        [`${id}_df1`]: a.df1, [`${id}_df2`]: a.df2, [`${id}_df_b`]: g.pts.df,
        [`${id}_p_op`]: a.pop, [`${id}_p`]: a.p, [`${id}_p_b`]: g.pts.p,
        [`${id}_ef`]: a.ef, [`${id}_ef_b`]: q.klic.posthoc ? '' : g.pts.ef,
        [`${id}_posthoc`]: a.test === 'Welchova ANOVA' ? hypRaw(a) : '', [`${id}_posthoc_b`]: q.klic.posthoc ? r2(g.pts.ph) : '',
        [`${id}_apa_znaku`]: plain(a.apa).length, [`${id}_int_znaku`]: plain(a.int).length,
      });
    });
    Z.teorie.forEach((tq) => {
      const q = Q.find((x) => x.id === tq.id);
      const a = ans(q);
      p[`${q.id}_odp`] = theoryRaw(q, a);
      p[`${q.id}_b`] = r2(gradeTheory(q, a).pts);
    });
    return p;
  }
  function payloadSeb() {
    const t = totals();
    const p = { typ: 'sebehodnoceni', id: S.id, body_seb: t.seb, body_celkem: r2(t.celkem) };
    // sloupec hN_b_apa nese celé sebehodnocení 0–5 (APA + interpretace), hN_b_int se už nepoužívá
    Z.hypotezy.forEach((h) => {
      const v = sebVal(Q.find((x) => x.id === h.id));
      p[`${h.id}_b_apa`] = v ?? '';
    });
    return p;
  }

  async function flush() {
    if (!S || !S.outbox || !S.outbox.length) return;
    if (!CFG.ENDPOINT) { updateSendStatus(); return; }
    while (S.outbox.length) {
      const item = S.outbox[0];
      try {
        await fetch(CFG.ENDPOINT, {
          method: 'POST', mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(item),
        });
        S.outbox.shift();
        S.sent[item.typ] = Date.now();
        S.sendError = false;
        save();
      } catch (e) {
        S.sendError = true;
        save();
        break;
      }
    }
    updateSendStatus();
  }
  function queue(payload) {
    S.outbox = (S.outbox || []).filter((x) => x.typ !== payload.typ || payload.typ === 'odevzdani');
    S.outbox.push(payload);
    save();
    flush();
  }
  let sebTimer = null;
  function queueSebSoon() {
    if (!S.consent || S.malo) return;
    clearTimeout(sebTimer);
    sebTimer = setTimeout(() => queue(payloadSeb()), 2500);
  }

  // ------------------------------------------------------------ ukončení
  function finish(auto) {
    if (!S || S.finished) return;
    S.end = auto ? Math.min(Date.now(), S.start + S.limitMs) : Date.now();
    S.finished = true;
    S.auto = !!auto;
    S.view = 'review';
    S.malo = !enoughForStats();
    if (S.consent && !S.malo) S.outbox = [payloadSubmit()];
    save();
    closeModal();
    render();
    window.scrollTo(0, 0);
    flush();
  }

  // ------------------------------------------------------------ vykreslení: kostra
  const root = () => $('#obsah');
  const drawer = () => $('#navigace');

  function header(sub) {
    return `<div class="page-header">
      <div class="breadcrumb"><span>Statistika 1</span><span>Generálka</span>${sub ? `<span>${sub}</span>` : ''}</div>
      <h1>${esc(Z.nazev)}</h1>
    </div>
    <div class="secondary-nav"><span class="active">Test</span></div>`;
  }

  function render() {
    $('#badge-test').hidden = !(TEST_MODE || (S && S.test));
    if (!S) return renderStart();
    if (!S.finished && Date.now() >= S.start + S.limitMs) return finish(true);
    if (S.finished) return renderReview();
    if (S.view === 'summary') return renderSummary();
    return renderAttempt();
  }

  // ------------------------------------------------------------ úvodní stránka
  function renderStart() {
    drawer().innerHTML = '';
    root().innerHTML = `${header()}
      <div class="box-intro">${Z.uvod}
        <p class="links-data"><b>Data:</b> ${link(CFG.DATA_URL, 'data_zkouskove2026.csv')} &nbsp;·&nbsp; <b>Codebook:</b> ${link(CFG.CODEBOOK_URL, 'data_zkouskove2026_codebook.pdf')}</p>
      </div>
      <div class="quizinfo">
        <p>Časový limit: ${Z.limitMin / 60 >= 1 ? '1 hodina 30 minut' : Z.limitMin + ' minut'}</p>
      </div>
      ${TEST_MODE ? '<div class="alert alert-warning">Testovací režim: řádek v tabulce bude mít ve sloupci <b>test</b> hodnotu 1.' + (params.get('limit') ? ` Časový limit je zkrácený na ${esc(params.get('limit'))} min.` : '') + '</div>' : ''}
      <div class="btn-row center"><button class="btn btn-primary" id="btn-start">Začít pokus</button></div>`;
    $('#btn-start').onclick = () => {
      openModal('Začít pokus', `<p><b>Časový limit</b></p><p>Test má časový limit ${Z.limitMin} minut. Čas začne běžet od chvíle, kdy začnete pokus, a musíte test odeslat před jeho vypršením. Opravdu chcete začít?</p>`,
        [{ text: 'Začít pokus', cls: 'btn-primary', fn: () => { closeModal(); startAttempt(); } }, { text: 'Zrušit', cls: 'btn-secondary', fn: closeModal }]);
    };
  }

  // ------------------------------------------------------------ navigace v testu
  function renderDrawer(mode) {
    const btn = (q) => {
      const cls = ['qnbutton'];
      if (mode === 'review') {
        if (q.kind === 'hyp') cls.push('manual');
        else {
          const st = answerState(q), g = grade(q);
          cls.push(st === 'none' ? '' : g >= q.max - 1e-9 ? 'correct' : g <= 1e-9 ? 'incorrect' : 'partiallycorrect');
        }
      } else {
        const st = answerState(q);
        if (st === 'full') cls.push('answered');
        if (st === 'partial') cls.push('partial');
        if (mode === 'attempt' && PAGES[S.page].qs.includes(q.n - 1)) cls.push('thispage');
      }
      if (S.flags[q.n]) cls.push('flagged');
      return `<button class="${cls.join(' ')}" data-goto="${q.n}" title="${q.kind === 'hyp' ? 'Hypotéza' : 'Otázka'} ${q.idx}"><span class="n">${q.label}</span><span class="tl"></span></button>`;
    };
    const hyps = Q.filter((q) => q.kind === 'hyp').map(btn).join('');
    const teo = Q.filter((q) => q.kind !== 'hyp').map(btn).join('');
    const timer = mode === 'review' ? '' : `<div class="timer" id="timer"><span>Zbývající čas</span><b id="timer-val"></b></div>`;
    const foot = mode === 'review'
      ? `<div class="finish"><button class="btn btn-secondary" id="btn-new">Začít nový pokus</button></div>`
      : mode === 'attempt' ? `<div class="finish"><a href="#" id="link-finish">Dokončit pokus...</a></div>` : '';
    drawer().innerHTML = `<div class="block"><h5>Navigace v testu</h5>${timer}
      <div class="qn-section">Praktická část</div><div class="qn-buttons">${hyps}</div>
      <div class="qn-section">Teoretická část</div><div class="qn-buttons">${teo}</div>
      ${foot}</div>`;
    drawer().querySelectorAll('[data-goto]').forEach((b) => { b.onclick = () => gotoQ(Number(b.dataset.goto)); });
    const lf = $('#link-finish');
    if (lf) lf.onclick = (e) => { e.preventDefault(); S.view = 'summary'; save(); render(); window.scrollTo(0, 0); };
    const bn = $('#btn-new');
    if (bn) bn.onclick = () => openModal('Nový pokus', '<p>Začít nový pokus? Odpovědi a výsledky tohoto pokusu se v prohlížeči smažou (v tabulce zůstanou, pokud se odeslaly).</p>',
      [{ text: 'Začít nový pokus', cls: 'btn-primary', fn: () => { closeModal(); localStorage.removeItem(LS_KEY); S = null; render(); window.scrollTo(0, 0); } }, { text: 'Zrušit', cls: 'btn-secondary', fn: closeModal }]);
    tick();
  }

  function gotoQ(n) {
    const qi = n - 1;
    if (!S.finished) {
      const pg = pageOf(qi);
      if (S.view !== 'attempt' || S.page !== pg) { S.view = 'attempt'; S.page = pg; save(); render(); }
    }
    const el = document.getElementById('q' + n);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function tick() {
    const el = $('#timer-val');
    if (!el || !S || S.finished) return;
    const left = S.start + S.limitMs - Date.now();
    el.textContent = fmtClock(left);
    $('#timer').classList.toggle('warn', left < 5 * 60000);
    if (left <= 0) finish(true);
  }
  setInterval(tick, 1000);

  // ------------------------------------------------------------ otázka: rám
  function infoBox(q, mode) {
    let state, grade_;
    if (mode === 'review') {
      if (q.kind === 'hyp') {
        const g = gradeHyp(q, ans(q)).total;
        state = `Automaticky ${cz(g)} z ${cz(q.autoMax)}`;
        grade_ = `<span id="grade-${q.id}">Získáno ${cz(g + sebPts(q))} bodů z ${cz(q.max)}</span><div class="small muted">(vč. sebehodnocení)</div>`;
      } else {
        const st = answerState(q), g = grade(q);
        state = st === 'none' ? 'Nezodpovězeno' : g >= q.max - 1e-9 ? 'Správně' : g <= 1e-9 ? 'Nesprávně' : 'Částečně správně';
        grade_ = `Získáno ${cz(g)} bodů z ${cz(q.max)}`;
      }
    } else {
      state = `<span class="st">${STATE_TEXT[answerState(q)]}</span>`;
      grade_ = `Max. počet bodů: ${cz(q.max)}`;
    }
    const flag = mode === 'review' ? '' : `<button class="flag ${S.flags[q.n] ? 'on' : ''}" data-flag="${q.n}">${S.flags[q.n] ? '⚑ Odebrat označení' : '⚐ Označit otázku'}</button>`;
    return `<div class="info"><h3 class="no">${q.kind === 'hyp' ? 'Hypotéza' : 'Otázka'} <span class="qno">${q.idx}</span></h3><div class="state">${state}</div><div class="grade">${grade_}</div>${flag}</div>`;
  }

  function description(html) {
    return `<div class="que description"><div class="info"></div><div class="content"><div class="formulation">${html}</div></div></div>`;
  }
  const wrapJmv = (html) => html.replace(/<table class="jmv">/g, '<div class="jmv-wrap"><table class="jmv">').replace(/<\/table>/g, '</table></div>');

  // ------------------------------------------------------------ hypotéza
  function opSelect(attrs, val, dis) {
    return `<select class="op" ${attrs} ${dis ? 'disabled' : ''}><option value=""></option><option value="="${val === '=' ? ' selected' : ''}>=</option><option value="<"${val === '<' ? ' selected' : ''}>&lt;</option></select>`;
  }
  function renderHyp(q, mode) {
    const a = ans(q);
    const rev = mode === 'review';
    const g = rev ? gradeHyp(q, a) : null;
    const dis = rev ? 'disabled' : '';
    const ic = (ok) => (rev ? icon(ok) : '');
    const d = (f) => `data-q="${q.id}" data-f="${f}"`;
    const sym = Z.znacky[a.test];
    const showPh = a.test === 'Welchova ANOVA' || (rev && q.klic.posthoc);
    const opts = Z.testy.map((t) => `<option value="${esc(t)}"${a.test === t ? ' selected' : ''}>${esc(t)}</option>`).join('');
    const ph = q.posthocPary.map((lab, i) => {
      const pa = a.ph[i] || { op: '', v: '' };
      const okPh = g && g.f.ph ? g.f.ph[i] : false;
      return `<li><span class="pair">${esc(lab)}:</span> <i>p</i> ${opSelect(d('ph.' + i + '.op'), pa.op, rev)} <input type="text" class="num-s" ${d('ph.' + i + '.v')} value="${esc(pa.v)}" ${dis}> ${rev && q.klic.posthoc ? icon(okPh) : ''}</li>`;
    }).join('');
    const efIcon = rev ? (q.klic.posthoc ? (isDash(a.ef) ? ICON_OK : ICON_BAD) : icon(g.f.ef)) : '';

    let html = `<div class="que hyp" id="q${q.n}">${infoBox(q, mode)}<div class="content">
      <div class="formulation">
        <p>${q.zadani}</p>
        <p>Ověřte hypotézu v jamovi a vyplňte výsledek testu, který jste zvolili.</p>
        <ul class="hyp-pole">
          <li><span class="line">Test: <select ${d('test')} ${dis}><option value="">Vyberte...</option>${opts}</select> ${ic(g && g.f.test)}</span></li>
          <li><span class="line">Testová statistika: <span class="sym ${sym ? '' : 'empty'}" id="sym-${q.id}" title="Doplní se podle zvoleného testu">${sym || '?'}</span> = <input type="text" class="num" ${d('stat')} value="${esc(a.stat)}" ${dis}> ${ic(g && g.f.stat)}</span></li>
          <li><span class="line">Stupně volnosti: df1 = <input type="text" class="num" ${d('df1')} value="${esc(a.df1)}" ${dis}> ${ic(g && g.f.df1)}
            &nbsp;df2 = <input type="text" class="num" ${d('df2')} value="${esc(a.df2)}" ${dis}> ${ic(g && g.f.df2)} <span class="hint">(když test druhé df nemá, napište pomlčku -)</span></span></li>
          <li><span class="line"><i>p</i> ${opSelect(d('pop'), a.pop, rev)} ${ic(g && g.f.pop)} <input type="text" class="num" ${d('p')} value="${esc(a.p)}" ${dis}> ${ic(g && g.f.p)}</span></li>
          <li><span class="line">Velikost efektu: <input type="text" class="num" ${d('ef')} value="${esc(a.ef)}" ${dis}> ${efIcon} <span class="hint">(u ANOVY se nevyplňuje: napište pomlčku -)</span></span></li>
          <li class="posthoc" id="ph-${q.id}" ${showPh ? '' : 'hidden'}>Post hoc test (Games-Howell): vyplňte <i>p</i> pro každou dvojici skupin.
            <ul class="posthoc-list">${ph}</ul></li>
        </ul>
        ${editor(q, 'apa', 'Zápis podle APA', 'Zápis výsledku podle APA (včetně popisu dat)', rev)}
        ${editor(q, 'int', 'Interpretace', 'Co výsledek znamená vlastními slovy', rev)}
      </div>`;
    if (rev) {
      const pt = g.pts;
      const rozpis = `test ${cz(pt.test, 0)}/2, statistika ${cz(pt.stat, 0)}/2, df ${cz(pt.df, 0)}/2, <i>p</i> ${cz(pt.p, 0)}/2, ${q.klic.posthoc ? `post hoc ${cz(pt.ph)}/2` : `velikost efektu ${cz(pt.ef, 0)}/2`}`;
      html += `<div class="outcome">
        <p><b>Automaticky hodnocená část: ${cz(g.total)} z 10,00</b> (${rozpis}).</p>
        ${q.zpetna}
        <p class="rightanswer">Správná odpověď je: ${q.spravne}</p>
      </div>`;
      html += renderSelfAssess(q);
    }
    html += `</div></div>`;
    return html;
  }

  function editor(q, field, label, placeholder, rev) {
    const id = `${field}-${q.id}`;
    const bar = rev ? '' : `<div class="rte-toolbar" data-for="${id}" role="toolbar" aria-label="Formátování">
        <button type="button" data-cmd="italic" title="Kurzíva (Ctrl+I)"><i>I</i></button>
        <button type="button" data-ins="χ²" title="Vložit χ²">χ²</button>
        <button type="button" data-ins="[" title="Vložit [">[</button>
        <button type="button" data-ins="]" title="Vložit ]">]</button>
      </div>`;
    return `<div class="textfield"><label id="lab-${id}">${label}</label>${bar}
      <div class="rte${rev ? ' ro' : ''} rte-${field}" id="${id}" role="textbox" aria-multiline="true" aria-labelledby="lab-${id}"
        ${rev ? '' : `contenteditable="true" spellcheck="true" data-q="${q.id}" data-f="${field}" data-placeholder="${esc(placeholder)}"`}>${clean(ans(q)[field])}</div></div>`;
  }

  function renderSelfAssess(q) {
    const v = sebVal(q);
    const li = (arr) => arr.map((t) => `<li>${t}</li>`).join('');
    const pick = [0, 1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="seb-${q.id}" value="${n}" data-seb="${q.id}" ${v === n ? 'checked' : ''}> ${n}</label>`).join('');
    return `<div class="solution">
      <h4>Vzorová odpověď</h4>
      <div><b>Zápis podle APA</b></div><div class="model">${q.vzorApa}</div>
      <div><b>Interpretace</b></div><div class="model">${q.vzorInt}</div>
      <div><b>V zápisu podle APA by nemělo chybět</b></div><ul class="keypoints">${li(q.kontrolaApa)}</ul>
      <div><b>Interpretace by měla říct</b></div><ul class="keypoints">${li(q.kontrolaInt)}</ul>
      <h4>Sebehodnocení</h4>
      <p class="small">Porovnejte svůj zápis a interpretaci se vzorem a dejte si 0 až 5 bodů podle toho, jak blízko vzoru jste. Body se přičtou k výsledku.</p>
      <div class="seb-pick" role="radiogroup" aria-label="Sebehodnocení v bodech">${pick}</div>
      <p class="self-total" id="selftotal-${q.id}">Sebehodnocení: ${v ?? '–'} z 5 bodů</p>
    </div>`;
  }

  // ------------------------------------------------------------ teorie
  function renderTheory(q, mode) {
    const a = ans(q);
    const rev = mode === 'review';
    const g = rev ? gradeTheory(q, a) : null;
    const dis = rev ? 'disabled' : '';
    const d = (f) => `data-q="${q.id}" data-f="${f}"`;
    let body = '';
    let right = '';

    if (q.kind === 'match') {
      const rows = q.polozky.map((p, i) => {
        const opts = q.moznosti.map((m) => `<option value="${esc(m)}"${a.sel[i] === m ? ' selected' : ''}>${esc(m)}</option>`).join('');
        return `<tr><td class="text">${p.t}</td><td><span class="line" style="display:inline-flex;gap:.4rem;align-items:center"><select ${d('sel.' + i)} ${dis}><option value="">Vyberte...</option>${opts}</select> ${rev ? icon(g.per[i]) : ''}</span></td></tr>`;
      }).join('');
      body = `<table class="match"><tbody>${rows}</tbody></table>`;
      right = 'Správná odpověď je: ' + q.polozky.map((p) => `${p.t} → ${esc(p.ok)}`).join(', ');
    } else if (q.kind === 'multi') {
      const opts = q.moznosti.map((m, i) => `<div class="opt"><input type="checkbox" id="${q.id}-o${i}" ${d('chk.' + i)} ${a.chk[i] ? 'checked' : ''} ${dis}><span class="letter">${letters[i]}.</span><label for="${q.id}-o${i}">${m.t} ${rev && a.chk[i] ? icon(m.ok) + (m.fb ? `<span class="specificfeedback">${m.fb}</span>` : '') : ''}</label></div>`).join('');
      body = `<div class="prompt">Vyberte jednu nebo více možností:</div><div class="answer">${opts}</div>`;
      const good = q.moznosti.filter((m) => m.ok).map((m) => m.t);
      right = (good.length > 1 ? 'Správné odpovědi jsou: ' : 'Správná odpověď je: ') + good.join(', ');
    } else if (q.kind === 'single') {
      const opts = q.moznosti.map((m, i) => `<div class="opt"><input type="radio" name="${q.id}" id="${q.id}-o${i}" value="${i}" ${d('sel')} ${a.sel === i ? 'checked' : ''} ${dis}><span class="letter">${letters[i]}.</span><label for="${q.id}-o${i}">${m.t} ${rev && a.sel === i ? icon(m.ok) + (m.fb ? `<span class="specificfeedback">${m.fb}</span>` : '') : ''}</label></div>`).join('');
      body = `<div class="prompt">Vyberte jednu možnost:</div><div class="answer">${opts}</div>`;
      right = 'Správná odpověď je: ' + q.moznosti.find((m) => m.ok).t;
    } else if (q.kind === 'numeric') {
      const parts = q.casti.map((c, i) => `<div class="part"><div>${c.t}</div><span class="line">Odpověď: <input type="text" class="num" ${d('v.' + i)} value="${esc(a.v[i])}" ${dis}> ${rev ? icon(g.per[i]) : ''}</span></div>`).join('');
      body = `<div class="numparts">${parts}</div>`;
      right = 'Správná odpověď je: ' + q.casti.map((c) => `${strip(c.t).split(')')[0]}) ${c.p ? String(c.v.toFixed(3)).replace(/^0/, '') : String(c.v.toFixed(c.tol ? 2 : 0))}`).join(', ');
    }

    let html = `<div class="que ${q.kind}" id="q${q.n}">${infoBox(q, mode)}<div class="content">
      <div class="formulation">${wrapJmv(q.zadani)}${body}</div>`;
    if (rev) {
      const st = answerState(q);
      const verdict = st === 'none' ? 'Nezodpovězeno.' : g.pts >= 2 - 1e-9 ? 'Správně.' : g.pts <= 1e-9 ? 'Nesprávně.' : 'Částečně správně.';
      html += `<div class="outcome"><p>${verdict}</p>${q.zpetna}<p class="rightanswer">${right}</p></div>`;
    }
    html += `</div></div>`;
    return html;
  }

  const renderQ = (q, mode) => (q.kind === 'hyp' ? renderHyp(q, mode) : renderTheory(q, mode));

  // ------------------------------------------------------------ pokus
  function pokynyBox() {
    return description(`${Z.pokyny}<p class="links-data"><b>Data:</b> ${link(CFG.DATA_URL, 'data_zkouskove2026.csv')} &nbsp;·&nbsp; <b>Codebook:</b> ${link(CFG.CODEBOOK_URL, 'data_zkouskove2026_codebook.pdf')}</p>`);
  }

  function renderAttempt() {
    renderDrawer('attempt');
    const pg = PAGES[S.page];
    const isTheory = S.page === PAGES.length - 1;
    const intro = isTheory
      ? description(`<p><b>Teoretická část (40 bodů):</b> 20 otázek po 2 bodech. U přiřazování a čísel se body dělí rovným dílem mezi části. U „vyberte jednu nebo více možností“ správně zaškrtnutá možnost body přidává a špatně zaškrtnutá ubírá (nejméně 0 bodů za otázku), takže zaškrtnout všechno se nevyplatí.</p>`)
      : pokynyBox();
    const qs = pg.qs.map((i) => renderQ(Q[i], 'attempt')).join('');
    const prev = S.page > 0 ? `<button class="btn btn-secondary" id="btn-prev">Předchozí stránka</button>` : '<span></span>';
    const next = isTheory ? `<button class="btn btn-primary" id="btn-next">Dokončit pokus...</button>` : `<button class="btn btn-primary" id="btn-next">Další stránka</button>`;
    root().innerHTML = `${header(pg.title)}${intro}${qs}<div class="btn-row">${prev}${next}</div>
      <p class="saved-note">Odpovědi se ukládají automaticky v tomto prohlížeči.</p>`;
    const bp = $('#btn-prev');
    if (bp) bp.onclick = () => { S.page--; save(); render(); window.scrollTo(0, 0); };
    $('#btn-next').onclick = () => {
      if (isTheory) S.view = 'summary'; else S.page++;
      save(); render(); window.scrollTo(0, 0);
    };
    bindInputs();
  }

  function setPath(obj, path, val) {
    const parts = path.split('.');
    let o = obj;
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
    o[parts[parts.length - 1]] = val;
  }

  function bindInputs() {
    const r = root();
    const handler = (e) => {
      const el = e.target;
      if (el.dataset.flag) return;
      if (!el.dataset.q || S.finished) return;
      const q = Q.find((x) => x.id === el.dataset.q);
      const a = ans(q);
      let val;
      if (el.isContentEditable) val = clean(el.innerHTML);
      else if (el.type === 'checkbox') val = el.checked;
      else if (el.type === 'radio') val = Number(el.value);
      else val = el.value;
      setPath(a, el.dataset.f, val);
      save();
      if (el.dataset.f === 'test') {
        const sym = Z.znacky[val];
        const se = $('#sym-' + q.id);
        se.textContent = sym || '?';
        se.classList.toggle('empty', !sym);
        $('#ph-' + q.id).hidden = val !== 'Welchova ANOVA';
      }
      const st = $(`#q${q.n} .st`);
      if (st) st.textContent = STATE_TEXT[answerState(q)];
      updateNavButtons();
    };
    r.oninput = handler;
    r.onchange = handler;
    // vkládání: jen čistý text
    r.onpaste = (e) => {
      if (!e.target.closest || !e.target.closest('.rte[contenteditable]')) return;
      e.preventDefault();
      document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
    };
    // panel nástrojů editoru (mousedown, aby editor nepřišel o kurzor)
    r.onmousedown = (e) => {
      const b = e.target.closest('.rte-toolbar button');
      if (!b) return;
      e.preventDefault();
      const ed = document.getElementById(b.parentElement.dataset.for);
      if (document.activeElement !== ed) {
        ed.focus();
        const rg = document.createRange(); rg.selectNodeContents(ed); rg.collapse(false);
        const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(rg);
      }
      if (b.dataset.cmd) document.execCommand(b.dataset.cmd, false, null);
      else document.execCommand('insertText', false, b.dataset.ins);
      syncToolbar();
    };
    r.onclick = (e) => {
      const fb = e.target.closest('[data-flag]');
      if (!fb) return;
      const n = Number(fb.dataset.flag);
      S.flags[n] = !S.flags[n];
      save();
      fb.classList.toggle('on', S.flags[n]);
      fb.textContent = S.flags[n] ? '⚑ Odebrat označení' : '⚐ Označit otázku';
      updateNavButtons();
    };
  }

  function updateNavButtons() {
    drawer().querySelectorAll('[data-goto]').forEach((b) => {
      const q = Q[Number(b.dataset.goto) - 1];
      const st = answerState(q);
      b.classList.toggle('answered', st === 'full');
      b.classList.toggle('partial', st === 'partial');
      b.classList.toggle('flagged', !!S.flags[q.n]);
    });
  }

  // ------------------------------------------------------------ přehled pokusu
  function renderSummary() {
    renderDrawer('summary');
    const rows = Q.map((q) => `<tr><td><a href="#" data-goto="${q.n}">${q.label}${S.flags[q.n] ? ' ⚑' : ''}</a></td><td>${q.kind === 'hyp' ? 'Hypotéza ' + q.idx : 'Teorie'}</td><td>${STATE_TEXT[answerState(q)]}</td></tr>`).join('');
    const left = S.start + S.limitMs - Date.now();
    root().innerHTML = `${header('Přehled pokusu')}
      <h2 style="font-size:1.4rem">Přehled pokusu</h2>
      <table class="generaltable"><thead><tr><th style="width:6rem">Otázka</th><th style="width:10rem">Část</th><th>Stav</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="btn-row center" style="flex-direction:column;align-items:center">
        <button class="btn btn-secondary" id="btn-back">Vrátit se k pokusu</button>
        <p class="muted small" style="margin:.75rem 0 .25rem">Tento pokus musí být odeslán do ${new Date(S.start + S.limitMs).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })} (zbývá ${fmtClock(left)}).</p>
        <button class="btn btn-primary" id="btn-submit">Odeslat vše a ukončit</button>
      </div>`;
    root().querySelectorAll('[data-goto]').forEach((a) => { a.onclick = (e) => { e.preventDefault(); gotoQ(Number(a.dataset.goto)); }; });
    $('#btn-back').onclick = () => { S.view = 'attempt'; save(); render(); window.scrollTo(0, 0); };
    $('#btn-submit').onclick = () => {
      const nezod = Q.filter((q) => answerState(q) !== 'full').length;
      openModal('Odeslat vše a ukončit', `<p>Jakmile pokus odešlete, nebudete už moci měnit své odpovědi.</p>${nezod ? `<p class="muted">Otázky bez úplné odpovědi: ${nezod}</p>` : ''}${enoughForStats() ? '' : '<p class="muted">Máte zodpovězenou méně než polovinu otázek, takže se tento pokus nezapočítá do souhrnných statistik. Výsledek a vysvětlení uvidíte i tak.</p>'}`,
        [{ text: 'Odeslat vše a ukončit', cls: 'btn-primary', fn: () => finish(false) }, { text: 'Zrušit', cls: 'btn-secondary', fn: closeModal }]);
    };
  }

  // ------------------------------------------------------------ prohlídka pokusu
  function sendStatusHtml() {
    if (S.malo) return '<span class="muted">Do souhrnných statistik se neodeslalo: zodpovězená byla méně než polovina otázek.</span>';
    if (!S.consent) return `Neodesílá se (souhlas nebyl dán). <button class="btn btn-link" id="btn-send-anyway">Přesto anonymně odeslat</button>`;
    if (!CFG.ENDPOINT) return '<span class="muted">Adresa pro odesílání zatím není nastavená, výsledky se neodeslaly.</span>';
    if (S.outbox && S.outbox.length) {
      return S.sendError
        ? `Odeslání se nepovedlo (jste offline?). <button class="btn btn-link" id="btn-resend">Zkusit znovu</button>`
        : 'Odesílám…';
    }
    return '';
  }
  function updateSendStatus() {
    const el = $('#send-status');
    if (!el) return;
    el.innerHTML = sendStatusHtml();
    const row = $('#send-row');
    if (row) row.hidden = !el.innerHTML;
    const a = $('#btn-send-anyway');
    if (a) a.onclick = () => { S.consent = true; S.outbox = [payloadSubmit(), payloadSeb()]; save(); updateSendStatus(); flush(); };
    const r = $('#btn-resend');
    if (r) r.onclick = () => { S.sendError = false; updateSendStatus(); flush(); };
  }

  function renderReview() {
    renderDrawer('review');
    const t = totals();
    const pass = t.celkem >= Z.kZapoctu;
    const video = CFG.VIDEO_URL ? `<div class="alert alert-info"><b>Vzorové řešení (video):</b> <a href="${esc(CFG.VIDEO_URL)}" target="_blank" rel="noopener">přehrát</a></div>` : '';
    root().innerHTML = `${header('Prohlídka pokusu')}
      <table class="generaltable quizreviewsummary"><tbody>
        <tr><th>Zahájeno</th><td>${fmtDate(S.start)}</td></tr>
        <tr><th>Stav</th><td>Dokončeno${S.auto ? ' (čas vypršel, odevzdáno automaticky)' : ''}</td></tr>
        <tr><th>Dokončeno</th><td>${fmtDate(S.end)}</td></tr>
        <tr><th>Doba trvání</th><td>${fmtDur(S.end - S.start)}</td></tr>
        <tr><th>Body (automaticky)</th><td>${cz(t.auto)}/${cz(AUTO_MAX)} <span class="muted small">(praxe ${cz(t.praxe)}/40,00, teorie ${cz(t.teorie)}/40,00)</span></td></tr>
        <tr><th>Sebehodnocení</th><td id="sum-seb">${t.seb}/${SEB_MAX}</td></tr>
        <tr><th>Celkem</th><td id="sum-total"><b>${cz(t.celkem)}</b> z 100,00 ${pass ? '· na zápočet (70 b) by to stačilo' : `· na zápočet chybí ${cz(Z.kZapoctu - t.celkem)} b`}</td></tr>
        <tr id="send-row" hidden><th>Výsledky</th><td id="send-status"></td></tr>
      </tbody></table>
      <div class="alert alert-info">U každé hypotézy porovnejte svůj zápis podle APA a interpretaci se vzorovou odpovědí a dejte si 0 až 5 bodů (pod otázkou). Body se hned přičtou.</div>
      ${video}
      ${Q.map((q) => renderQ(q, 'review')).join('')}
      <div class="btn-row center"><button class="btn btn-secondary" id="btn-new2">Začít nový pokus</button></div>`;
    updateSendStatus();
    $('#btn-new2').onclick = () => $('#btn-new').click();
    root().onchange = (e) => {
      const el = e.target;
      if (!el.dataset.seb) return;
      const q = Q.find((x) => x.id === el.dataset.seb);
      S.seb[q.id] = Number(el.value);
      save();
      $('#selftotal-' + q.id).textContent = `Sebehodnocení: ${sebPts(q)} z 5 bodů`;
      $('#grade-' + q.id).textContent = `Získáno ${cz(gradeHyp(q, ans(q)).total + sebPts(q))} bodů z ${cz(q.max)}`;
      const tt = totals();
      $('#sum-seb').textContent = `${tt.seb}/${SEB_MAX}`;
      $('#sum-total').innerHTML = `<b>${cz(tt.celkem)}</b> z 100,00 ${tt.celkem >= Z.kZapoctu ? '· na zápočet (70 b) by to stačilo' : `· na zápočet chybí ${cz(Z.kZapoctu - tt.celkem)} b`}`;
      queueSebSoon();
    };
    root().oninput = null;
    root().onclick = null;
  }

  // zvýraznění tlačítka kurzívy podle místa kurzoru
  function syncToolbar() {
    const a = document.activeElement;
    document.querySelectorAll('.rte-toolbar [data-cmd="italic"]').forEach((b) => {
      b.classList.toggle('on', !!a && a.id === b.parentElement.dataset.for && document.queryCommandState('italic'));
    });
  }
  document.addEventListener('selectionchange', syncToolbar);

  // ------------------------------------------------------------ modální okno
  function openModal(title, body, buttons) {
    closeModal();
    const bd = document.createElement('div');
    bd.className = 'modal-backdrop';
    bd.id = 'modal';
    bd.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div class="modal-header"><h5>${title}</h5></div><div class="modal-body">${body}</div><div class="modal-footer"></div></div>`;
    const ft = bd.querySelector('.modal-footer');
    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.className = 'btn ' + b.cls;
      el.textContent = b.text;
      el.onclick = b.fn;
      ft.appendChild(el);
    });
    bd.addEventListener('click', (e) => { if (e.target === bd) closeModal(); });
    document.body.appendChild(bd);
    ft.querySelector('button').focus();
  }
  function closeModal() { const m = $('#modal'); if (m) m.remove(); }

  // ------------------------------------------------------------ start
  load();
  render();
  if (S && S.finished) flush();
  window.addEventListener('online', flush);
})();
