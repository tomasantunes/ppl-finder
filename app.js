'use strict';
const $ = id => document.getElementById(id);
const el = (tag, text) => { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = text; return n; };
const sourceLabels = { people: 'Wikidata · People', wikidata: 'Wikidata · All entities', gdelt: 'GDELT', gleif: 'GLEIF', arquivo: 'Arquivo.pt', ted: 'TED Europa', arcmira: 'Arcmira', reddit: 'Reddit · r/portugal', lurk: 'LurkAPI · YouTube', social: 'Social Fetch · Bluesky', twitter: 'Social Fetch · X (Twitter)' };
const names = sourceLabels;
const PAGE_SIZE = 5, CACHE_LIMIT = 24, SEARCH_TTL = 300000;
const cache = new Map();
let keys = { flash: '', runway: '', openai: '', contact: '', arcmira: '', redditId: '', redditSecret: '', redditAgent: '', lurk: '', social: '' };
let records = [], page = 0, source = '', retrieved = '', selected = null, serial = 0, briefSeq = 0;
let nextCursor = null, currentTerm = '', currentCacheKey = '', currentSection = '', seenCursors = new Set(), seenTweetIds = new Set();
let searchController = null, detailController = null, detailSeq = 0, loadingMore = false;
let detailResult = null;

function view(settings) { $('workspace').hidden = settings; $('settings').hidden = !settings; window.scrollTo(0, 0); }
$('settingsBtn').onclick = () => view(true);
$('explore').onclick = () => view(false);
$('config').onsubmit = async e => {
  e.preventDefault();
  keys = { flash: $('flash').value.trim(), runway: $('runway').value.trim(), openai: $('openai').value.trim(), contact: $('contact').value.trim(), arcmira: $('arcmira').value.trim(), redditId: $('redditId').value.trim(), redditSecret: $('redditSecret').value.trim(), redditAgent: $('redditAgent').value.trim(), lurk: $('lurk').value.trim(), social: $('social').value.trim() };
  $('saved').textContent = 'Settings applied for this page session.';
  view(false);
  $('status').textContent = 'Settings applied. Ready to search.';
  try {
    await api('settings', { keys });
    $('saved').textContent = 'Settings applied and saved.';
    $('status').textContent = 'Settings applied and saved. Ready to search.';
  } catch (err) {
    $('saved').textContent = 'Settings applied for this page session; could not save: ' + err.message;
    $('status').textContent = 'Settings applied for this session; could not save to MongoDB.';
  }
};
$('source').onchange = () => {
  const v = $('source').value;
  const ted = v === 'ted';
  const twitter = v === 'twitter';
  $('twitterOptions').hidden = !twitter;
  $('term').maxLength = twitter ? 512 : 240;
  const placeholders = { people: 'e.g. Ada Lovelace', wikidata: 'e.g. Banco de Portugal', gdelt: 'e.g. Portugal', gleif: 'e.g. Banco de Portugal', arquivo: 'e.g. Banco de Portugal', ted: 'buyer-country = PRT AND publication-date >= 20260101', arcmira: 'e.g. artificial intelligence', reddit: 'e.g. transportes públicos', lurk: 'e.g. Porto Portugal', social: 'e.g. Lisboa', twitter: 'e.g. "Metro do Porto" OR from:NASA Artemis' };
  $('termLabel').textContent = twitter ? 'X / Twitter search query (up to 512 characters)' : ted ? 'TED expert search expression' : 'Name or public keyword';
  $('term').placeholder = placeholders[v] || 'e.g. Ada Lovelace';
};
$('source').onchange();

function rawRequest(path, data, signal) {
  const options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(data) };
  if (signal) options.signal = signal;
  return fetch('/api/apps/ppl-finder/' + path, options);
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
function abortError() { const error = new Error('Aborted'); error.name = 'AbortError'; return error; }
function makeGdeltGate() {
  let nextAllowed = 0;
  let tail = Promise.resolve();
  function defer(ms) { const value = Number(ms); if (Number.isFinite(value)) nextAllowed = Math.max(nextAllowed, performance.now() + Math.max(0, value)); }
  function wait(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) { reject(signal.reason || abortError()); return; }
      const timer = setTimeout(() => { cleanup(); resolve(); }, Math.max(0, ms));
      function cancel() { clearTimeout(timer); cleanup(); reject(signal.reason || abortError()); }
      function cleanup() { if (signal) signal.removeEventListener('abort', cancel); }
      if (signal) signal.addEventListener('abort', cancel, { once: true });
    });
  }
  function run(send, signal, isCurrent = () => true) {
    const job = tail.then(async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (signal && signal.aborted) throw signal.reason || abortError();
        while (performance.now() < nextAllowed) {
          await wait(nextAllowed - performance.now(), signal);
          if (signal && signal.aborted) throw signal.reason || abortError();
        }
        if (!isCurrent()) return null;
        defer(5000);
        const response = await send(signal);
        if (response.status === 429) {
          const raw = response.headers.get('Retry-After');
          const parsed = raw && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) * 1000 : raw ? Date.parse(raw) - Date.now() : NaN;
          defer(Number.isFinite(parsed) ? Math.max(parsed, 5000) : 5000);
          if (attempt === 0) continue;
        }
        if (!response.ok) throw await readError(response, 'Provider returned HTTP ' + response.status);
        try { return await response.json(); } catch { throw Error('App backend unavailable.'); }
      }
    });
    tail = job.catch(() => {});
    return job;
  }
  return { run, defer };
}
const gdeltGate = makeGdeltGate();

function render() {
  const max = Math.ceil(records.length / PAGE_SIZE);
  if (page > Math.max(0, max - 1)) page = Math.max(0, max - 1);
  $('rows').replaceChildren();
  records.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE).forEach(r => {
    const tr = el('tr', '');
    const td = el('td', '');
    const b = el('button', r.name);
    b.className = 'record';
    b.onclick = () => openRecord(r);
    td.append(b);
    tr.append(td, el('td', r.info || 'No description'), el('td', sourceLabels[source] || source));
    $('rows').append(tr);
  });
  $('count').textContent = records.length + (nextCursor ? '+' : '') + ' records';
  $('page').textContent = max ? `${page + 1} / ${max}${nextCursor ? ' +' : ''}` : '—';
  $('prev').disabled = page <= 0 || loadingMore;
  $('next').disabled = loadingMore || (!(page + 1 < max) && !nextCursor);
}
$('prev').onclick = () => { if (page > 0) { page--; render(); } };
$('next').onclick = async () => {
  const max = Math.ceil(records.length / PAGE_SIZE);
  if (page + 1 < max) { page++; render(); return; }
  await loadNextPage();
};
function dedupeTwitterRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (source !== 'twitter') return list.slice();
  const out = [];
  for (const row of list) {
    const id = row && row.id !== undefined && row.id !== null ? String(row.id) : '';
    if (id) {
      if (seenTweetIds.has(id)) continue;
      seenTweetIds.add(id);
    }
    out.push(row);
  }
  return out;
}
async function loadNextPage() {
  if (loadingMore || !nextCursor) return;
  const cursor = nextCursor;
  if (seenCursors.has(cursor)) { nextCursor = null; render(); return; }
  const ticket = serial;
  loadingMore = true;
  render();
  $('status').textContent = 'Loading more records…';
  try {
    const body = { term: currentTerm, source, contact: keys.contact, keys: { ...keys }, cursor };
    if (source === 'twitter') body.section = currentSection;
    const v = await api('search', body);
    if (ticket !== serial) return;
    seenCursors.add(cursor);
    const rows = dedupeTwitterRows(v.rows);
    if (rows.length) records.push(...rows);
    const proposed = v.next || null;
    nextCursor = proposed && proposed !== cursor && !seenCursors.has(proposed) ? proposed : null;
    if (v.retrieved) retrieved = v.retrieved;
    const cached = cache.get(currentCacheKey);
    if (cached) {
      cached.rows = records.slice();
      cached.next = nextCursor;
      cached.retrieved = retrieved;
      cached.time = Date.now();
    }
    if (rows.length) page++;
    $('status').textContent = rows.length ? 'Loaded ' + rows.length + ' more records.' : (nextCursor ? 'No new records on that page.' : 'No more records.');
  } catch (err) {
    if (ticket === serial && err.name !== 'AbortError') $('status').textContent = err.message;
  } finally {
    if (ticket === serial) { loadingMore = false; render(); }
  }
}
function searchCacheKey(term) { return JSON.stringify([source, term, currentSection, keys.contact, keys.arcmira, keys.redditId, keys.redditSecret, keys.redditAgent, keys.lurk, keys.social]); }
$('searchForm').onsubmit = async e => {
  e.preventDefault();
  if (searchController) searchController.abort();
  cancelDetail();
  searchController = new AbortController();
  const signal = searchController.signal;
  const ticket = ++serial;
  loadingMore = false;
  source = $('source').value;
  const term = $('term').value.trim();
  currentTerm = term;
  currentSection = source === 'twitter' ? $('twitterSection').value : '';
  currentCacheKey = searchCacheKey(term);
  records = []; page = 0; nextCursor = null; retrieved = ''; seenCursors.clear(); seenTweetIds = new Set();
  render();
  $('status').textContent = 'Searching ' + (sourceLabels[source] || source) + '…';
  const body = { term, source, contact: keys.contact, keys: { ...keys } };
  if (source === 'twitter') body.section = currentSection;
  try {
    const cached = cache.get(currentCacheKey);
    if (cached && Date.now() - cached.time < SEARCH_TTL) {
      records = cached.rows.slice();
      nextCursor = cached.next || null;
      retrieved = cached.retrieved || '';
      if (source === 'twitter') seenTweetIds = new Set(records.map(r => r && r.id !== undefined && r.id !== null ? String(r.id) : '').filter(Boolean));
    } else {
      const v = source === 'gdelt' ? await gdeltGate.run(s => rawRequest('search', body, s), signal, () => ticket === serial) : await api('search', body, signal);
      if (ticket !== serial || !v) return;
      records = dedupeTwitterRows(v.rows);
      nextCursor = v.next || null;
      retrieved = v.retrieved || '';
      if (nextCursor && seenCursors.has(nextCursor)) nextCursor = null;
      const entry = { rows: records.slice(), next: nextCursor, retrieved, time: Date.now() };
      if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
      cache.set(currentCacheKey, entry);
    }
    if (ticket !== serial) return;
    if (nextCursor && seenCursors.has(nextCursor)) nextCursor = null;
    render();
    $('status').textContent = records.length ? 'Retrieved ' + new Date(retrieved).toLocaleString() + '. Select a record to inspect it.' : 'No matching records in this result set. Try another spelling or collection.';
  } catch (err) {
    if (ticket === serial && err.name !== 'AbortError') $('status').textContent = err.message;
  }
};
function safeURL(s) {
  if (typeof s === 'string' && /^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i.test(s.trim())) return s.trim();
  try { const u = new URL(s); return ['http:', 'https:'].includes(u.protocol) ? u.href : null; } catch { return null; }
}
function link(label, url) { const href = safeURL(url); if (!href) return; const a = el('a', label + ' ↗'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; $('links').append(a); }
function words(r) { const counts = new Map(), skip = new Set('with from were this that into https http www the and for des com org'.split(' ')); for (const w of (r.name + ' ' + (r.info || '')).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []) if (!skip.has(w)) counts.set(w, (counts.get(w) || 0) + 1); return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 18); }
function map(r) { const c = $('map').getContext('2d'); c.fillStyle = '#133d37'; c.fillRect(0, 0, 800, 330); const nodes = [['Source', sourceLabels[source] || source], ...Object.entries(r.meta || {})].slice(0, 6); c.font = 'bold 20px system-ui'; c.fillStyle = '#eef7de'; c.fillText(r.name, 24, 44, 748); nodes.forEach(([k, v], i) => { const x = i % 2 ? 430 : 40, y = 82 + Math.floor(i / 2) * 82; c.strokeStyle = '#769f88'; c.beginPath(); c.moveTo(396, 54); c.lineTo(x + 150, y); c.stroke(); c.fillStyle = '#245249'; c.fillRect(x, y, 328, 66); c.fillStyle = '#cbed8a'; c.font = 'bold 13px system-ui'; c.fillText('◆  ' + k.toUpperCase(), x + 12, y + 22, 300); c.fillStyle = '#fff'; c.font = '17px system-ui'; c.fillText(v, x + 12, y + 48, 300); }); }
function cancelDetail() { detailSeq++; if (detailController) { detailController.abort(); detailController = null; } selected = null; detailResult = null; $('detail').hidden = true; $('detailResults').replaceChildren(); $('detailStatus').textContent = ''; $('detailRetry').hidden = true; }
$('closeDetail').onclick = cancelDetail;
function openRecord(r) {
  selected = { ...r, source: sourceLabels[source] || source, sourceKey: source, retrieved };
  detailResult = null;
  $('detail').hidden = false;
  $('name').textContent = r.name;
  $('context').textContent = r.info || 'No description';
  $('links').replaceChildren();
  link('Source record', r.url);
  link('Web search', 'https://www.google.com/search?q=' + encodeURIComponent('"' + r.name + '"'));
  $('cloud').replaceChildren();
  for (const [w, n] of words(r)) { const tag = el('span', w); tag.style.fontSize = Math.min(38, 15 + 5 * n) + 'px'; $('cloud').append(tag); }
  map(r);
  $('question').value = '';
  $('art').replaceChildren();
  $('illustrate').disabled = false;
  $('detailStatus').textContent = 'Searching all configured sources for ' + r.name + '…';
  $('detailRetry').hidden = true;
  $('detailResults').replaceChildren();
  $('detail').scrollIntoView({ behavior: 'smooth' });
  if (keys.flash) brief(); else $('brief').textContent = 'Set your Flash key in Settings to request an evidence brief.';
  startDetailSearch(selected);
}
async function startDetailSearch(record) {
  const seq = ++detailSeq;
  if (detailController) detailController.abort();
  detailController = new AbortController();
  const controller = detailController;
  const current = () => seq === detailSeq && detailController === controller && selected === record;
  $('detailStatus').textContent = 'Searching all configured sources for ' + record.name + '…';
  $('detailRetry').hidden = true;
  $('detailResults').replaceChildren();
  detailResult = null;
  const term = (record.name || 'Untitled record').slice(0, 240);
  const body = { term, record: { name: record.name, info: record.info || '', url: record.url || '', source: record.source || '', meta: record.meta || {} }, contact: keys.contact, keys: { ...keys }, source: record.sourceKey || '' };
  try {
    const result = await gdeltGate.run(signal => rawRequest('detail', body, signal), controller.signal, current);
    if (!result || !current()) return;
    renderDetailResults(result);
  } catch (err) {
    if (!current() || err.name === 'AbortError') return;
    $('detailStatus').textContent = err.message || 'Extended search failed.';
    $('detailResults').replaceChildren();
    $('detailRetry').hidden = false;
  }
}
$('detailRetry').onclick = () => { if (selected) startDetailSearch(selected); };
function renderDetailResults(result) {
  detailResult = result;
  const sections = Array.isArray(result.sections) ? result.sections : [];
  const total = sections.reduce((n, s) => n + (Array.isArray(s.rows) ? s.rows.length : 0), 0);
  const foundSources = sections.filter(s => Array.isArray(s.rows) && s.rows.length).length;
  $('detailStatus').textContent = total ? 'Extended search found ' + total + ' records across ' + foundSources + ' source' + (foundSources === 1 ? '' : 's') + '.' : 'Extended search found no additional records in configured sources.';
  $('detailRetry').hidden = true;
  const root = $('detailResults');
  root.replaceChildren();
  for (const section of sections) {
    const rows = Array.isArray(section.rows) ? section.rows : [];
    if (!rows.length && !section.error) continue;
    const wrap = el('section');
    wrap.className = 'detail-source';
    const head = el('h4', section.source || sourceLabels[section.sourceKey] || section.sourceKey || 'Source');
    const tag = el('span', rows.length + ' record' + (rows.length === 1 ? '' : 's'));
    tag.className = 'tag';
    head.append(' ', tag);
    wrap.append(head);
    if (section.error) { const p = el('p', section.error); p.className = 'source-error'; wrap.append(p); }
    if (rows.length) {
      const ul = el('ul');
      ul.className = 'detail-list';
      for (const row of rows) {
        const li = el('li');
        const href = safeURL(row.url);
        if (href) { const a = el('a', row.name || 'Untitled record'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.append(a, ' ↗'); }
        else li.append(el('strong', row.name || 'Untitled record'));
        if (row.info) { const info = el('div', row.info); info.className = 'detail-info'; li.append(info); }
        const metaPairs = row.meta && typeof row.meta === 'object' ? Object.entries(row.meta).filter(([, v]) => v) : [];
        if (metaPairs.length) li.append(el('small', metaPairs.map(([k, v]) => k + ': ' + v).join(' · ')));
        ul.append(li);
      }
      wrap.append(ul);
    }
    root.append(wrap);
  }
  if (!sections.length) root.append(el('p', 'No configured sources returned data.'));
}
async function exportPDF() {
  const r = selected;
  if (!r) return;
  const button = $('exportPdf');
  const oldLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Preparing PDF…';
  try {
    const JsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!JsPDF) throw Error('PDF library is unavailable. Check your connection and try again.');
    const doc = new JsPDF({ unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 42;
    const maxWidth = pageWidth - margin * 2;
    const bottom = pageHeight - 48;
    let y = 54;
    function ensure(space = 16) {
      if (y + space > bottom) { doc.addPage(); y = 54; }
    }
    function normal(size = 10) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(size);
      doc.setTextColor(35, 45, 45);
    }
    function heading(text) {
      ensure(26);
      y += 8;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(19, 61, 55);
      doc.text(String(text), margin, y);
      y += 18;
      normal(10);
    }
    function para(text, opts = {}) {
      const size = opts.size || 10;
      const lineHeight = opts.lineHeight || size + 4;
      normal(size);
      if (opts.color) doc.setTextColor(opts.color[0], opts.color[1], opts.color[2]);
      const lines = doc.splitTextToSize(String(text ?? '') || '—', maxWidth);
      for (const line of lines) {
        ensure(lineHeight);
        doc.text(line, margin, y);
        y += lineHeight;
      }
      y += opts.gap === undefined ? 4 : opts.gap;
      doc.setTextColor(35, 45, 45);
    }

    normal(9);
    doc.setTextColor(83, 104, 95);
    doc.text('FIELDNOTES · PUBLIC RECORD EXPORT', margin, y);
    y += 20;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.setTextColor(19, 61, 55);
    const titleLines = doc.splitTextToSize(r.name || 'Untitled record', maxWidth);
    for (const line of titleLines) {
      ensure(26);
      doc.text(line, margin, y);
      y += 26;
    }
    normal(9);
    doc.setTextColor(83, 104, 95);
    doc.text('Generated ' + new Date().toLocaleString(), margin, y);
    y += 20;

    heading('Record details');
    para('Name: ' + (r.name || 'Untitled record'));
    para('Source: ' + (r.source || sourceLabels[r.sourceKey] || r.sourceKey || 'Unknown'));
    if (r.retrieved) para('Retrieved: ' + r.retrieved);
    para('Description / context: ' + (r.info || 'No description'));
    if (r.url) para('Source record URL: ' + r.url);
    para('Web search URL: https://www.google.com/search?q=' + encodeURIComponent('"' + (r.name || '') + '"'));
    const metaEntries = r.meta && typeof r.meta === 'object' ? Object.entries(r.meta).filter(([, v]) => v !== null && v !== undefined && v !== '') : [];
    if (metaEntries.length) {
      heading('Record metadata');
      for (const [k, v] of metaEntries) para(k + ': ' + v);
    }

    heading('Extended search');
    if (!detailResult) {
      para('Extended search results are not available yet, or the request was cancelled.');
    } else {
      const sections = Array.isArray(detailResult.sections) ? detailResult.sections : [];
      if (!sections.length) para('No configured sources returned data.');
      for (const section of sections) {
        const rows = Array.isArray(section.rows) ? section.rows : [];
        const label = section.source || sourceLabels[section.sourceKey] || section.sourceKey || 'Source';
        para(label + ' · ' + rows.length + ' record' + (rows.length === 1 ? '' : 's'), { size: 11, gap: 2 });
        if (section.error) para('Error: ' + section.error, { size: 9, gap: 2 });
        if (!rows.length && !section.error) para('No records returned.', { size: 9, gap: 2 });
        rows.forEach((row, index) => {
          para((index + 1) + '. ' + (row.name || 'Untitled record'), { size: 10, gap: 1 });
          if (row.info) para('   ' + row.info, { size: 9, gap: 1 });
          if (row.url) para('   URL: ' + row.url, { size: 9, gap: 1 });
          const entries = row.meta && typeof row.meta === 'object' ? Object.entries(row.meta).filter(([, v]) => v) : [];
          if (entries.length) para('   ' + entries.map(([k, v]) => k + ': ' + v).join(' · '), { size: 8, gap: 1 });
        });
      }
    }

    heading('Keyword cloud');
    const keywords = words(r).map(v => v[0]);
    para(keywords.length ? keywords.join(' · ') : 'No keywords extracted from the record.');

    heading('Evidence map');
    try {
      const mapData = $('map').toDataURL('image/png');
      const mapHeight = maxWidth * 330 / 800;
      ensure(mapHeight + 12);
      doc.addImage(mapData, 'PNG', margin, y, maxWidth, mapHeight);
      y += mapHeight + 12;
    } catch (err) {
      para('Evidence map could not be embedded in the PDF.');
    }

    heading('Research brief');
    const question = ($('question').value || '').trim();
    if (question) para('Question: ' + question, { size: 9, gap: 2 });
    const briefText = ($('brief').textContent || '').trim();
    para(briefText || 'No research brief available in this session.');

    heading('Illustrated avatars');
    const figures = Array.from(document.querySelectorAll('#art figure'));
    if (!figures.length) para('No illustrations generated in this session.');
    figures.forEach((figure, index) => {
      const caption = (figure.querySelector('figcaption')?.textContent || '').trim();
      const img = figure.querySelector('img');
      if (caption) para(caption, { size: 9, gap: 2 });
      if (img && img.complete && img.naturalWidth && img.naturalHeight) {
        try {
          const width = Math.min(maxWidth * 0.7, img.naturalWidth);
          const height = width * img.naturalHeight / img.naturalWidth;
          ensure(height + 12);
          const src = img.currentSrc || img.src || '';
          const format = /\.(jpe?g)(\?|$)/i.test(src) || src.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
          doc.addImage(img, format, margin, y, width, height);
          y += height + 12;
        } catch (err) {
          para('Image URL: ' + (img.src || 'unavailable'), { size: 8, gap: 2 });
        }
      } else if (img) {
        para('Image URL: ' + (img.src || 'unavailable'), { size: 8, gap: 2 });
      } else if (!caption) {
        para('Illustration ' + (index + 1) + ' is not ready.', { size: 9, gap: 2 });
      }
    });

    const totalPages = doc.internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(110, 124, 116);
      doc.text('Fieldnotes · page ' + i + ' of ' + totalPages, margin, pageHeight - 24);
    }
    const slug = (r.name || 'record').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'record';
    doc.save('fieldnotes-' + slug + '.pdf');
  } catch (err) {
    console.error(err);
    alert('Could not export PDF: ' + (err && err.message ? err.message : 'Unknown error'));
  } finally {
    button.disabled = false;
    button.textContent = oldLabel;
  }
}
$('exportPdf').onclick = exportPDF;

async function brief() {
  if (!selected) return;
  const r = selected, seq = ++briefSeq;
  $('brief').textContent = 'Reading selected record…';
  try {
    const j = await api('brief', { key: keys.flash, record: r, question: $('question').value || 'Summarize the documented public background and assess the evidence.' });
    if (r === selected && seq === briefSeq) $('brief').textContent = j.text;
  } catch (e) {
    if (r === selected && seq === briefSeq) $('brief').textContent = e.message;
  }
}
$('askForm').onsubmit = e => { e.preventDefault(); brief(); };
function reference() { const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#133d37'; g.fillRect(0, 0, 512, 512); ['#cbed8a', '#6eac95', '#efdbab'].forEach((color, i) => { g.fillStyle = color; g.beginPath(); g.arc(132 + i * 112, 180 + i % 2 * 110, 86, 0, 2 * Math.PI); g.fill(); }); return c.toDataURL('image/png'); }
$('illustrate').onclick = async () => {
  const r = selected;
  const model = $('imageModel').value;
  const key = model === 'gpt-image-2.6-flare' ? keys.openai : keys.runway;
  if (!r) return;
  if (!key) { $('art').textContent = model === 'gpt-image-2.6-flare' ? 'Apply your OpenAI key in Settings first.' : 'Apply your Runway key in Settings first.'; return; }
  if (!confirm('Submit two paid image illustration requests using ' + model + ' for the record keywords?')) return;
  $('illustrate').disabled = true;
  $('art').replaceChildren();
  await Promise.all(['editorial emblem', 'virtual avatar with surreal dream-world motifs'].map(async style => {
    const fig = el('figure', ''), caption = el('figcaption', style + ' · submitting…');
    fig.append(caption);
    $('art').append(fig);
    try {
      const j = await api('image', { key, model, style, words: words(r).map(v => v[0]).join(', ').slice(0, 200), reference: reference(), term: r.name || '' });
      caption.textContent = style + ' · queued';
      const delay = model === 'gpt-image-2.6-flare' ? 1200 : 5000;
      for (let i = 0; i < 90; i++) {
        await new Promise(done => setTimeout(done, delay));
        if (r !== selected) return;
        const t = await api('task', { id: j.id, key, term: r.name || '' });
        if (t.status === 'SUCCEEDED') { const url = safeURL(t.output[0]); if (!url) throw Error('No image URL returned.'); const img = el('img', ''); img.src = url; img.alt = 'Fictional ' + style; img.referrerPolicy = 'no-referrer'; fig.prepend(img); caption.textContent = style + ' · ' + model; return; }
        if (['FAILED', 'CANCELED', 'CANCELLED'].includes(t.status)) throw Error('Generation ' + t.status.toLowerCase());
        caption.textContent = style + ' · ' + t.status;
      }
      throw Error('Polling timed out; check image task ' + j.id);
    } catch (e) { caption.textContent = style + ' · ' + e.message; }
  }));
  if (r === selected) $('illustrate').disabled = false;
};

function addHistoryLink() {
  if (document.getElementById('historyLink')) return;
  const before = $('settingsBtn');
  if (!before || !before.parentNode) return;
  const a = el('a', 'Search history');
  a.id = 'historyLink';
  a.href = 'history.html';
  a.style.cssText = 'margin:0 12px; font-weight:600; white-space:nowrap;';
  before.parentNode.insertBefore(a, before);
}
addHistoryLink();

async function loadSettings() {
  try {
    const j = await api('settings', { load: true });
    if (!j || !j.keys || typeof j.keys !== 'object') return;
    const saved = j.keys;
    const fields = ['flash', 'runway', 'openai', 'contact', 'arcmira', 'redditId', 'redditSecret', 'redditAgent', 'lurk', 'social'];
    const next = { ...keys };
    for (const field of fields) {
      if (typeof saved[field] === 'string') {
        const input = $(field);
        if (input && !input.value) input.value = saved[field];
        next[field] = saved[field];
      }
    }
    keys = next;
  } catch (err) {}
}
loadSettings();

window.addEventListener('beforeunload', () => { if (searchController) searchController.abort(); if (detailController) detailController.abort(); });
