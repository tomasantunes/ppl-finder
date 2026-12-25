'use strict';
const $ = id => document.getElementById(id);
const el = (tag, text) => { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = text; return n; };
const API_BASE = '/api/apps/ppl-finder/';
let keys = { flash: '', runway: '', lurk: '', social: '' };
let collected = null, profileSeq = 0, avatarRun = 0, profileController = null;

function showKeys(show) {
  $('profileWorkspace').hidden = show;
  $('keysPanel').hidden = !show;
  window.scrollTo(0, 0);
}
$('keysBtn').onclick = () => showKeys(true);
$('profileBtn').onclick = () => showKeys(false);
$('keysForm').onsubmit = e => {
  e.preventDefault();
  keys = { flash: $('flash').value.trim(), runway: $('runway').value.trim(), lurk: $('lurk').value.trim(), social: $('social').value.trim() };
  $('keysSaved').textContent = 'Keys applied for this page session.';
  showKeys(false);
  $('profileStatus').textContent = 'Provider keys applied. Ready to search.';
};

function rawRequest(path, data, signal) {
  const options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(data) };
  if (signal) options.signal = signal;
  return fetch(API_BASE + path, options);
}
async function readError(response, fallback) {
  let message = fallback;
  try { const j = await response.json(); if (j && j.error) message = j.error; } catch {}
  return Error(message);
}
async function api(path, data, signal) {
  const r = await rawRequest(path, data, signal);
  let j;
  try { j = await r.json(); } catch { throw Error('App backend unavailable.'); }
  if (!r.ok || (j && j.error)) throw Error((j && j.error) || 'Request failed.');
  return j;
}
function safeURL(s) {
  if (typeof s !== 'string' || !s.trim()) return null;
  try {
    const u = new URL(s.trim(), window.location.href);
    return ['http:', 'https:'].includes(u.protocol) ? u.href : null;
  } catch { return null; }
}
function addLink(container, label, url) {
  const href = safeURL(url);
  if (!href) return;
  const a = el('a', label + ' ↗');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  container.append(a);
}
function appendTopicItem(ul, item) {
  const li = el('li');
  const text = item && (item.text || item.url) ? String(item.text || item.url) : '';
  const href = item ? safeURL(item.url) : null;
  if (href) {
    const a = el('a', (item.text || item.url || 'Open') + ' ↗');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    li.append(a);
  } else {
    li.textContent = text || 'Untitled item';
  }
  ul.append(li);
}

function renderDDG(ddg) {
  const status = $('ddgStatus'), heading = $('bioHeading'), abstract = $('bioAbstract'), meta = $('bioMeta'), links = $('bioLinks'), info = $('bioInfobox'), related = $('bioRelated');
  heading.textContent = '';
  abstract.textContent = '';
  meta.textContent = '';
  links.replaceChildren();
  info.replaceChildren();
  related.replaceChildren();
  if (!ddg || ddg.error) {
    status.textContent = (ddg && ddg.error) || 'DuckDuckGo returned no data.';
    return;
  }
  status.textContent = 'DuckDuckGo Instant Answer · attribution: DuckDuckGo.';
  heading.textContent = ddg.heading || 'No instant-answer heading.';
  const summary = ddg.abstract || ddg.answer || ddg.definition || '';
  abstract.textContent = summary || 'No biography abstract returned by DuckDuckGo.';
  if (ddg.abstractSource) meta.textContent = 'Abstract source: ' + ddg.abstractSource;
  addLink(links, 'Abstract source', ddg.abstractURL);
  addLink(links, 'Definition source', ddg.definitionURL);
  addLink(links, 'Official website', ddg.officialWebsite);
  addLink(links, 'DuckDuckGo redirect', ddg.redirect);
  if (ddg.answer && ddg.answer !== summary) info.append(el('p', 'Direct answer: ' + ddg.answer));
  if (ddg.definition && ddg.definition !== summary) info.append(el('p', 'Definition: ' + ddg.definition));
  if (Array.isArray(ddg.infobox) && ddg.infobox.length) {
    info.append(el('h3', 'Infobox'));
    const ul = el('ul'); ul.className = 'detail-list';
    ddg.infobox.forEach(item => {
      if (!item) return;
      const li = el('li');
      li.append(el('strong', (item.label || 'Field') + ': '), el('span', item.value || ''));
      ul.append(li);
    });
    info.append(ul);
  }
  if (Array.isArray(ddg.results) && ddg.results.length) {
    related.append(el('h3', 'Direct results'));
    const ul = el('ul'); ul.className = 'detail-list';
    ddg.results.forEach(item => appendTopicItem(ul, item));
    related.append(ul);
  }
  if (Array.isArray(ddg.relatedTopics) && ddg.relatedTopics.length) {
    related.append(el('h3', 'Related topics'));
    const ul = el('ul'); ul.className = 'detail-list';
    ddg.relatedTopics.forEach(item => appendTopicItem(ul, item));
    related.append(ul);
  }
}

function renderRows(container, section, countEl) {
  const rows = section && Array.isArray(section.rows) ? section.rows : [];
  if (countEl) countEl.textContent = rows.length + ' record' + (rows.length === 1 ? '' : 's');
  container.replaceChildren();
  if (!section) { container.append(el('p', 'No data.')); return; }
  if (section.error) {
    const p = el('p', section.error);
    p.className = 'source-error';
    container.append(p);
  }
  if (!rows.length) {
    if (!section.error) container.append(el('p', 'No records returned.'));
    return;
  }
  const ul = el('ul'); ul.className = 'detail-list';
  rows.forEach(row => {
    if (!row || typeof row !== 'object') return;
    const li = el('li');
    const href = safeURL(row.url);
    if (href) {
      const a = el('a', (row.name || 'Untitled record') + ' ↗');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      li.append(a);
    } else {
      li.append(el('strong', row.name || 'Untitled record'));
    }
    if (row.info) {
      const info = el('div', row.info);
      info.className = 'detail-info';
      li.append(info);
    }
    const metaPairs = row.meta && typeof row.meta === 'object' ? Object.entries(row.meta).filter(([, v]) => v !== null && v !== undefined && v !== '') : [];
    if (metaPairs.length) li.append(el('small', metaPairs.map(([k, v]) => k + ': ' + v).join(' · ')));
    ul.append(li);
  });
  container.append(ul);
}

function renderProfile(result) {
  collected = result;
  renderDDG(result.ddg);
  renderRows($('arquivoResults'), result.arquivo, $('arquivoCount'));
  renderRows($('youtubeResults'), result.youtube, $('youtubeCount'));
  renderRows($('twitterResults'), result.twitter, $('twitterCount'));
  $('analysis').textContent = '';
  $('analysisStatus').textContent = 'Collected data ready. Ask for an AI analysis when your Flash key is set.';
  $('art').replaceChildren();
  $('avatarStatus').textContent = '';
  $('analyzeBtn').disabled = false;
  $('generateAvatars').disabled = false;
}

$('profileForm').onsubmit = async e => {
  e.preventDefault();
  const term = $('profileTerm').value.trim();
  if (!term) return;
  if (profileController) profileController.abort();
  profileController = new AbortController();
  const signal = profileController.signal;
  const ticket = ++profileSeq;
  avatarRun++;
  collected = null;
  $('analyzeBtn').disabled = true;
  $('generateAvatars').disabled = true;
  $('analysis').textContent = '';
  $('analysisStatus').textContent = '';
  $('art').replaceChildren();
  $('avatarStatus').textContent = '';
  $('arquivoResults').replaceChildren();
  $('youtubeResults').replaceChildren();
  $('twitterResults').replaceChildren();
  $('arquivoCount').textContent = '0 records';
  $('youtubeCount').textContent = '0 records';
  $('twitterCount').textContent = '0 records';
  $('bioHeading').textContent = '';
  $('bioAbstract').textContent = '';
  $('bioMeta').textContent = '';
  $('bioLinks').replaceChildren();
  $('bioInfobox').replaceChildren();
  $('bioRelated').replaceChildren();
  $('ddgStatus').textContent = 'Requesting DuckDuckGo Instant Answer…';
  $('profileStatus').textContent = 'Collecting Arquivo.pt, YouTube, X/Twitter and DuckDuckGo information…';
  try {
    const result = await api('profile', { term, keys: { lurk: keys.lurk, social: keys.social } }, signal);
    if (ticket !== profileSeq) return;
    renderProfile(result);
    $('profileStatus').textContent = 'Profile data collected at ' + new Date(result.retrieved).toLocaleString() + '.';
  } catch (err) {
    if (ticket === profileSeq && err.name !== 'AbortError') $('profileStatus').textContent = err.message;
  }
};

$('analyzeBtn').onclick = async () => {
  if (!collected) { $('analysisStatus').textContent = 'Run a profile search first.'; return; }
  if (!keys.flash) { $('analysisStatus').textContent = 'Set your Abliteration Flash key in Provider keys first.'; return; }
  const button = $('analyzeBtn');
  button.disabled = true;
  $('analysisStatus').textContent = 'Analyzing collected public records…';
  $('analysis').textContent = '';
  try {
    const data = { ddg: collected.ddg, arquivo: collected.arquivo, youtube: collected.youtube, twitter: collected.twitter };
    const result = await api('profile-analysis', { key: keys.flash, term: collected.term, data });
    $('analysis').textContent = result.text || 'No analysis text returned.';
    $('analysisStatus').textContent = 'Analysis complete.';
  } catch (err) {
    if (err.name !== 'AbortError') $('analysisStatus').textContent = err.message;
  } finally {
    button.disabled = false;
  }
};

function profileKeywords(term, result) {
  const parts = [term];
  const ddg = result.ddg || {};
  if (ddg.heading) parts.push(ddg.heading);
  if (ddg.abstract) parts.push(ddg.abstract);
  if (Array.isArray(ddg.infobox)) ddg.infobox.forEach(item => { if (item && item.value) parts.push(item.value); });
  ['arquivo', 'youtube', 'twitter'].forEach(key => {
    const section = result[key];
    if (section && Array.isArray(section.rows)) {
      section.rows.slice(0, 8).forEach(row => { if (row) { parts.push(row.name || ''); parts.push(row.info || ''); } });
    }
  });
  const counts = new Map();
  const skip = new Set('with from were this that into https http www the and for dos das uma um por para com que não nao os as de da do em no na nos nas'.split(' '));
  for (const w of parts.join(' ').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []) {
    if (!skip.has(w)) counts.set(w, (counts.get(w) || 0) + 1);
  }
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([w]) => w).join(', ');
  return (top || term).slice(0, 200);
}
function reference() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#133d37';
  g.fillRect(0, 0, 512, 512);
  ['#cbed8a', '#6eac95', '#efdbab'].forEach((color, i) => {
    g.fillStyle = color;
    g.beginPath();
    g.arc(132 + i * 112, 180 + (i % 2) * 110, 86, 0, 2 * Math.PI);
    g.fill();
  });
  return c.toDataURL('image/png');
}
$('generateAvatars').onclick = async () => {
  if (!collected) { $('avatarStatus').textContent = 'Run a profile search first.'; return; }
  if (!keys.runway) { $('avatarStatus').textContent = 'Set your Runway key in Provider keys first.'; return; }
  if (!confirm('Submit two paid gen4_image avatar requests to Runway using the collected profile keywords?')) return;
  const run = ++avatarRun;
  const button = $('generateAvatars');
  button.disabled = true;
  $('art').replaceChildren();
  $('avatarStatus').textContent = 'Submitting two avatar requests…';
  const ref = reference();
  const words = profileKeywords(collected.term, collected);
  const jobs = ['real-world avatar', 'virtual symbolic avatar'].map(async style => {
    const fig = el('figure');
    const caption = el('figcaption', style + ' · submitting…');
    fig.append(caption);
    $('art').append(fig);
    try {
      const j = await api('image', { key: keys.runway, style, words, reference: ref });
      if (run !== avatarRun) return;
      caption.textContent = style + ' · queued';
      for (let i = 0; i < 90; i++) {
        await new Promise(done => setTimeout(done, 5000));
        if (run !== avatarRun) return;
        const t = await api('task', { id: j.id, key: keys.runway });
        if (run !== avatarRun) return;
        if (t.status === 'SUCCEEDED') {
          const url = safeURL(Array.isArray(t.output) ? t.output[0] : '');
          if (!url) throw Error('No image URL returned.');
          const img = el('img');
          img.src = url;
          img.alt = 'Fictional ' + style;
          img.referrerPolicy = 'no-referrer';
          fig.prepend(img);
          caption.textContent = style;
          return;
        }
        if (['FAILED', 'CANCELED', 'CANCELLED'].includes(t.status)) throw Error('Generation ' + t.status.toLowerCase());
        caption.textContent = style + ' · ' + t.status;
      }
      throw Error('Polling timed out; check Runway task ' + j.id);
    } catch (err) {
      if (run === avatarRun) caption.textContent = style + ' · ' + err.message;
    }
  });
  await Promise.all(jobs);
  if (run === avatarRun) {
    button.disabled = false;
    $('avatarStatus').textContent = 'Avatar requests finished.';
  }
};

window.addEventListener('beforeunload', () => { if (profileController) profileController.abort(); });
