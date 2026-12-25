'use strict';
const API_BASE = '/api/apps/ppl-finder/';
const $ = id => document.getElementById(id);
const el = (tag, text) => { const node = document.createElement(tag); if (text !== undefined && text !== null) node.textContent = String(text); return node; };

async function api(path, data) {
  const response = await fetch(API_BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify(data || {}),
  });
  let body;
  try { body = await response.json(); } catch { throw Error('App backend unavailable.'); }
  if (!response.ok || (body && body.error)) throw Error((body && body.error) || 'Request failed.');
  return body;
}

function safeURL(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim(), window.location.href);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function renderRows(container, rows, emptyText) {
  if (!Array.isArray(rows) || !rows.length) {
    container.append(el('p', emptyText));
    container.lastChild.className = 'empty';
    return;
  }
  const ul = el('ul');
  ul.className = 'detail-list';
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
    const entries = row.meta && typeof row.meta === 'object' ? Object.entries(row.meta).filter(([, v]) => v !== null && v !== undefined && v !== '') : [];
    if (entries.length) li.append(el('small', entries.map(([k, v]) => k + ': ' + String(v)).join(' · ')));
    ul.append(li);
  });
  container.append(ul);
}

function renderTranscripts(container, value) {
  let rows = [];
  let error = '';
  if (Array.isArray(value)) rows = value;
  else if (value && typeof value === 'object') {
    if (Array.isArray(value.rows)) rows = value.rows;
    if (value.error) error = String(value.error);
  }
  if (error) {
    const p = el('p', error);
    p.className = 'source-error';
    container.append(p);
  }
  if (!rows.length) {
    if (!error) {
      const p = el('p', 'No transcriptions recorded.');
      p.className = 'empty';
      container.append(p);
    }
    return;
  }
  const ul = el('ul');
  ul.className = 'detail-list';
  rows.forEach(item => {
    const li = el('li');
    if (typeof item === 'string') {
      const div = el('div', item);
      div.className = 'detail-info';
      li.append(div);
      ul.append(li);
      return;
    }
    if (!item || typeof item !== 'object') return;
    const title = item.title || item.name || item.videoTitle || 'YouTube video';
    const videoId = item.videoId || item.id || (item.meta && item.meta['Video ID']) || '';
    const url = item.url || (videoId ? 'https://www.youtube.com/watch?v=' + encodeURIComponent(String(videoId)) : '');
    const href = safeURL(url);
    if (href) {
      const a = el('a', String(title) + ' ↗');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      li.append(a);
    } else {
      li.append(el('strong', title));
    }
    const text = item.text || item.transcript || item.content || item.info || '';
    if (text) {
      const div = el('div', text);
      div.className = 'detail-info';
      li.append(div);
    }
    const entries = item.meta && typeof item.meta === 'object' ? Object.entries(item.meta).filter(([, v]) => v !== null && v !== undefined && v !== '') : [];
    if (entries.length) li.append(el('small', entries.map(([k, v]) => k + ': ' + String(v)).join(' · ')));
    ul.append(li);
  });
  container.append(ul);
}

function appendSection(container, title, section, emptyText, transcriptMode) {
  const wrap = el('section');
  wrap.className = 'record-section';
  const rows = Array.isArray(section) ? section : (section && Array.isArray(section.rows) ? section.rows : []);
  const error = section && !Array.isArray(section) && section.error ? String(section.error) : '';
  wrap.append(el('h3', title + ' · ' + rows.length + ' record' + (rows.length === 1 ? '' : 's')));
  if (error) {
    const p = el('p', error);
    p.className = 'source-error';
    wrap.append(p);
  }
  if (transcriptMode) renderTranscripts(wrap, section);
  else if (rows.length) renderRows(wrap, rows, emptyText);
  else if (!error) {
    const p = el('p', emptyText);
    p.className = 'empty';
    wrap.append(p);
  }
  container.append(wrap);
}

function renderDDG(container, ddg) {
  const wrap = el('section');
  wrap.className = 'record-section';
  wrap.append(el('h3', 'DuckDuckGo biography / additional information'));
  if (!ddg || ddg.error) {
    const p = el('p', ddg && ddg.error ? String(ddg.error) : 'No DuckDuckGo data recorded.');
    p.className = ddg && ddg.error ? 'source-error' : 'empty';
    wrap.append(p);
    container.append(wrap);
    return;
  }
  if (ddg.heading) wrap.append(el('strong', ddg.heading));
  const summary = ddg.abstract || ddg.answer || ddg.definition || '';
  if (summary) {
    const p = el('p', summary);
    p.className = 'detail-info';
    wrap.append(p);
  }
  const links = [
    ['Abstract source', ddg.abstractURL],
    ['Definition source', ddg.definitionURL],
    ['Official website', ddg.officialWebsite],
    ['DuckDuckGo redirect', ddg.redirect],
  ];
  links.forEach(([label, url]) => {
    const href = safeURL(url);
    if (!href) return;
    const a = el('a', label + ' ↗');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'inline-block';
    a.style.marginRight = '1rem';
    wrap.append(a);
  });
  if (Array.isArray(ddg.infobox) && ddg.infobox.length) {
    const ul = el('ul');
    ul.className = 'detail-list';
    ddg.infobox.forEach(item => {
      if (!item) return;
      const li = el('li');
      li.append(el('strong', (item.label || 'Field') + ': '), el('span', item.value || ''));
      ul.append(li);
    });
    wrap.append(ul);
  }
  ['results', 'relatedTopics'].forEach(key => {
    const items = Array.isArray(ddg[key]) ? ddg[key] : [];
    if (!items.length) return;
    const ul = el('ul');
    ul.className = 'detail-list';
    items.forEach(item => {
      if (!item) return;
      const li = el('li');
      const href = safeURL(item.url);
      if (href) {
        const a = el('a', (item.text || item.url || 'Open') + ' ↗');
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        li.append(a);
      } else {
        li.textContent = item.text || item.url || 'Untitled item';
      }
      ul.append(li);
    });
    wrap.append(ul);
  });
  container.append(wrap);
}

function renderFinder(container, data) {
  const profile = data && typeof data === 'object' ? data : {};
  renderDDG(container, profile.ddg);
  appendSection(container, 'Arquivo.pt', profile.arquivo, 'No Arquivo.pt records recorded.');
  appendSection(container, 'YouTube (LurkAPI)', profile.youtube, 'No YouTube records recorded.');
  appendSection(container, 'Transcripts', profile.transcripts, 'No transcriptions recorded.', true);
  appendSection(container, 'Arcmira transcripts', profile.arcmira, 'No Arcmira transcript records recorded.');
  appendSection(container, 'X / Twitter posts', profile.twitterPosts, 'No X posts recorded.');
  appendSection(container, 'X / Twitter profiles', profile.twitterProfiles, 'No X profiles recorded.');
}

function renderSearch(container, doc) {
  const wrap = el('section');
  wrap.className = 'record-section';
  wrap.append(el('h3', 'Recorded result rows'));
  renderRows(wrap, Array.isArray(doc.rows) ? doc.rows : [], 'No result rows recorded.');
  if (doc.next) {
    const p = el('p', 'Next page cursor: ' + doc.next);
    p.className = 'history-meta';
    wrap.append(p);
  }
  container.append(wrap);
}

function renderDetailSearch(container, doc) {
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  if (!sections.length) {
    const p = el('p', 'No extended-search sections recorded.');
    p.className = 'empty';
    container.append(p);
    return;
  }
  sections.forEach(section => {
    const title = section && (section.source || section.sourceKey) ? String(section.source || section.sourceKey) : 'Source';
    appendSection(container, title, section, 'No records recorded from this source.');
  });
}

function renderItem(payload) {
  const doc = payload && payload.item ? payload.item : payload;
  const collection = payload && payload.collection ? payload.collection : '';
  $('detailPanel').hidden = false;
  $('detailTitle').textContent = doc.term || (doc.data && doc.data.term) || 'Recorded search';
  const meta = $('detailMeta');
  meta.replaceChildren();
  const addMeta = (label, value) => {
    if (value === undefined || value === null || value === '') return;
    meta.append(el('span', label + ': ' + value));
  };
  addMeta('Recorded', formatDate(doc.createdAt));
  addMeta('Retrieved', formatDate(doc.retrieved));
  addMeta('Kind', doc.kind || (collection === 'ppl_finder_profiles' ? 'finder' : 'search'));
  if (doc.source) addMeta('Source', doc.source);
  if (doc.section) addMeta('Section', doc.section);

  const body = $('detailBody');
  body.replaceChildren();
  if (collection === 'ppl_finder_profiles') {
    renderFinder(body, doc.data || doc);
  } else if (doc.kind === 'detail') {
    renderDetailSearch(body, doc);
  } else {
    renderSearch(body, doc);
  }

  const details = el('details');
  details.className = 'raw-json';
  details.append(el('summary', 'Recorded JSON'));
  const pre = el('pre');
  pre.textContent = JSON.stringify(doc, null, 2);
  details.append(pre);
  body.append(details);
  $('detailPanel').scrollIntoView({ behavior: 'smooth' });
}

function renderList(items) {
  const tbody = $('historyRows');
  tbody.replaceChildren();
  if (!items.length) {
    const row = el('tr');
    const cell = el('td', 'No recorded searches yet.');
    cell.colSpan = 5;
    cell.className = 'text-muted';
    row.append(cell);
    tbody.append(row);
    return;
  }
  items.forEach(item => {
    const row = el('tr');
    const when = el('td', formatDate(item.createdAt));
    const kind = el('td', item.kind === 'detail' ? 'Extended search' : item.kind === 'finder' ? 'Person finder' : 'Search');
    const queryCell = el('td');
    queryCell.append(el('div', item.term || 'Untitled search'));
    queryCell.firstChild.className = 'history-term';
    if (item.retrieved) {
      const retrieved = el('div', 'Retrieved ' + formatDate(item.retrieved));
      retrieved.className = 'history-meta';
      queryCell.append(retrieved);
    }
    const detailsCell = el('td');
    detailsCell.append(el('div', item.source || '—'));
    const detail = el('div', item.detail || '');
    detail.className = 'history-meta';
    detailsCell.append(detail);
    const action = el('td');
    const button = el('button', 'View');
    button.type = 'button';
    button.className = 'btn btn-sm btn-outline-success';
    button.onclick = () => loadItem(item.id);
    action.append(button);
    row.append(when, kind, queryCell, detailsCell, action);
    tbody.append(row);
  });
}

async function loadHistory() {
  $('historyStatus').textContent = 'Loading recorded searches…';
  try {
    const result = await api('history', {});
    const items = Array.isArray(result.items) ? result.items : [];
    renderList(items);
    $('historyStatus').textContent = items.length ? 'Showing ' + items.length + ' recorded search' + (items.length === 1 ? '' : 'es') + '.' : 'No recorded searches yet.';
  } catch (err) {
    renderList([]);
    $('historyStatus').textContent = err.message || 'Could not load history.';
  }
}

async function loadItem(id) {
  $('historyStatus').textContent = 'Loading recorded search details…';
  try {
    const result = await api('history', { id });
    renderItem(result);
    $('historyStatus').textContent = 'Loaded recorded search details.';
  } catch (err) {
    $('historyStatus').textContent = err.message || 'Could not load that recorded search.';
  }
}

$('refreshHistory').onclick = loadHistory;
$('closeDetail').onclick = () => { $('detailPanel').hidden = true; };
loadHistory();
