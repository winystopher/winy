# Novel Desk, step 1 spec

Personal iPad novel-writing PWA (Korean UI). Runs in iPad Safari, installed via "홈 화면에 추가". No build step, no dependencies, no network at runtime. Plain HTML/CSS/JS (ES modules ok).

## Files
- index.html, style.css, app.js (UI), db.js (IndexedDB), count.js (counting + platform rules, pure), diff.js (pure line diff), sw.js (offline cache), manifest.webmanifest, icon.svg (+ icon-180.png generated is optional)
- test.html or test.mjs: assert-based self-checks for count.js and diff.js runnable with `node test.mjs`.

## Data shape (IndexedDB "novel-desk", v1)
- works: {id, title, createdAt, updatedAt}
- chapters: {id, workId, order:number, title, body:string, updatedAt}  index workId
- snapshots: {id, chapterId, title, body, createdAt, label:string, kind:'auto'|'manual'|'before-restore'}  index chapterId
- settings: {key, value}  e.g. key 'platforms' (enabled platform ids), key 'customTarget'
ids: crypto.randomUUID(). Call navigator.storage.persist() on start.

## Counting (count.js)
- withSpaces = number of Unicode code points excluding line breaks (\r,\n). Use [...str].
- withoutSpaces = code points excluding all whitespace (/\s/u).
- PLATFORMS (editable list in code, each with a source note):
  - munpia: '문피아 유료', min 4000, basis 'withSpaces'
  - novelpia: '노벨피아 PLUS', min 3000, basis 'withoutSpaces'
  - norm5000: '카카오·시리즈 관례', min 5000, basis 'withSpaces'
  - custom: '내 목표', min from settings (default 5000), basis 'withSpaces'
- export function progress(text, platforms) -> [{id,label,min,basis,value,met}]

## Diff (diff.js)
- diffLines(a, b) -> [{type:'same'|'add'|'del', text}] via LCS over lines (split on \n). Chapters are ≤20k chars, ~a few hundred lines; O(n*m) fine.

## UI (Muvel-like: calm, lots of whitespace, one accent color, light + dark via prefers-color-scheme)
Layout for iPad landscape 1180x820 and portrait 820x1180, also Split View width ~600px:
- Left sidebar (collapsible, auto-collapsed under 700px wide): works list; selecting a work shows its chapters (ordered). Buttons: + 작품, + 회차, rename (tap title), delete (confirm with in-app modal, not window.confirm). Chapter reorder with up/down buttons is enough.
- Main: chapter title input + big textarea editor (serif Korean font stack: "AppleMyungjo","Nanum Myeongjo",serif; 18px; line-height 1.9; max-width ~720px centered). Must work with iPad on-screen keyboard and Korean IME (do not intercept composition; save on 'input' with 600ms debounce, and on visibilitychange/pagehide flush).
- Status bar (sticky bottom or top): "공백 포함 N자 · 공백 제외 M자" live, plus per-enabled-platform chips showing value/min and a thin progress bar; chip turns accent+check when met.
- Alert: when a chapter crosses a platform minimum during editing (was below, now met), show a non-blocking toast "문피아 유료 기준 4,000자 달성". Only once per crossing (dropping below and re-crossing can fire again).
- 저장 표시: "저장됨 · 방금" indicator.
- Versions panel (drawer from right): list snapshots of current chapter (newest first, time + label + kind + char count). Actions: "지금 버전 저장" (optional label), view diff vs current (side or inline colored: added green, removed red strike), restore (first saves current as kind 'before-restore', then replaces body). Auto snapshot: when leaving a chapter or every 10 min while editing, only if body differs from latest snapshot. Keep all manual; prune auto to latest 50 per chapter.
- Export menu: 이 회차 .txt, 작품 전체 .txt (chapters in order, "제목\n\n본문" joined by "\n\n\n"), 전체 백업 .json (all stores), 백업 불러오기 (.json, merge by id, confirm modal). Download via Blob + <a download>; if navigator.canShare({files}) is available offer share sheet too (iPad saves to Files).
- Settings modal: toggle which platforms show; custom target number. Show the source note for each platform minimum ("비공식 커뮤니티 기준, 직접 확인 필요").
- Empty state: first launch creates nothing; shows "첫 작품 만들기" button.
- Tap targets ≥ 44px. No hover-only controls.

## Offline
sw.js: cache-first app shell (all files) with a version constant; activate cleans old caches. manifest: name "노벨 데스크", display standalone, theme color, icon.svg. index.html: apple-mobile-web-app-capable meta, apple-touch-icon, viewport with viewport-fit=cover; respect safe-area insets.

## Success criteria
- `node test.mjs` passes.
- Served by `python3 -m http.server`, in Chromium at 1180x820: create work, create 2 chapters, type 4,100 chars -> munpia chip met + toast; reload -> text persists; save manual version, edit, diff shows change, restore works; export txt downloads correct content; backup json round-trips.
