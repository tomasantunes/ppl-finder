'use strict';
const $ = id => document.getElementById(id);
const el = (tag, text) => { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = String(text); return n; };
const API_BASE = '/api/apps/ppl-finder/';
let keys = { flash: '', runway: '', openai: '', arcmira: '', lurk: '', social: '' };
let collected = null, currentTerm = '', searchSeq = 0, analysisSeq = 0, avatarRun = 0;

const sectionDefs = [
  ['arquivo', 'Arquivo.pt'],
  ['youtube', 'YouTube titles · LurkAPI'],
  ['transcripts', 'YouTube transcripts · LurkAPI'],
  ['arcmira', 'YouTube transcript passages · Arcmira'],
  ['twitterPosts', 'X posts · Social Fetch'],
  ['twitterProfiles', 'X profiles · Social Fetch'],
];

function showKeys(show) {
  $('finderWorkspace').hidden = show;
  $('keysPanel').hidden = !show;
  window.scrollTo(0, 0);
}
$('keysBtn').onclick = () => showKeys(true);
$('closeKeys').onclick = () => showKeys(false);
$('keysForm').onsubmit = async e => {
  e.preventDefault();
  keys = {
    flash: $('flash').value.trim(),
    runway: $('runway').value.trim(),
    openai: $('openai').value.trim(),
    arcmira: $('arcmira').value.trim(),
    lurk: $('lurk').value.trim(),
    social: $('social').value.trim(),
  };
  $('keysSaved').textContent = 'Keys applied for this page session.';
  try {
    await api('settings', { keys });
    $('keysSaved').textContent = 'Keys applied and saved.';
  } catch (err) {
    $('keysSaved').textContent = 'Keys applied for this page session; could not save.';
  }
  showKeys(false);
  $('profileStatus').textContent = 'Provider keys applied. Ready to search.';
};

function rawRequest(path, data, signal) {
  const options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(data) };
  if (signal) options.signal = signal;
  return fetch(API_BASE + path, options);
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
  const value = s.trim();
  if (/^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i.test(value)) return value;
  try {
    const u = new URL(value, window.location.href);
    return ['http:', 'https:'].includes(u.protocol) ? u.href : null;
  } catch { return null; }
}
function sectionRows(section) {
  if (Array.isArray(section)) return section;
  if (section && Array.isArray(section.rows)) return section.rows;
  return [];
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
function renderSection(title, section) {
  const rows = sectionRows(section);
  const error = section && typeof section === 'object' && !Array.isArray(section) ? section.error : '';
  const wrap = el('section');
  wrap.className = 'detail-source';
  const head = el('h3', title);
  const tag = el('span', rows.length + ' record' + (rows.length === 1 ? '' : 's'));
  tag.className = 'tag';
  head.append(' ', tag);
  wrap.append(head);
  if (error) {
    const p = el('p', error);
    p.className = 'source-error';
    wrap.append(p);
  }
  if (rows.length) {
    const ul = el('ul');
    ul.className = 'detail-list';
    for (const row of rows) {
      const li = el('li');
      const href = safeURL(row.url);
      if (href) {
        const a = el('a', row.name || 'Untitled record');
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        li.append(a, ' ↗');
      } else {
        li.append(el('strong', row.name || 'Untitled record'));
      }
      if (row.info) {
        const info = el('div', row.info);
        info.className = 'detail-info';
        li.append(info);
      }
      const metaPairs = row.meta && typeof row.meta === 'object' ? Object.entries(row.meta).filter(([, v]) => v) : [];
      if (metaPairs.length) li.append(el('small', metaPairs.map(([k, v]) => k + ': ' + v).join(' · ')));
      ul.append(li);
    }
    wrap.append(ul);
  }
  return wrap;
}
function renderDuckDuckGo(ddg) {
  const wrap = el('section');
  wrap.className = 'detail-source';
  wrap.append(el('h3', 'Biography and additional information · DuckDuckGo'));
  if (!ddg || typeof ddg !== 'object') return wrap;
  if (ddg.error) {
    const p = el('p', ddg.error);
    p.className = 'source-error';
    wrap.append(p);
  }
  if (ddg.heading) wrap.append(el('h4', ddg.heading));
  if (ddg.abstract) wrap.append(el('p', ddg.abstract));
  if (ddg.abstractUrl) {
    const links = el('div');
    addLink(links, 'DuckDuckGo source', ddg.abstractUrl);
    wrap.append(links);
  }
  if (Array.isArray(ddg.infobox) && ddg.infobox.length) {
    const ul = el('ul');
    ul.className = 'detail-list';
    for (const item of ddg.infobox) {
      if (item && item.label) ul.append(el('li', item.label + ': ' + (item.value || '')));
    }
    wrap.append(ul);
  }
  for (const [label, list] of [['Results', ddg.results], ['Related topics', ddg.related]]) {
    if (Array.isArray(list) && list.length) {
      wrap.append(el('h4', label));
      const ul = el('ul');
      ul.className = 'detail-list';
      for (const item of list) appendTopicItem(ul, item);
      wrap.append(ul);
    }
  }
  return wrap;
}
function renderCollected() {
  const root = $('finderResults');
  root.replaceChildren();
  if (!collected) return;
  let total = 0;
  for (const [key, title] of sectionDefs) {
    const section = collected[key];
    total += sectionRows(section).length;
    root.append(renderSection(title, section));
  }
  root.append(renderDuckDuckGo(collected.duckduckgo));
  $('profileCount').textContent = total + ' records';
}

$('finderForm').onsubmit = async e => {
  e.preventDefault();
  const term = $('finderTerm').value.trim();
  if (!term) return;
  const seq = ++searchSeq;
  avatarRun++;
  analysisSeq++;
  currentTerm = term;
  collected = null;
  $('analysisBtn').disabled = true;
  $('generateAvatars').disabled = true;
  $('analysisOutput').replaceChildren();
  $('analysisStatus').textContent = '';
  $('avatars').replaceChildren();
  $('avatarStatus').textContent = '';
  $('profileCount').textContent = '0 records';
  $('finderResults').replaceChildren();
  $('profileStatus').textContent = 'Searching public sources for ' + term + '…';
  try {
    const result = await api('finder', { term, keys: { ...keys } });
    if (seq !== searchSeq) return;
    collected = result;
    renderCollected();
    $('profileStatus').textContent = 'Finder search completed at ' + new Date(result.retrieved || Date.now()).toLocaleString() + '. Review each source separately.';
    $('analysisBtn').disabled = false;
    $('generateAvatars').disabled = false;
  } catch (err) {
    if (seq !== searchSeq) return;
    $('profileStatus').textContent = err.message || 'Finder search failed.';
  }
};

function renderMarkdown(text) {
  const root = $('analysisOutput');
  root.replaceChildren();
  if (!text) return;
  if (window.marked && typeof window.marked.parse === 'function') {
    const html = window.marked.parse(text);
    if (window.DOMPurify && typeof window.DOMPurify.sanitize === 'function') {
      root.innerHTML = window.DOMPurify.sanitize(html);
      return;
    }
  }
  root.textContent = text;
}
$('analysisBtn').onclick = async () => {
  if (!collected) {
    $('analysisStatus').textContent = 'Run a finder search first.';
    return;
  }
  if (!keys.flash) {
    $('analysisStatus').textContent = 'Apply an Abliteration key in Settings first.';
    return;
  }
  const seq = ++analysisSeq;
  const button = $('analysisBtn');
  button.disabled = true;
  $('analysisStatus').textContent = 'Reading collected evidence…';
  $('analysisOutput').replaceChildren();
  try {
    const result = await api('analysis', { key: keys.flash, term: currentTerm, data: collected });
    if (seq !== analysisSeq) return;
    renderMarkdown(result.text || '');
    $('analysisStatus').textContent = 'AI analysis completed.';
  } catch (err) {
    if (seq !== analysisSeq) return;
    $('analysisStatus').textContent = err.message || 'AI analysis failed.';
  } finally {
    if (seq === analysisSeq) button.disabled = false;
  }
};

function collectKeywords() {
  const parts = [currentTerm];
  if (collected) {
    for (const [key] of sectionDefs) {
      for (const row of sectionRows(collected[key]).slice(0, 30)) {
        if (row && row.name) parts.push(String(row.name));
        if (row && row.info) parts.push(String(row.info).slice(0, 500));
      }
    }
  }
  const counts = new Map();
  const skip = new Set('with from were this that into https http www the and for dos das uma uns umas para por com que não nao do da os as em no na nos nas se ao aos à às'.split(' '));
  for (const word of parts.join(' ').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []) {
    if (!skip.has(word)) counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 20).map(pair => pair[0]);
}

$('generateAvatars').onclick = async () => {
  if (!collected) {
    $('avatarStatus').textContent = 'Run a finder search first.';
    return;
  }
  const model = $('avatarModel').value;
  const key = model === 'gpt-image-2.6-flare' ? keys.openai : keys.runway;
  if (!key) {
    $('avatarStatus').textContent = model === 'gpt-image-2.6-flare' ? 'Apply an OpenAI key in Settings first.' : 'Apply a Runway key in Settings first.';
    return;
  }
  if (!confirm('Submit two paid image illustration requests using ' + model + '?')) return;
  const run = ++avatarRun;
  const button = $('generateAvatars');
  button.disabled = true;
  $('avatars').replaceChildren();
  $('avatarStatus').textContent = 'Submitting two fictional avatar requests using ' + model + '…';
  const keywordText = collectKeywords().join(', ').slice(0, 200) || currentTerm.slice(0, 200);
  const styles = ['real-world avatar', 'virtual symbolic avatar'];
  await Promise.all(styles.map(async style => {
    const fig = el('figure');
    const caption = el('figcaption', style + ' · submitting…');
    fig.append(caption);
    $('avatars').append(fig);
    try {
      const job = await api('image', { key, model, style, words: keywordText, term: currentTerm });
      if (run !== avatarRun) return;
      caption.textContent = style + ' · queued';
      const delay = model === 'gpt-image-2.6-flare' ? 1200 : 5000;
      for (let i = 0; i < 90; i++) {
        await new Promise(done => setTimeout(done, delay));
        if (run !== avatarRun) return;
        const task = await api('task', { id: job.id, key, term: currentTerm });
        if (run !== avatarRun) return;
        if (task.status === 'SUCCEEDED') {
          const url = safeURL(Array.isArray(task.output) ? task.output[0] : '');
          if (!url) throw Error('No image URL returned.');
          const img = el('img');
          img.src = url;
          img.alt = 'Fictional ' + style;
          img.referrerPolicy = 'no-referrer';
          fig.prepend(img);
          caption.textContent = style + ' · ' + model;
          return;
        }
        if (['FAILED', 'CANCELED', 'CANCELLED'].includes(task.status)) throw Error('Generation ' + String(task.status).toLowerCase());
        caption.textContent = style + ' · ' + task.status;
      }
      throw Error('Polling timed out; check image task ' + job.id);
    } catch (err) {
      if (run === avatarRun) caption.textContent = style + ' · ' + err.message;
    }
  }));
  if (run === avatarRun) {
    button.disabled = false;
    $('avatarStatus').textContent = 'Avatar requests finished.';
  }
};

async function loadSavedKeys() {
  try {
    const result = await api('settings', { load: true });
    if (!result || !result.keys || typeof result.keys !== 'object') return;
    const saved = result.keys;
    const fields = ['flash', 'runway', 'openai', 'arcmira', 'lurk', 'social'];
    for (const field of fields) {
      if (typeof saved[field] === 'string') {
        const input = $(field);
        if (input && !input.value) input.value = saved[field];
        keys[field] = saved[field];
      }
    }
  } catch (err) {}
}
loadSavedKeys();
