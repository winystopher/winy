import * as db from './db.js';
import { PLATFORMS, counts, progress } from './count.js';
import { diffLines } from './diff.js';
import * as nav from './textnav.js';
import { MODES, buildRequest } from './prompts.js';

const $ = id => document.getElementById(id);
const fmt = n => n.toLocaleString('ko-KR');
const uid = () => crypto.randomUUID();
const now = () => Date.now();

const st = {
  works: [], work: null, chapters: [], ch: null,
  enabled: ['munpia', 'novelpia', 'norm5000'], customTarget: 5000,
  met: {}, dirty: false, savedAt: 0,
};
let saveTimer = 0;
const DEFAULT_CLAUDE = 'https://claude.ai/new';

// ---------- 모달 / 토스트 ----------
function modal(build) {
  return new Promise(resolve => {
    const root = $('modal-root');
    const box = document.createElement('div');
    box.className = 'modal';
    box.setAttribute('role', 'dialog');
    const onKey = e => { if (e.key === 'Escape') close(null); };
    const close = v => { removeEventListener('keydown', onKey); root.replaceChildren(); resolve(v); };
    build(box, close);
    root.replaceChildren(box);
    addEventListener('keydown', onKey);
    // a stray tap outside must not throw away typed text
    root.onclick = e => { if (e.target === root && !box.querySelector('input[type=text]')) close(null); };
    box.querySelector('input[type=text]')?.focus();
  });
}
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}
function ask({ title, text, value, okLabel = '확인', danger = false }) {
  return modal((box, close) => {
    const input = value === undefined ? null : el('input', { type: 'text', value });
    const ok = el('button', { className: 'btn ' + (danger ? 'danger' : 'primary'), textContent: okLabel, id: 'modal-ok' });
    const no = el('button', { className: 'btn', textContent: '취소', id: 'modal-cancel' });
    ok.onclick = () => close(input ? input.value : true);
    no.onclick = () => close(null);
    if (input) input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) ok.click(); };
    box.append(el('h3', { textContent: title }));
    if (text) box.append(el('p', { textContent: text }));
    if (input) box.append(input);
    box.append(el('div', { className: 'acts' }, no, ok));
  });
}
function toast(msg, ms = 4000) {
  const t = el('div', { className: 'toast', textContent: msg });
  $('toasts').append(t);
  setTimeout(() => t.remove(), ms);
}

// ---------- 설정 ----------
async function loadSettings() {
  const p = await db.get('settings', 'platforms');
  if (p) st.enabled = p.value;
  st.claudeUrl = (await db.get('settings', 'claudeUrl'))?.value ?? DEFAULT_CLAUDE;
  st.shareToClaude = (await db.get('settings', 'shareToClaude'))?.value ?? true;
  const c = await db.get('settings', 'customTarget');
  if (c) st.customTarget = c.value;
}
const activePlatforms = () =>
  PLATFORMS.filter(p => st.enabled.includes(p.id)).map(p => p.id === 'custom' ? { ...p, min: st.customTarget } : p);

function openSettings() {
  modal((box, close) => {
    box.append(el('h3', { textContent: '설정' }));
    const boxes = PLATFORMS.map(p => {
      const cb = el('input', { type: 'checkbox', checked: st.enabled.includes(p.id), id: 'pf-' + p.id });
      box.append(el('label', { className: 'opt' }, cb,
        el('span', {}, `${p.label}${p.id === 'custom' ? '' : ' · ' + fmt(p.min) + '자'}`, el('small', { textContent: p.note }))));
      return [p.id, cb];
    });
    box.append(el('p', { className: 'muted', textContent: '내 목표 글자 수 (공백 포함)' }));
    const num = el('input', { type: 'number', min: 1, value: st.customTarget, id: 'custom-target' });
    const ok = el('button', { className: 'btn primary', textContent: '저장', id: 'settings-ok' });
    const no = el('button', { className: 'btn', textContent: '닫기' });
    no.onclick = () => close(null);
    ok.onclick = async () => {
      st.enabled = boxes.filter(([, cb]) => cb.checked).map(([id]) => id);
      st.customTarget = Math.max(1, parseInt(num.value, 10) || 5000);
      await db.put('settings', { key: 'platforms', value: st.enabled });
      await db.put('settings', { key: 'customTarget', value: st.customTarget });
      const u = url.value.trim();
      st.claudeUrl = !u ? DEFAULT_CLAUDE : /^https?:\/\//.test(u) ? u : 'https://' + u;
      await db.put('settings', { key: 'claudeUrl', value: st.claudeUrl });
      st.shareToClaude = sh.checked;
      await db.put('settings', { key: 'shareToClaude', value: st.shareToClaude });
      st.met = metMap(st.ch?.body ?? '');
      renderStatus();
      close(true);
    };
    const sh = el('input', { type: 'checkbox', checked: st.shareToClaude, id: 'share-claude' });
    box.append(el('label', { className: 'opt' }, sh, el('span', {}, 'Claude 평가 때 공유 시트로 Claude 앱에 바로 넘기기', el('small', { textContent: '끄면 Claude 웹사이트를 열고 붙여넣는 방식' }))));
    const url = el('input', { type: 'url', value: st.claudeUrl, id: 'claude-url', placeholder: 'https://claude.ai/project/...' });
    box.append(num, el('p', { className: 'muted', textContent: 'Claude 평가용 프로젝트 주소 (Claude 프로젝트 화면의 주소를 복사해 붙여넣기)' }), url, el('div', { className: 'acts' }, no, ok));
  });
}

// ---------- 상태바 ----------
const metMap = text => Object.fromEntries(progress(text, activePlatforms()).map(r => [r.id, r.met]));

function renderStatus() {
  const text = st.ch ? $('body').value : '';
  const c = counts(text);
  $('counts').textContent = `공백 포함 ${fmt(c.withSpaces)}자 · 공백 제외 ${fmt(c.withoutSpaces)}자`;
  $('chips').replaceChildren(...progress(text, activePlatforms()).map(r => {
    const chip = el('div', { className: 'chip' + (r.met ? ' met' : '') });
    chip.dataset.id = r.id;
    chip.append(el('div', { textContent: `${r.met ? '✓ ' : ''}${r.label} ${fmt(r.value)}/${fmt(r.min)}` }));
    const bar = el('div', { className: 'bar' }, el('i'));
    bar.firstChild.style.width = Math.min(100, r.value / r.min * 100) + '%';
    chip.append(bar);
    return chip;
  }));
}
// 기준선을 막 넘은 경우에만 알린다. 아래로 내려갔다 다시 넘으면 또 알린다.
function checkCrossing() {
  for (const r of progress($('body').value, activePlatforms())) {
    if (r.met && st.met[r.id] === false) toast(`${r.label} 기준 ${fmt(r.min)}자 달성`);
    st.met[r.id] = r.met;
  }
}

// ---------- 저장 ----------
function renderSaved() {
  const s = $('saved');
  if (st.dirty) { s.textContent = '저장 중…'; return; }
  if (!st.savedAt) { s.textContent = '저장됨'; return; }
  const sec = (now() - st.savedAt) / 1000;
  s.textContent = '저장됨 · ' + (sec < 60 ? '방금' : sec < 3600 ? `${Math.floor(sec / 60)}분 전` : `${Math.floor(sec / 3600)}시간 전`);
}
function scheduleSave() {
  st.dirty = true;
  renderSaved();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 600);
}
async function flush() {
  clearTimeout(saveTimer);
  if (!st.dirty || !st.ch) return;
  st.dirty = false;
  st.ch.title = $('title').value;
  st.ch.body = $('body').value;
  st.ch.updatedAt = now();
  st.savedAt = st.ch.updatedAt;
  await db.put('chapters', st.ch);
  if (st.work) { st.work.updatedAt = st.ch.updatedAt; await db.put('works', st.work); }
  renderSaved();
  renderChapters();
}

// ---------- 스냅샷 ----------
async function snaps(chapterId) {
  return (await db.byIndex('snapshots', 'chapterId', chapterId)).sort((a, b) => b.createdAt - a.createdAt);
}
async function addSnap(ch, kind, label = '') {
  const s = { id: uid(), chapterId: ch.id, title: ch.title, body: ch.body, createdAt: now(), label, kind };
  await db.put('snapshots', s);
  if (kind === 'auto') {
    const old = (await snaps(ch.id)).filter(x => x.kind === 'auto').slice(50);
    if (old.length) await db.delMany('snapshots', old.map(x => x.id));
  }
  return s;
}
async function autoSnap(ch) {
  if (!ch) return;
  const [latest] = await snaps(ch.id);
  if (latest ? latest.body === ch.body : !ch.body) return;
  await addSnap(ch, 'auto');
}
const KIND = { auto: '자동', manual: '수동', 'before-restore': '복원 전' };

async function renderVersions() {
  const box = $('versions');
  if (!st.ch) { box.replaceChildren(); return; }
  const list = await snaps(st.ch.id);
  box.replaceChildren(...(list.length ? list.map(s => {
    const d = new Date(s.createdAt);
    const meta = el('div', { className: 'meta' },
      el('span', { className: 'tag', textContent: KIND[s.kind] }),
      `${d.toLocaleString('ko-KR')} · ${fmt(counts(s.body).withSpaces)}자`);
    const name = s.label ? el('div', { textContent: s.label }) : '';
    const diffBox = el('div');
    const bDiff = el('button', { className: 'btn', textContent: '변경 보기' });
    const bRes = el('button', { className: 'btn', textContent: '복원' });
    bDiff.onclick = () => {
      if (diffBox.firstChild) { diffBox.replaceChildren(); return; }
      const cur = $('body').value;
      const wrap = el('div', { className: 'diff' }, ...collapseSame(diffLines(s.body, cur)).map(l =>
        el('div', { className: l.type, textContent: l.type === 'gap' ? `⋯ 같은 줄 ${l.n}개 ⋯` : (l.type === 'add' ? '+ ' : l.type === 'del' ? '- ' : '  ') + l.text })));
      diffBox.append(el('p', { className: 'muted', textContent: '이 버전 → 현재 글' }), wrap);
    };
    bRes.onclick = async () => {
      if (!await ask({ title: '이 버전으로 복원할까요?', text: '지금 글은 "복원 전" 버전으로 먼저 저장됩니다.', okLabel: '복원' })) return;
      await flush();
      await addSnap(st.ch, 'before-restore');
      $('title').value = s.title;
      $('body').value = s.body;
      st.dirty = true;
      st.met = metMap(s.body);
      await flush();
      renderStatus();
      renderVersions();
      toast('복원했습니다');
    };
    const item = el('div', { className: 'ver' }, meta, name, el('div', { className: 'acts' }, bDiff, bRes), diffBox);
    return item;
  }) : [el('p', { className: 'muted', style: 'padding:0 16px', textContent: '저장된 버전이 없습니다.' })]));
}

// ---------- 목록 ----------
function renderWorks() {
  $('works').replaceChildren(...st.works.map(w => {
    const name = el('button', { className: 'name', textContent: w.title, title: w.title });
    name.onclick = () => selectWork(w.id);
    const ren = el('button', { className: 'btn icon', textContent: '✎', ariaLabel: '작품 이름 바꾸기' });
    ren.onclick = async () => {
      const t = await ask({ title: '작품 이름', value: w.title });
      if (t?.trim()) { w.title = t.trim(); w.updatedAt = now(); await db.put('works', w); renderWorks(); }
    };
    const rm = el('button', { className: 'btn icon', textContent: '✕', ariaLabel: '작품 삭제' });
    rm.onclick = () => deleteWork(w);
    return el('div', { className: 'row' + (st.work?.id === w.id ? ' active' : '') }, name, ren, rm);
  }));
  $('chapters-box').style.display = st.work ? '' : 'none';
  $('work-name').textContent = st.work ? st.work.title : '';
}
function renderChapters() {
  $('chapters').replaceChildren(...st.chapters.map((c, i) => {
    const name = el('button', { className: 'name', textContent: `${i + 1}. ${c.title || '제목 없음'}` });
    name.onclick = () => selectChapter(c.id);
    const up = el('button', { className: 'btn icon', textContent: '↑', ariaLabel: '위로', disabled: i === 0 });
    const dn = el('button', { className: 'btn icon', textContent: '↓', ariaLabel: '아래로', disabled: i === st.chapters.length - 1 });
    up.onclick = () => move(i, -1);
    dn.onclick = () => move(i, 1);
    const rm = el('button', { className: 'btn icon', textContent: '✕', ariaLabel: '회차 삭제' });
    rm.onclick = () => deleteChapter(c);
    return el('div', { className: 'row' + (st.ch?.id === c.id ? ' active' : '') }, name, up, dn, rm);
  }));
}
async function move(i, d) {
  await flush();
  const a = st.chapters[i], b = st.chapters[i + d];
  [a.order, b.order] = [b.order, a.order];
  await db.putMany('chapters', [a, b]);
  st.chapters.sort((x, y) => x.order - y.order);
  renderChapters();
}

// ---------- 선택 / 생성 / 삭제 ----------
function showEditor() {
  const has = !!st.ch;
  renderReviews();
  document.body.classList.toggle('no-chapter', !has);
  if (!has) {
    const noWork = !st.work;
    $('empty-text').textContent = noWork ? '아직 작품이 없습니다.' : '이 작품에는 회차가 없습니다.';
    $('empty-btn').textContent = noWork ? '첫 작품 만들기' : '첫 회차 만들기';
    $('empty-btn').onclick = noWork ? addWork : addChapter;
  }
  $('title').value = st.ch?.title ?? '';
  $('body').value = st.ch?.body ?? '';
  st.met = metMap($('body').value);
  renderStatus();
}
async function leaveChapter() {
  await flush();
  await autoSnap(st.ch);
}
async function selectWork(id, chapterId) {
  await leaveChapter();
  st.work = st.works.find(w => w.id === id) ?? null;
  st.chapters = st.work ? (await db.byIndex('chapters', 'workId', id)).sort((a, b) => a.order - b.order) : [];
  st.ch = st.chapters.find(c => c.id === chapterId) ?? st.chapters[0] ?? null;
  if (st.work) await db.put('settings', { key: 'last', value: { work: st.work.id, chapter: st.ch?.id } });
  renderWorks(); renderChapters(); showEditor(); renderVersions();
}
async function selectChapter(id) {
  if (st.ch?.id === id) return closeSideIfNarrow();
  await leaveChapter();
  st.ch = st.chapters.find(c => c.id === id);
  await db.put('settings', { key: 'last', value: { work: st.work.id, chapter: id } });
  renderChapters(); showEditor(); renderVersions(); renderReviews();
  closeSideIfNarrow();
}
async function addWork() {
  const t = await ask({ title: '새 작품', value: '' });
  if (!t?.trim()) return;
  const w = { id: uid(), title: t.trim(), createdAt: now(), updatedAt: now() };
  await db.put('works', w);
  st.works.push(w);
  await selectWork(w.id);
  await addChapter();
}
async function addChapter() {
  if (!st.work) return;
  await leaveChapter();
  const order = st.chapters.reduce((m, c) => Math.max(m, c.order), 0) + 1;
  const c = { id: uid(), workId: st.work.id, order, title: `${order}화`, body: '', updatedAt: now() };
  await db.put('chapters', c);
  await db.put('settings', { key: 'last', value: { work: st.work.id, chapter: c.id } });
  st.chapters.push(c);
  st.ch = c;
  renderChapters(); showEditor(); renderVersions();
  $('body').focus();
}
async function deleteWork(w) {
  if (!await ask({ title: '작품을 삭제할까요?', text: `"${w.title}"의 모든 회차와 버전이 지워집니다. 되돌릴 수 없습니다.`, okLabel: '삭제', danger: true })) return;
  await flush();
  const chs = await db.byIndex('chapters', 'workId', w.id);
  for (const c of chs) await db.delMany('snapshots', (await snaps(c.id)).map(s => s.id));
  await db.delMany('chapters', chs.map(c => c.id));
  await db.del('works', w.id);
  st.works = st.works.filter(x => x.id !== w.id);
  if (st.work?.id === w.id) { st.ch = null; st.work = null; st.chapters = []; await selectWork(st.works[0]?.id); }
  else renderWorks();
}
async function deleteChapter(c) {
  if (!await ask({ title: '회차를 삭제할까요?', text: `"${c.title}"와 이 회차의 버전이 지워집니다. 되돌릴 수 없습니다.`, okLabel: '삭제', danger: true })) return;
  if (st.ch?.id === c.id) { st.dirty = false; clearTimeout(saveTimer); }
  await db.delMany('snapshots', (await snaps(c.id)).map(s => s.id));
  await db.del('chapters', c.id);
  st.chapters = st.chapters.filter(x => x.id !== c.id);
  if (st.ch?.id === c.id) { st.ch = st.chapters[0] ?? null; showEditor(); renderVersions(); }
  renderChapters();
}

// ---------- 내보내기 / 백업 ----------
const safeName = s => (s || '제목없음').replace(/[\\/:*?"<>|]/g, '_');
const chapterText = c => `${c.title}\n\n${c.body}`;

async function deliver(name, text, type, share) {
  const file = new File([text], name, { type });
  if (share) {
    try { await navigator.share({ files: [file] }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = el('a', { href: URL.createObjectURL(file), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 10000);
}
async function backupJson() {
  await flush();
  const data = { app: 'novel-desk', version: 1, exportedAt: now() };
  for (const s of db.STORES) data[s] = await db.all(s);
  await db.put('settings', { key: 'lastBackup', value: data.exportedAt });
  return JSON.stringify(data);
}
function openExport() {
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] }));
  modal((box, close) => {
    box.append(el('h3', { textContent: '내보내기' }));
    const menu = el('div', { className: 'menu' });
    const share = el('input', { type: 'checkbox', id: 'use-share' });
    const items = [
      ['export-chapter', '이 회차 .txt', !!st.ch, async () => { await flush(); return [`${safeName(st.work?.title)}_${safeName(st.ch.title)}.txt`, chapterText(st.ch), 'text/plain']; }],
      ['export-work', '작품 전체 .txt', !!st.work, async () => { await flush(); return [`${safeName(st.work.title)}.txt`, st.chapters.map(chapterText).join('\n\n\n'), 'text/plain']; }],
      ['export-backup', '전체 백업 .json', true, async () => [`novel-desk-backup-${new Date().toISOString().slice(0, 10)}.json`, await backupJson(), 'application/json']],
    ];
    for (const [id, label, enabled, make] of items) {
      const b = el('button', { className: 'btn', textContent: label, id, disabled: !enabled });
      b.onclick = async () => { const [n, t, ty] = await make(); await deliver(n, t, ty, share.checked); close(true); };
      menu.append(b);
    }
    const imp = el('button', { className: 'btn', textContent: '백업 불러오기 (.json)', id: 'import-btn' });
    imp.onclick = () => { close(null); $('import-file').click(); };
    menu.append(imp);
    if (canShare) menu.append(el('label', { className: 'opt' }, share, '공유 시트로 보내기 (파일 앱에 저장)'));
    const no = el('button', { className: 'btn', textContent: '닫기' });
    no.onclick = () => close(null);
    box.append(menu, el('div', { className: 'acts' }, no));
  });
}
async function importBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { data = null; }
  if (!data || data.app !== 'novel-desk' || !Array.isArray(data.works)) { toast('올바른 백업 파일이 아닙니다'); return; }
  const n = data.works.length, c = (data.chapters || []).length;
  if (!await ask({ title: '백업을 불러올까요?', text: `작품 ${n}개, 회차 ${c}개를 합칩니다.\n같은 ID의 내용은 백업 파일의 것으로 덮어씁니다.`, okLabel: '불러오기' })) return;
  await flush();
  for (const s of db.STORES) if (Array.isArray(data[s])) await db.putMany(s, data[s]);
  await loadSettings();
  st.works = (await db.all('works')).sort((a, b) => a.createdAt - b.createdAt);
  const keep = st.work?.id, keepCh = st.ch?.id;
  st.work = null; st.ch = null;
  await selectWork(keep ?? st.works[0]?.id, keepCh);
  toast('백업을 불러왔습니다');
}

// ---------- 보관함 (iPad 클립보드는 한 칸뿐이라 여러 조각을 앱 안에 쌓아 둔다) ----------
let clips = [];
async function saveClips() { await db.put('settings', { key: 'clips', value: clips }); renderClips(); }
async function addClip(text) {
  if (!text.trim()) return;
  clips = [{ id: uid(), text, at: now() }, ...clips.filter(c => c.text !== text)].slice(0, 100);
  await saveClips();
}
const selected = () => { const b = $('body'); return b.value.slice(b.selectionStart, b.selectionEnd); };
// execCommand keeps the native undo stack; fall back if Safari refuses
function replaceSelection(text) {
  const b = $('body'); b.focus();
  if (document.execCommand(text ? 'insertText' : 'delete', false, text)) return;
  b.setRangeText(text, b.selectionStart, b.selectionEnd, 'end');
  b.dispatchEvent(new Event('input'));
}
// ---------- 윈도우식 편집 (매직 키보드 control = 윈도우 Ctrl) ----------
function setCaret(pos, extend) {
  const b = $('body');
  if (!extend) return b.setSelectionRange(pos, pos);
  const back = b.selectionDirection === 'backward';
  const anchor = back ? b.selectionEnd : b.selectionStart;
  b.setSelectionRange(Math.min(anchor, pos), Math.max(anchor, pos), pos < anchor ? 'backward' : 'forward');
}
const caret = () => { const b = $('body'); return b.selectionDirection === 'backward' ? b.selectionStart : b.selectionEnd; };
async function copySel(cut) {
  const t = selected();
  if (!t) return toast('먼저 글을 선택하세요', 1500);
  try { await navigator.clipboard.writeText(t); } catch {}
  addClip(t);
  if (cut) replaceSelection('');
}
async function pasteText() {
  let t = '';
  try { t = await navigator.clipboard.readText(); } catch {}
  t ||= clips[0]?.text ?? '';
  if (t) replaceSelection(t);
}
function doTool(t, extend = false) {
  const b = $('body'), s = b.value, i = caret();
  if (t === 'wordLeft') setCaret(nav.wordLeft(s, i), extend);
  else if (t === 'wordRight') setCaret(nav.wordRight(s, i), extend);
  else if (t === 'paraUp') setCaret(nav.paraUp(s, i), extend);
  else if (t === 'paraDown') setCaret(nav.paraDown(s, i), extend);
  else if (t === 'sentence') b.setSelectionRange(...nav.sentenceRange(s, b.selectionStart));
  else if (t === 'para') b.setSelectionRange(...nav.paraRange(s, b.selectionStart));
  else if (t === 'copy') copySel(false);
  else if (t === 'cut') copySel(true);
  else if (t === 'paste') pasteText();
  else if (t === 'undo') { b.focus(); document.execCommand('undo'); }
  else if (t === 'redo') { b.focus(); document.execCommand('redo'); }
  else if (t === 'wordDelete') { if (!selected()) setCaret(nav.wordLeft(s, i), true); replaceSelection(''); }
  else if (t === 'keys') return showKeys();
  b.focus();
}
const CTRL_KEYS = {
  ArrowLeft: 'wordLeft', ArrowRight: 'wordRight', ArrowUp: 'paraUp', ArrowDown: 'paraDown',
  KeyC: 'copy', KeyX: 'cut', KeyV: 'paste', KeyZ: 'undo', KeyY: 'redo', Backspace: 'wordDelete',
};
function onCtrlKey(e) {
  if (!e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (e.code === 'KeyA') { e.preventDefault(); return $('body').select(); }
  let t = CTRL_KEYS[e.code];
  if (e.code === 'KeyZ' && e.shiftKey) t = 'redo';
  if (e.code === 'KeyV' && e.shiftKey) return; // 보관함 토글이 처리
  if (!t) return;
  e.preventDefault();
  doTool(t, e.shiftKey && e.code.startsWith('Arrow'));
}
function showKeys() {
  const rows = [
    ['control + ← / →', '단어 단위로 이동'], ['control + shift + ← / →', '단어 단위로 선택'],
    ['control + ↑ / ↓', '문단 단위로 이동'], ['shift + 화살표', '한 글자·한 줄씩 선택'],
    ['control + C / X / V', '복사 / 잘라내기 / 붙여넣기'], ['control + Z / Y', '되돌리기 / 다시 하기'],
    ['control + A', '본문 전체 선택'], ['control + backspace', '앞 단어 지우기'],
    ['control + shift + V', '보관함 열기 (윈도우 Win+V)'], ['⌘ + ← / →', '줄 처음 / 끝 (윈도우 Home / End)'],
  ];
  modal((box, close) => {
    box.append(el('h3', { textContent: '단축키 (윈도우 Ctrl = 매직 키보드 control)' }),
      el('table', { className: 'keys' }, ...rows.map(([k, v]) => el('tr', {}, el('td', { textContent: k }), el('td', { textContent: v })))));
    const ok = el('button', { className: 'btn primary', textContent: '닫기' });
    ok.onclick = () => close(true);
    box.append(el('div', { className: 'acts' }, ok));
  });
}

// ---------- Claude 평가 (구독 계정 그대로: 복사 → Claude에서 붙여넣기 → 답 붙여 저장) ----------
function askClaude() {
  if (!st.ch) return;
  if (!$('body').value.trim()) return toast('회차 본문이 비어 있어요');
  modal((box, close) => {
    box.append(el('h3', { textContent: 'Claude에게 무엇을 받을까요?' }),
      el('p', { className: 'muted', textContent: `1화부터 지금 회차(${st.chapters.indexOf(st.ch) + 1}화)까지 txt 파일로 넘깁니다.` }));
    for (const m of MODES) {
      const b = el('button', { className: 'btn mode', id: 'mode-' + m.id }, el('strong', { textContent: m.label }), el('small', { textContent: m.desc }));
      b.onclick = () => { close(true); sendToClaude(m.id); }; // 공유는 이 탭 안에서 바로 호출해야 한다
      box.append(b);
    }
    const no = el('button', { className: 'btn', textContent: '취소' });
    no.onclick = () => close(null);
    box.append(el('div', { className: 'acts' }, no));
  });
}
function sendToClaude(mode) {
  const upto = st.chapters.slice(0, st.chapters.indexOf(st.ch) + 1)
    .map(c => c === st.ch ? { title: $('title').value, body: $('body').value } : c);
  const r = buildRequest(mode, st.work?.title ?? '작품', upto);
  st.lastMode = r.label;
  const file = new File([r.fileText], r.fileName, { type: 'text/plain' });
  showPanel('reviews', true);
  if (st.shareToClaude && navigator.share) {
    const data = navigator.canShare?.({ files: [file] }) ? { files: [file], text: r.shortText } : { text: r.fileText };
    navigator.share(data).catch(e => { if (e.name !== 'AbortError') fallbackOpen(r); });
    return;
  }
  fallbackOpen(r);
}
function fallbackOpen(r) {
  const copied = navigator.clipboard?.writeText(r.fileText);
  window.open(st.claudeUrl, '_blank');
  (copied ?? Promise.reject()).then(() => toast('요청과 원고를 복사했어요. Claude에 붙여넣으세요', 3000), () => toast('복사에 실패했어요', 4000));
}
// 오른쪽 패널은 한 번에 하나만
function showPanel(name, force) {
  const on = force ?? !document.body.classList.contains(name + '-open');
  document.body.classList.remove('clips-open', 'reviews-open');
  document.body.classList.toggle(name + '-open', on);
  if (name === 'reviews') renderReviews();
}
function renderReviews() {
  const list = st.ch?.reviews ?? [];
  $('review-list').replaceChildren(...(list.length ? list.map(r => {
    const d = new Date(r.at);
    const del = el('button', { className: 'btn icon', textContent: '✕', ariaLabel: '삭제' });
    del.onclick = async () => {
      if (!await ask({ title: '이 평가 메모를 지울까요?', okLabel: '삭제', danger: true })) return;
      await flush();
      st.ch.reviews = (st.ch.reviews ?? []).filter(x => x.id !== r.id);
      await db.put('chapters', st.ch); renderReviews();
    };
    return el('details', { className: 'review' },
      el('summary', {}, `${r.kind ? r.kind + ' · ' : ''}${d.toLocaleString('ko-KR')} · 당시 ${fmt(r.chars)}자`, del),
      el('div', { className: 'review-text', textContent: r.text }));
  }) : [el('p', { className: 'muted hint', textContent: '이 회차의 평가 메모가 아직 없습니다.' })]));
  const first = $('review-list').querySelector('details');
  if (first) first.open = true;
}
async function saveReview() {
  const text = $('review-input').value.trim();
  if (!st.ch || !text) return toast('붙여넣은 답변이 없어요', 1500);
  await flush();
  st.ch.reviews = [{ id: uid(), at: now(), text, chars: counts(st.ch.body).withSpaces, kind: st.lastMode ?? '' }, ...(st.ch.reviews ?? [])];
  await db.put('chapters', st.ch);
  $('review-input').value = '';
  renderReviews();
  toast('평가 메모를 저장했어요', 1500);
}

function renderClips() {
  $('clip-list').replaceChildren(...(clips.length ? clips.map(c => {
    const use = el('button', { className: 'use', textContent: c.text, title: '커서 위치에 넣기' });
    use.onpointerdown = e => e.preventDefault();
    use.onclick = () => { if (!st.ch) return; replaceSelection(c.text); toast('넣었습니다', 1500); };
    const x = el('button', { className: 'btn icon', textContent: '✕', ariaLabel: '삭제' });
    x.onclick = () => { clips = clips.filter(y => y.id !== c.id); saveClips(); };
    return el('div', { className: 'clip' }, use, x);
  }) : [el('p', { className: 'muted hint', textContent: '아직 담긴 글이 없습니다.' })]));
}

// keep 2 lines of context around changes
function collapseSame(lines, ctx = 2) {
  const out = [];
  for (let i = 0; i < lines.length;) {
    if (lines[i].type !== 'same') { out.push(lines[i++]); continue; }
    let j = i;
    while (j < lines.length && lines[j].type === 'same') j++;
    const head = i === 0 ? 0 : ctx, tail = j === lines.length ? 0 : ctx;
    if (j - i > head + tail + 1) out.push(...lines.slice(i, i + head), { type: 'gap', n: j - i - head - tail }, ...lines.slice(j - tail, j));
    else out.push(...lines.slice(i, j));
    i = j;
  }
  return out;
}

// ---------- 레이아웃 ----------
const narrow = () => innerWidth < 700;
function closeSideIfNarrow() { if (narrow()) document.body.classList.add('side-closed'); }

// ---------- 시작 ----------
async function init() {
  navigator.storage?.persist?.();
  await loadSettings();
  st.works = (await db.all('works')).sort((a, b) => a.createdAt - b.createdAt);
  document.body.classList.toggle('side-closed', narrow());

  $('toggle-side').onclick = () => document.body.classList.toggle('side-closed');
  $('scrim').onclick = () => { document.body.classList.remove('drawer-open'); closeSideIfNarrow(); };
  let wasNarrow = narrow();
  addEventListener('resize', () => { if (narrow() !== wasNarrow) document.body.classList.toggle('side-closed', wasNarrow = narrow()); });
  $('add-work').onclick = addWork;
  $('add-chapter').onclick = addChapter;
  $('open-settings').onclick = openSettings;
  $('open-export').onclick = openExport;
  $('open-versions').onclick = () => { document.body.classList.add('drawer-open'); renderVersions(); };
  $('close-versions').onclick = () => document.body.classList.remove('drawer-open');
  $('ask-claude').onclick = askClaude;
  $('open-reviews').onclick = () => showPanel('reviews');
  $('close-reviews').onclick = () => document.body.classList.remove('reviews-open');
  $('review-paste').onclick = async () => {
    if (!$('review-input').value.trim()) {
      try { $('review-input').value = await navigator.clipboard.readText(); }
      catch { return toast('붙여넣기 권한이 없어요. 입력칸을 길게 눌러 붙여넣은 뒤 다시 누르세요', 3000); }
    }
    saveReview();
  };
  clips = (await db.get('settings', 'clips'))?.value ?? [];
  renderClips();
  $('open-clips').onclick = () => showPanel('clips');
  $('close-clips').onclick = () => document.body.classList.remove('clips-open');
  // keep the textarea selection and keyboard when tapping these
  for (const id of ['clip-copy', 'clip-cut']) $(id).onpointerdown = e => e.preventDefault();
  $('clip-copy').onclick = () => { const t = selected(); if (!t) return toast('본문에서 글을 먼저 선택하세요'); addClip(t); toast('담았습니다', 1500); };
  $('clip-cut').onclick = async () => { const t = selected(); if (!t) return toast('본문에서 글을 먼저 선택하세요'); await addClip(t); replaceSelection(''); toast('잘라 담았습니다', 1500); };
  // like Windows Win+V: Ctrl/Cmd+Shift+V toggles clipboard history
  addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyV' && !e.isComposing) { e.preventDefault(); showPanel('clips'); } });
  $('body').addEventListener('keydown', onCtrlKey);
  for (const b of document.querySelectorAll('#tools .btn')) {
    b.onpointerdown = e => e.preventDefault(); // 선택과 키보드를 유지
    b.onclick = () => doTool(b.dataset.t);
  }
  $('body').addEventListener('copy', () => addClip(selected()));
  $('body').addEventListener('cut', () => addClip(selected()));
  $('save-version').onclick = async () => {
    if (!st.ch) return;
    const label = await ask({ title: '지금 버전 저장', text: '이름을 붙일 수 있습니다 (비워도 됩니다).', value: '' });
    if (label === null) return;
    await flush();
    await addSnap(st.ch, 'manual', label.trim());
    renderVersions();
    toast('버전을 저장했습니다');
  };
  $('import-file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importBackup(f); };

  $('body').addEventListener('input', () => { checkCrossing(); renderStatus(); scheduleSave(); });
  $('title').addEventListener('input', scheduleSave);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  addEventListener('pagehide', flush);
  setInterval(renderSaved, 30000);
  setInterval(async () => { await flush(); autoSnap(st.ch); }, 10 * 60 * 1000);

  const last = (await db.get('settings', 'last'))?.value;
  const w = st.works.find(x => x.id === last?.work) ?? st.works[0];
  await selectWork(w?.id, last?.chapter);

  // Safari can evict site data; nudge a file backup weekly
  const lb = (await db.get('settings', 'lastBackup'))?.value;
  const week = 7 * 864e5, oldest = Math.min(...st.works.map(w => w.createdAt));
  if (st.works.length && Date.now() - oldest > week && (!lb || Date.now() - new Date(lb) > week))
    toast('백업한 지 7일이 지났어요. 내보내기 → 전체 백업 .json 으로 파일 앱에 저장해 두세요.', 8000);

  if ('serviceWorker' in navigator) {
    // a new version took over: save, then reload once so the user sees it
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', async () => { if (hadController) { await flush(); location.reload(); } });
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
init();
