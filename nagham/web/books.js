"use strict";
/* Nagham – Audiobooks: free, public-domain books read by LibriVox volunteers (kept on the Internet Archive).
   Browse popular / Arabic / newest, search, open a book, play it chapter by chapter;
   every book remembers where you stopped, and books have their own reading speed. */
(() => {
  const BK = { tab: "popular", q: "", page: 1 };
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/><path d="M10 8.5v5l4-2.5z" fill="currentColor"/></svg>';
  const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
  const books = () => (settings.books ||= {});
  const hms = s => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h}h ${m}m` : `${m}m`; };
  const mmss = s => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
  const runtimeText = r => { if (!r) return ""; const p = String(r).split(":").map(Number); if (p.some(isNaN)) return r; const s = p.reduce((a, b) => a * 60 + b, 0); return s > 0 ? hms(s) : r; };

  // the chapters of a book, as tracks Nagham can play
  function chapterIds(b) {
    return registerOnline(b.chapters.map((c, i) => ({ id: c.id, src: "bk", online: true, full: true, book: b.id, bookTitle: b.title,
      title: c.title, artist: b.author || "LibriVox", album: b.title, cover: b.cover, coverSmall: b.cover, duration: c.duration, fullDuration: c.duration, chapter: i + 1 })));
  }
  function bookTile(b) {
    const p = books()[b.id];
    const prog = p && p.total ? `<div class="bk-prog"><i style="width:${Math.min(100, Math.round(((p.idx || 0) + (p.dur ? p.t / p.dur : 0)) / p.total * 100))}%"></i></div>` : "";
    return `<div class="tile bk-tile" data-go="book:${esc(b.id)}"><div class="art bk-art">${imgHTML(proxImg(b.cover), b.id, ICON)}${prog}</div>
      <div class="name"><span>${esc(b.title)}</span></div><div class="sub">${esc(b.author || "")}${b.runtime ? " • " + esc(runtimeText(b.runtime)) : ""}</div></div>`;
  }

  /* ---------- the books page */
  VIEWS_EXTRA.books = () => {
    const tabs = [["popular", "Popular"], ["ar", "عربي"], ["new", "New"]];
    const url = "/api/books/list?" + new URLSearchParams(BK.q ? { q: BK.q, page: BK.page } : { lang: BK.tab === "ar" ? "ar" : "", sort: BK.tab === "new" ? "new" : "popular", page: BK.page });
    const c = oLoad("books:" + url, url, 6 * 3600e3);
    const going = Object.entries(books()).filter(([, p]) => p && p.title && !p.done).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 12);
    let list;
    if (c.loading) list = skeletonRow(8).replace("row-scroll", "grid bk-grid");
    else if (c.error) list = offlineNote(c.error);
    else if (!(c.data.books || []).length) list = `<p class="muted">${BK.q ? "No books found for that — try the author's name or another word." : "Nothing here yet."}</p>`;
    else list = `<div class="grid bk-grid">${c.data.books.map(bookTile).join("")}</div>
      ${c.data.total > BK.page * 36 ? `<div style="text-align:center;margin:18px 0"><button class="btn" data-bkmore>More books</button></div>` : ""}`;
    return `<div class="pad fade-in bk-page"><h1 class="greet">Audiobooks <span class="muted" style="font-size:16px">كتب صوتية</span></h1>
      <p class="muted" style="margin:-6px 0 16px">Free books read by volunteers (LibriVox) — classics, stories, history, poetry. Free to listen and to keep.</p>
      ${going.length ? `<h2 class="sec">Continue listening</h2><div class="row-scroll">${going.map(([id, p]) => bookTile({ id, title: p.title, author: p.author, cover: p.cover })).join("")}</div>` : ""}
      <div class="bk-bar"><div class="seg" data-bktab>${tabs.map(([k, l]) => `<button data-v="${k}" class="${!BK.q && BK.tab === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <form class="bk-search" data-bksearch><input class="input" id="bkQ" placeholder="Search books or authors…" value="${esc(BK.q)}" spellcheck="false"><button class="btn accent">Search</button></form></div>
      ${BK.q ? `<h2 class="sec">Results for “${esc(BK.q)}” <a data-bkclear>clear</a></h2>` : ""}
      ${list}</div>`;
  };

  /* ---------- one book */
  VIEWS_EXTRA.book = id => {
    const c = oLoad("book:" + id, "/api/books/book?id=" + encodeURIComponent(id), 12 * 3600e3);
    if (c.loading) return `<div class="pad fade-in"><div class="hero"><div class="art skeleton" style="width:200px;height:200px"></div><div><div class="skeleton" style="height:40px;width:340px"></div></div></div></div>`;
    if (c.error) return `<div class="pad">${offlineNote(c.error)}</div>`;
    const b = c.data, ids = chapterIds(b), p = books()[id];
    setList("book:" + id, ids, { type: "book", id, name: b.title });
    const total = b.chapters.reduce((a, x) => a + (x.duration || 0), 0);
    const cur = p ? Math.max(0, ids.indexOf(p.ch)) : -1;
    const sp = settings.bookSpeed || 1;
    return `<div class="pad fade-in bk-book">
      <div class="hero" data-cover="${esc(proxImg(b.cover))}"><div class="art bk-art">${imgHTML(proxImg(b.cover), b.id, ICON)}</div>
        <div><div class="kind">Audiobook${b.language ? " • " + esc(b.language) : ""}</div><h1>${esc(b.title)}</h1>
        <div class="meta">${esc(b.author || "")} • ${b.marks && b.marks.length ? b.marks.length : b.chapters.length} chapters • ${hms(total)}${b.mine ? " • on this computer" : ""}</div></div></div>
      <div class="actions bk-actions">
        <button class="btn accent big" data-bkplay="${esc(id)}">${IC.play}<span>${p && cur >= 0 ? `Continue · chapter ${cur + 1} at ${mmss(p.t)}` : "Start listening"}</span></button>
        ${p ? `<button class="btn" data-bkrestart="${esc(id)}">From the start</button>` : ""}
        ${dlButton(b)}
        <div class="bk-speed" title="Reading speed (books only)"><span>Speed</span>${SPEEDS.map(v => `<button data-bkspeed="${v}" class="${v === sp ? "on" : ""}">${v}×</button>`).join("")}</div>
      </div>
      ${b.about ? `<p class="bk-about">${esc(b.about)}</p>` : ""}
      <h2 class="sec">Chapters</h2>
      ${b.marks && b.marks.length ? `<div class="bk-chs">${b.marks.map((mk, i) => { const nx = b.marks[i + 1]; const on = p && p.t >= mk.at && (!nx || p.t < nx.at); return `<div class="bk-ch${on ? " cur" : ""}" data-bkmark="${mk.at}" data-book="${esc(id)}"><span class="n">${i + 1}</span><span class="t">${esc(mk.title)}</span>${on && p.t > 5 ? `<span class="at">stopped at ${mmss(p.t)}</span>` : ""}<span class="d">${mmss(mk.at)}</span></div>`; }).join("")}</div>`
      : `<div class="bk-chs">${b.chapters.map((ch, i) => `<div class="bk-ch${i === cur ? " cur" : ""}" data-bkch="${i}" data-book="${esc(id)}"><span class="n">${i + 1}</span><span class="t">${esc(ch.title)}</span>${i === cur && p.t > 5 ? `<span class="at">stopped at ${mmss(p.t)}</span>` : ""}<span class="d">${ch.duration ? mmss(ch.duration) : ""}</span></div>`).join("")}</div>`}
      <p class="muted" style="font-size:12px;margin-top:18px">${b.mine && String(b.id).startsWith("my-") ? "Your own book, played from your computer." : "From LibriVox — public domain recordings, free for everyone."}</p></div>`;
  };

  function playBook(id, idx, at) {
    const c = oCache["book:" + id]; const b = c && c.data; if (!b) return;
    const ids = chapterIds(b);
    P.ctx = [...ids]; P.ctxInfo = { type: "book", id, name: b.title };
    buildOrder(idx);
    playId(ids[idx], false, true, at || 0);
    const bk = books(); bk[id] = Object.assign(bk[id] || {}, { title: b.title, author: b.author, cover: b.cover, total: ids.length, ch: ids[idx], idx, t: at || 0, at: Date.now(), done: false });
    saveUser();
  }

  $("#view").addEventListener("click", e => {
    const t = e.target;
    const tab = t.closest("[data-bktab] button"); if (tab) { BK.tab = tab.dataset.v; BK.q = ""; BK.page = 1; render(true); return; }
    if (t.closest("[data-bkclear]")) { BK.q = ""; BK.page = 1; render(true); return; }
    if (t.closest("[data-bkmore]")) { BK.page++; render(true); $("#view").scrollTop = 0; return; }
    const pl = t.closest("[data-bkplay]");
    if (pl) {
      const id = pl.dataset.bkplay, p = books()[id];
      if (P.ctxInfo?.type === "book" && P.ctxInfo.id === id && P.current) { togglePlay(); return; }
      const ids = chapterIds(oCache["book:" + id].data), i = p ? Math.max(0, ids.indexOf(p.ch)) : 0;
      playBook(id, i, p && ids[i] === p.ch ? Math.max(0, (p.t || 0) - 3) : 0); render(true); return;
    }
    const rs = t.closest("[data-bkrestart]"); if (rs) { playBook(rs.dataset.bkrestart, 0, 0); render(true); return; }
    const ch = t.closest("[data-bkch]");
    if (ch) { const id = ch.dataset.book, i = +ch.dataset.bkch, p = books()[id], ids = chapterIds(oCache["book:" + id].data); playBook(id, i, p && p.ch === ids[i] ? p.t : 0); render(true); return; }
    const mk = t.closest("[data-bkmark]");
    if (mk) { playBook(mk.dataset.book, 0, +mk.dataset.bkmark); render(true); return; }
    const dl = t.closest("[data-bkdl]");
    if (dl) { api("/api/books/download?id=" + encodeURIComponent(dl.dataset.bkdl), {}).then(() => { MB.dl[dl.dataset.bkdl] = { done: 0, total: 1 }; pollDL(); render(true); toast("Downloading the book…"); }).catch(err => toast(err.message)); return; }
    const rm = t.closest("[data-bkrm]");
    if (rm) {
      const id = rm.dataset.bkrm, own = id.startsWith("my-");
      if (!confirm(own ? "Take this book out of Nagham? (Your folder stays on your computer.)" : "Delete this downloaded book from your computer?")) return;
      api("/api/books/remove?id=" + encodeURIComponent(id), {}).then(() => { delete oCache["book:" + id]; delete oCache["mybooks"]; delete books()[id]; saveUser(); toast("Removed"); own ? go("mybooks") : render(true); });
      return;
    }
    if (t.closest("[data-bkadd]")) {
      toast("Choose the folder of a book…");
      api("/api/books/add", {}).then(r => { delete oCache["mybooks"]; toast("Added “" + r.title + "”"); go("book", r.id); }).catch(err => { if (!/no folder/i.test(err.message)) toast(err.message); });
      return;
    }
    const spd = t.closest("[data-bkspeed]");
    if (spd) { settings.bookSpeed = +spd.dataset.bkspeed; saveUser(); applySpeed(); $$("[data-bkspeed]").forEach(b => b.classList.toggle("on", b === spd)); toast(`Reading speed ${settings.bookSpeed}×`); }
  });
  $("#view").addEventListener("submit", e => {
    if (!e.target.closest("[data-bksearch]")) return;
    e.preventDefault(); BK.q = $("#bkQ").value.trim(); BK.page = 1; render(true);
  });

  /* reading speed: books only, songs always play at normal speed */
  function applySpeed() {
    const t = T(P.current), r = t && t.book ? (settings.bookSpeed || 1) : 1;
    if (audio.playbackRate !== r) audio.playbackRate = r;
    audio.preservesPitch = true;
  }
  for (const ev of ["loadedmetadata", "play", "playing"]) audio.addEventListener(ev, applySpeed);

  /* remember where you are in every book */
  let lastSave = 0;
  audio.addEventListener("timeupdate", () => {
    const t = T(P.current); if (!t || !t.book || E.mode !== "audio") return;
    const bk = books(), p = bk[t.book] ||= { title: t.bookTitle, author: t.artist, cover: t.cover };
    p.ch = P.current; p.t = audio.currentTime; p.dur = audio.duration || t.duration; p.idx = (t.chapter || 1) - 1; p.at = Date.now();
    if (Date.now() - lastSave > 10000) { lastSave = Date.now(); saveUser(); }
  });
  audio.addEventListener("pause", () => { const t = T(P.current); if (t && t.book) saveUser(); });
  audio.addEventListener("ended", () => {
    const t = T(P.current); if (!t || !t.book) return;
    const p = books()[t.book]; if (p && p.total && t.chapter >= p.total) { p.done = true; saveUser(); toast("📖 Finished “" + (t.bookTitle || "the book") + "”"); }
  });

  /* ---------- downloads and books on this computer */
  const MB = { dl: {}, t: 0 };
  function dlButton(b) {
    if (b.mine) return `<button class="btn" disabled>✓ On this computer</button><button class="btn ghost" data-bkrm="${esc(b.id)}">${String(b.id).startsWith("my-") ? "Remove from Nagham" : "Delete download"}</button>`;
    const d = MB.dl[b.id];
    if (d && !d.ok && !d.err) return `<button class="btn" disabled>⤓ Downloading ${d.done}/${d.total}…</button>`;
    return `<button class="btn" data-bkdl="${esc(b.id)}" title="Keep the whole book on this computer — plays without internet">⤓ Download${d && d.err ? " (try again)" : ""}</button>`;
  }
  async function pollDL() {
    clearTimeout(MB.t);
    try {
      const r = await api("/api/books/mine");
      const was = MB.dl; MB.dl = r.downloads || {};
      for (const [id, d] of Object.entries(MB.dl)) {
        if (d.ok && !(was[id] && was[id].ok)) { delete oCache["book:" + id]; delete oCache["mybooks"]; toast("📖 Book downloaded — it plays without internet now"); }
        if (d.err && !(was[id] && was[id].err)) toast(d.err);
      }
      const v = nav.stack[nav.idx]?.view; if (v === "book" || v === "mybooks") render(true);
      if (Object.values(MB.dl).some(d => !d.ok && !d.err)) MB.t = setTimeout(pollDL, 1500);
    } catch {}
  }
  VIEWS_EXTRA.mybooks = () => {
    const c = oLoad("mybooks", "/api/books/mine", 60e3);
    const mine = c.data?.books || [];
    const going = Object.entries(books()).filter(([, p]) => p && p.title && !p.done).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 12);
    return `<div class="pad fade-in bk-page"><h1 class="greet">My books <span class="muted" style="font-size:16px">كتبي</span></h1>
      <div class="bk-actions"><button class="btn accent" data-bkadd>＋ Add a book from your computer</button><button class="btn" data-go="books">Find free books</button></div>
      ${going.length ? `<h2 class="sec">Continue listening</h2><div class="row-scroll">${going.map(([id, p]) => bookTile({ id, title: p.title, author: p.author, cover: p.cover })).join("")}</div>` : ""}
      <h2 class="sec">On this computer</h2>
      ${c.loading ? skeletonRow(6) : mine.length ? `<div class="grid bk-grid">${mine.map(bookTile).join("")}</div>`
        : `<p class="muted">No books here yet. Download one from <a data-go="books">Discover</a> to listen without internet, or add a folder with a book you have (mp3, m4b, m4a…).</p>`}
    </div>`;
  };

  /* ---------- Audiobooks mode: Nagham becomes a book app — nothing from music */
  const MUSIC_VIEWS = new Set(["home", "foryou", "search", "library", "dl", "playlist", "album", "artist", "liked", "recent", "chart", "friends", "wrapped", "oartist", "oalbum"]);
  function booksMode() { return settings.mode === "books"; }
  function applyMode() {
    document.body.classList.toggle("books-mode", booksMode());
    $("#q").placeholder = booksMode() ? "Search books or authors…" : "What do you want to listen to?";
    const v = nav.stack[nav.idx]?.view || "home";
    if (booksMode() && MUSIC_VIEWS.has(v)) go("books", null, true);
    else if (!booksMode() && (v === "books" || v === "mybooks" || v === "book")) go("home", null, true);
  }
  window.setBooksMode = on => {
    settings.mode = on ? "books" : "music"; saveUser();
    if (!on && P.ctxInfo?.type === "book" && !audio.paused) togglePlay();
    applyMode();
    toast(on ? "📖 Audiobooks — your books, nothing from music" : "🎵 Back to music");
  };
  const _go = go;
  go = (view, arg, replace) => {
    if (!booksMode() || !MUSIC_VIEWS.has(view)) return _go(view, arg, replace);
    // the search box looks for books here
    if (view === "search") { const q = String(arg || "").trim(); if (q !== BK.q) { BK.q = q; BK.page = 1; } return _go("books", null, nav.stack[nav.idx]?.view === "books"); }
    return _go(view === "library" ? "mybooks" : "books", null, replace);
  };
  const _me = $("#meBtn").onclick;
  $("#meBtn").onclick = e => {
    _me(e);
    const m = menuEl; if (!m) return;
    const b = document.createElement("button"); b.className = "mi";
    b.innerHTML = booksMode() ? `<span style="width:16px;text-align:center">🎵</span><span class="grow">Back to music</span>` : `<span style="width:16px;text-align:center">📖</span><span class="grow">Audiobooks</span>`;
    b.onclick = ev => { ev.stopPropagation(); closeMenu(); setBooksMode(!booksMode()); };
    m.insertBefore(b, m.firstChild);
  };
  setTimeout(() => { applyMode(); pollDL(); }, 0);
  window.applyBooksMode = applyMode;

  /* the sidebar link */
  const st = document.createElement("style");
  st.textContent = `.bk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:18px}
.bk-art{position:relative;aspect-ratio:1;overflow:hidden}.bk-art img{width:100%;height:100%;object-fit:cover}
.bk-prog{position:absolute;left:8px;right:8px;bottom:8px;height:4px;border-radius:4px;background:rgba(0,0,0,.45)}.bk-prog i{display:block;height:100%;border-radius:4px;background:var(--accent)}
.bk-bar{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:8px 0 18px}.bk-search{display:flex;gap:8px;flex:1;min-width:240px;max-width:520px}.bk-search .input{flex:1}
.bk-actions{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:6px 0 18px}.bk-actions .btn.big{display:inline-flex;gap:8px;align-items:center;padding:12px 20px;font-size:15px}.bk-actions .btn svg{width:18px;height:18px}
.bk-speed{display:flex;gap:2px;align-items:center;padding:3px;border-radius:999px;background:var(--hover,rgba(255,255,255,.06));font-size:12.5px}.bk-speed span{padding:0 8px;color:var(--muted)}
.bk-speed button{border:0;background:none;color:inherit;font:inherit;font-weight:700;padding:5px 9px;border-radius:999px;cursor:pointer}.bk-speed button.on{background:var(--accent);color:var(--on-accent)}
.bk-about{max-width:820px;line-height:1.6;color:var(--muted);white-space:pre-line;margin:0 0 18px}
.bk-chs{display:flex;flex-direction:column;gap:2px;max-width:900px}.bk-ch{display:flex;gap:14px;align-items:center;padding:10px 12px;border-radius:10px;cursor:pointer}
.bk-ch:hover{background:var(--hover,rgba(255,255,255,.06))}.bk-ch .n{width:28px;color:var(--muted);text-align:right;font-variant-numeric:tabular-nums}.bk-ch .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
body:not(.books-mode) .bk-nav{display:none!important}
body.books-mode #side a[data-nav]:not(.bk-nav):not([data-nav="settings"]),body.books-mode #side .card.lib,body.books-mode .rc-banner{display:none!important}
body.books-mode #side .card.lib + *{margin-top:0}
.bk-ch .d,.bk-ch .at{color:var(--muted);font-size:13px;font-variant-numeric:tabular-nums}.bk-ch .at{color:var(--accent)}.bk-ch.cur .t,.bk-ch.cur .n{color:var(--accent);font-weight:700}`;
  document.head.appendChild(st);
  const settingsLink = $('[data-nav="settings"]');
  if (settingsLink && !$('[data-nav="books"]')) {
    for (const [v, label, svg] of [["books", "Discover", ICON], ["mybooks", "My books", '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5a2 2 0 0 1 2-2h3v18H6a2 2 0 0 1-2-2z"/><path d="M9 3h4v18H9z"/><path d="m14 4 3.5-1 3.5 16-3.5 1z"/></svg>']]) {
      const a = document.createElement("a");
      a.dataset.nav = v; a.className = "bk-nav";
      a.innerHTML = `${svg}<span>${label}</span>`;
      a.addEventListener("click", () => go(v));
      settingsLink.parentNode.insertBefore(a, settingsLink);
    }
  }
})();
