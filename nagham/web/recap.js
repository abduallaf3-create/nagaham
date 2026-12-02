"use strict";
/* Nagham – Recap: your year in music, told as full-screen story cards like the year-end recaps on
   Spotify and YouTube Music. Tap / arrow keys to move, hold to pause; your top songs play along;
   the last card is a picture to share. Ready from December 1st, and all of January for last year. */
(() => {
  const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const fmt = n => Math.round(n).toLocaleString("en");
  const hourName = h => h === 0 ? "midnight" : h < 12 ? `${h} AM` : h === 12 ? "noon" : `${h - 12} PM`;

  // which year's recap is showing now: this year from December, last year through January
  function recapYear() {
    const d = new Date();
    if (d.getMonth() === 11) return d.getFullYear();
    if (d.getMonth() === 0) return d.getFullYear() - 1;
    return 0;
  }
  // a year's listening, from the monthly counts Nagham keeps (features.js)
  function yearData(y) {
    const st = settings.stats || {};
    const out = { y, ms: 0, books: 0, songs: {}, artists: {}, hours: Array(24).fill(0), months: [], days: 0, bestDay: null };
    for (let mi = 0; mi < 12; mi++) {
      const m = st[`${y}-${String(mi + 1).padStart(2, "0")}`];
      if (!m) { out.months.push(null); continue; }
      out.ms += m.ms || 0; out.books += m.books || 0;
      (m.hours || []).forEach((v, i) => out.hours[i] += v);
      for (const [id, s] of Object.entries(m.songs || {})) { const o = out.songs[id] ||= { ...s, n: 0, ms: 0 }; o.n += s.n; o.ms += s.ms; if (s.cover) o.cover = s.cover; }
      for (const [n, a] of Object.entries(m.artists || {})) { const o = out.artists[n] ||= { n: 0, ms: 0, cover: "" }; o.n += a.n; o.ms += a.ms; }
      const top = Object.entries(m.songs || {}).sort((a, b) => b[1].n - a[1].n || b[1].ms - a[1].ms)[0];
      out.months.push({ ms: m.ms || 0, top: top ? { id: top[0], ...top[1] } : null });
      for (const [d, v] of Object.entries(m.days || {})) { out.days++; if (!out.bestDay || v > out.bestDay.ms) out.bestDay = { m: mi, d: +d, ms: v }; }
    }
    const songs = Object.entries(out.songs).map(([id, s]) => ({ id, ...s })).sort((a, b) => b.n - a.n || b.ms - a.ms);
    const artists = Object.entries(out.artists).map(([name, a]) => ({ name, ...a })).sort((a, b) => b.ms - a.ms);
    for (const a of artists) a.cover = (songs.find(s => (s.artist || "").split(",")[0].trim() === a.name) || {}).cover || "";
    const peak = out.hours.indexOf(Math.max(...out.hours));
    const busiest = out.months.reduce((b, m, i) => m && m.ms > (out.months[b]?.ms || 0) ? i : b, 0);
    return { ...out, songs, artists, peak, busiest, plays: songs.reduce((x, s) => x + s.n, 0), mins: Math.round(out.ms / 60000) };
  }
  // what kind of listener you were, from how you listened
  function personality(d) {
    const top = d.artists[0], share = top && d.ms ? top.ms / d.ms : 0, topSong = d.songs[0];
    const night = d.hours.slice(21).concat(d.hours.slice(0, 4)).reduce((a, b) => a + b, 0) / Math.max(1, d.ms);
    if (share > .3) return { emoji: "💎", name: "The Loyalist", ar: "الوفي", text: `When you find your artist, you stay. ${top.name} had ${Math.round(share * 100)}% of your listening.` };
    if (topSong && topSong.n >= 40) return { emoji: "🔁", name: "The Replayer", ar: "المعيد", text: `One song was never enough — you played “${topSong.title}” ${topSong.n} times.` };
    if (night > .35) return { emoji: "🌙", name: "The Night Owl", ar: "سهران", text: "Your music comes alive after dark. Most of your listening happened late at night." };
    if (d.artists.length >= 60) return { emoji: "🧭", name: "The Explorer", ar: "المستكشف", text: `${d.artists.length} different artists this year — you're always looking for something new.` };
    if (d.peak >= 5 && d.peak < 11) return { emoji: "🌅", name: "The Early Bird", ar: "الصباحي", text: `Your day starts with music — you listened most around ${hourName(d.peak)}.` };
    return { emoji: "🎧", name: "The Vibe Keeper", ar: "صاحب المزاج", text: "Always the right song at the right time. You kept the music going all year." };
  }

  /* ---------- the home banner */
  window.recapBannerHTML = () => {
    const y = recapYear(); if (!y) return "";
    const d = yearData(y); if (d.mins < 10) return "";
    return `<div class="rc-banner" data-recap="${y}"><div class="rc-bn-art">${y}</div><div class="grow"><b>Your ${y} Recap is here ✨</b><span>${fmt(d.mins)} minutes, your top songs and artists, and what kind of listener you were.</span></div><button class="btn accent">Let's go</button></div>`;
  };
  document.addEventListener("click", e => { const b = e.target.closest("[data-recap]"); if (b) { e.preventDefault(); openRecap(+b.dataset.recap || recapYear() || new Date().getFullYear()); } });

  /* ---------- the story */
  const RC = { el: null, i: 0, slides: [], t: 0, start: 0, held: false, left: 0, music: true, played: "", d: null };
  const DUR = 7000;
  const art = (src, cls = "") => `<div class="rc-art ${cls}">${src ? `<img src="${esc(src)}" alt="" onerror="this.remove()">` : ""}</div>`;
  function slidesFor(d) {
    const S = [], p = personality(d), top = d.songs[0], ta = d.artists[0];
    S.push({ bg: 0, html: `<div class="rc-c"><div class="rc-kick">Nagham · نغم</div><div class="rc-year">${d.y}</div><h1>Your year in music</h1><p>Let's look back at what you listened to.</p><div class="rc-tap">Tap to start →</div></div>` });
    S.push({ bg: 1, html: `<div class="rc-c"><p class="rc-small">This year you listened for</p><div class="rc-num" data-rcount="${d.mins}">0</div><h2>minutes</h2><p>That's ${d.mins >= 1440 ? `about <b>${(d.mins / 1440).toFixed(1)} days</b>` : `<b>${(d.mins / 60).toFixed(1)} hours</b>`} of music${d.days ? `, on <b>${d.days}</b> different days` : ""}.</p>${d.bestDay ? `<p class="rc-small">Your biggest day: <b>${MON[d.bestDay.m]} ${d.bestDay.d}</b> with ${fmt(d.bestDay.ms / 60000)} minutes.</p>` : ""}</div>` });
    if (ta) S.push({ bg: 2, play: d.songs.find(s => (s.artist || "").split(",")[0].trim() === ta.name)?.id, html: `<div class="rc-c"><p class="rc-small">Your top artist of ${d.y}</p>${art(ta.cover, "round big")}<h1 class="rc-name">${esc(ta.name)}</h1><p><b>${fmt(ta.ms / 60000)}</b> minutes together · <b>${ta.n}</b> plays</p></div>` });
    if (d.artists.length >= 3) S.push({ bg: 3, html: `<div class="rc-c rc-list"><h2>Your top artists</h2>${d.artists.slice(0, 5).map((a, i) => `<div class="rc-row" style="--d:${i * .12 + .2}s"><span class="rc-n">${i + 1}</span>${art(a.cover, "round")}<div><b>${esc(a.name)}</b><span>${fmt(a.ms / 60000)} min</span></div></div>`).join("")}</div>` });
    if (top) S.push({ bg: 4, play: top.id, html: `<div class="rc-c"><p class="rc-small">Your song of the year</p>${art(top.cover, "big spin-in")}<h1 class="rc-name">${esc(top.title)}</h1><p>${esc(top.artist || "")}</p><p class="rc-pill">You played it <b>${top.n}</b> times</p></div>` });
    if (d.songs.length >= 3) S.push({ bg: 5, play: d.songs[1]?.id, html: `<div class="rc-c rc-list"><h2>Your top songs</h2>${d.songs.slice(0, 5).map((s, i) => `<div class="rc-row" style="--d:${i * .12 + .2}s"><span class="rc-n">${i + 1}</span>${art(s.cover)}<div><b>${esc(s.title)}</b><span>${esc(s.artist || "")} · ${s.n} plays</span></div></div>`).join("")}</div>` });
    const months = d.months.map((m, i) => m && m.top ? { i, ...m.top } : null).filter(Boolean);
    if (months.length >= 2) S.push({ bg: 6, html: `<div class="rc-c rc-list"><h2>Your year, month by month</h2><div class="rc-months">${months.map((m, k) => `<div class="rc-mo" style="--d:${k * .07 + .15}s">${art(m.cover)}<div><span>${MON[m.i].slice(0, 3)}</span><b>${esc(m.title)}</b></div></div>`).join("")}</div></div>` });
    const mx = Math.max(...d.hours, 1);
    S.push({ bg: 7, html: `<div class="rc-c"><p class="rc-small">Your music hour</p><h1>${hourName(d.peak)}</h1><div class="rc-hours">${d.hours.map((v, h) => `<i style="--h:${Math.max(4, v / mx * 100)}%;--d:${h * .03}s" class="${h === d.peak ? "on" : ""}"></i>`).join("")}</div><div class="rc-hl"><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>11 PM</span></div>${d.months[d.busiest] ? `<p>Your busiest month was <b>${MON[d.busiest]}</b>.</p>` : ""}${d.books > 60000 ? `<p class="rc-small">Plus <b>${fmt(d.books / 60000)}</b> minutes of audiobooks 📖</p>` : ""}</div>` });
    S.push({ bg: 8, html: `<div class="rc-c"><p class="rc-small">Your listening personality</p><div class="rc-emoji">${p.emoji}</div><h1>${p.name}</h1><h3 class="rc-ar">${p.ar}</h3><p>${esc(p.text)}</p></div>` });
    S.push({ bg: 9, last: true, html: `<div class="rc-c rc-sum"><div class="rc-card" id="rcCard">
        <div class="rc-sh"><span>My ${d.y} on Nagham</span><b>${p.emoji} ${p.name}</b></div>
        <div class="rc-cols"><div><h4>Top artists</h4>${d.artists.slice(0, 5).map((a, i) => `<p><i>${i + 1}</i>${esc(a.name)}</p>`).join("")}</div><div><h4>Top songs</h4>${d.songs.slice(0, 5).map((s, i) => `<p><i>${i + 1}</i>${esc(s.title)}</p>`).join("")}</div></div>
        <div class="rc-sf"><div><span>Minutes listened</span><b>${fmt(d.mins)}</b></div><div><span>Songs</span><b>${fmt(d.songs.length)}</b></div><div><span>Artists</span><b>${fmt(d.artists.length)}</b></div></div></div>
      <div class="rc-btns"><button class="btn accent" data-rcshare>${IC.share} Share</button><button class="btn" data-rcplaylist>${IC.play} Play your Top songs ${d.y}</button><button class="btn ghost" data-rcagain>Watch again</button></div></div>` });
    return S;
  }

  function openRecap(y) {
    const d = yearData(y);
    if (d.mins < 1) { toast("Listen to some music first — your Recap fills up as you listen"); return; }
    closeRecap();
    RC.d = d; RC.slides = slidesFor(d); RC.i = 0; RC.played = ""; RC.music = settings.recapMusic !== false;
    const el = RC.el = document.createElement("div");
    el.id = "recap"; el.tabIndex = -1;
    el.innerHTML = `<div class="rc-bars">${RC.slides.map(() => `<i><b></b></i>`).join("")}</div>
      <div class="rc-top"><button class="rc-ib" data-rcmusic title="Music on/off">${RC.music ? "🔊" : "🔈"}</button><button class="rc-ib" data-rcclose title="Close">✕</button></div>
      <div class="rc-stage"></div><div class="rc-nav prev"></div><div class="rc-nav next"></div>`;
    document.body.appendChild(el);
    el.focus();
    el.addEventListener("click", onClick);
    el.addEventListener("pointerdown", () => { RC.held = true; pauseT(); });
    el.addEventListener("pointerup", () => { if (RC.held) { RC.held = false; resumeT(); } });
    el.addEventListener("keydown", e => {
      if (e.key === "Escape") closeRecap();
      else if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); show(RC.i + 1); }
      else if (e.key === "ArrowLeft") show(RC.i - 1);
      e.stopPropagation();
    });
    show(0);
  }
  function closeRecap() { clearTimeout(RC.t); RC.el?.remove(); RC.el = null; }
  function show(i) {
    if (!RC.el) return;
    if (i >= RC.slides.length) i = RC.slides.length - 1;
    if (i < 0) i = 0;
    RC.i = i;
    const s = RC.slides[i];
    RC.el.className = "bg" + s.bg;
    RC.el.querySelectorAll(".rc-bars i").forEach((b, k) => { b.className = k < i ? "done" : k === i ? "now" : ""; b.firstChild.style.animationDuration = DUR + "ms"; });
    const st = RC.el.querySelector(".rc-stage");
    st.innerHTML = `<div class="rc-slide">${s.html}</div>`;
    for (const n of st.querySelectorAll("[data-rcount]")) {
      const to = +n.dataset.rcount, t0 = performance.now();
      const step = now => { const p = Math.min(1, (now - t0) / 1800); n.textContent = fmt(to * (1 - Math.pow(1 - p, 3))); if (p < 1 && RC.el) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }
    // the music: your own top songs, like the real recaps
    if (RC.music && s.play && s.play !== RC.played && T(s.play)) { RC.played = s.play; try { playContext([s.play], 0, null); } catch {} }
    clearTimeout(RC.t);
    RC.left = DUR; RC.start = Date.now();
    if (!s.last) RC.t = setTimeout(() => show(RC.i + 1), DUR);
  }
  function pauseT() { if (!RC.el) return; clearTimeout(RC.t); RC.left -= Date.now() - RC.start; RC.el.classList.add("held"); }
  function resumeT() { if (!RC.el) return; RC.el.classList.remove("held"); RC.start = Date.now(); if (!RC.slides[RC.i].last) RC.t = setTimeout(() => show(RC.i + 1), Math.max(300, RC.left)); }
  function onClick(e) {
    if (e.target.closest("[data-rcclose]")) return closeRecap();
    if (e.target.closest("[data-rcmusic]")) { RC.music = !RC.music; settings.recapMusic = RC.music; saveUser(); e.target.closest("[data-rcmusic]").textContent = RC.music ? "🔊" : "🔈"; if (!RC.music && !E.paused) togglePlay(); return; }
    if (e.target.closest("[data-rcshare]")) return shareRecap();
    if (e.target.closest("[data-rcagain]")) return show(0);
    if (e.target.closest("[data-rcplaylist]")) {
      const ids = RC.d.songs.slice(0, 50).map(s => s.id).filter(id => T(id));
      if (ids.length) { playContext(ids, 0, { type: "wrapped", id: "", name: `Your Top songs ${RC.d.y}` }); toast(`Playing your Top songs ${RC.d.y}`); closeRecap(); }
      return;
    }
    if (e.target.closest(".rc-btns, .rc-card")) return;
    if (e.target.closest(".rc-nav.prev")) show(RC.i - 1); else show(RC.i + 1);
  }

  /* ---------- the picture to share (story size) */
  async function shareRecap() {
    const d = RC.d, p = personality(d), W = 1080, H = 1920;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d");
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#a970ff";
    const grad = g.createLinearGradient(0, 0, W, H); grad.addColorStop(0, accent); grad.addColorStop(.5, "#3a0f5c"); grad.addColorStop(1, "#0a0614");
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    for (const [x, y, r, col] of [[900, 260, 300, "#ff5ca8"], [120, 1500, 380, accent], [980, 1650, 220, "#ffd84d"]]) { g.globalAlpha = .22; g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    g.globalAlpha = 1; g.fillStyle = "#fff";
    const F = (w, s) => `${w} ${s}px "Segoe UI", system-ui, sans-serif`;
    const clipT = (s, w) => { s = String(s || ""); if (g.measureText(s).width <= w) return s; while (s.length > 1 && g.measureText(s + "…").width > w) s = s.slice(0, -1); return s + "…"; };
    g.font = F(700, 44); g.globalAlpha = .85; g.fillText(`My ${d.y} Recap`, 90, 150); g.globalAlpha = 1;
    const top = d.songs[0], img = top && await new Promise(r => { if (!top.cover) return r(null); const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = top.cover; });
    g.save(); g.beginPath(); g.roundRect(90, 210, 900, 900, 40); g.clip(); g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(90, 210, 900, 900); if (img) g.drawImage(img, 90, 210, 900, 900); g.restore();
    g.font = F(800, 40); g.fillText("Top artists", 90, 1210); g.fillText("Top songs", 560, 1210);
    g.font = F(700, 36);
    d.artists.slice(0, 5).forEach((a, i) => g.fillText(`${i + 1}  ${clipT(a.name, 400)}`, 90, 1275 + i * 58));
    d.songs.slice(0, 5).forEach((s, i) => g.fillText(`${i + 1}  ${clipT(s.title, 430)}`, 560, 1275 + i * 58));
    g.font = F(700, 34); g.globalAlpha = .8; g.fillText("Minutes listened", 90, 1640); g.fillText("Listening personality", 560, 1640); g.globalAlpha = 1;
    g.font = F(900, 76); g.fillText(fmt(d.mins), 90, 1725); g.font = F(800, 50); g.fillText(clipT(`${p.emoji} ${p.name}`, 440), 560, 1720);
    g.globalAlpha = .65; g.font = F(700, 32); g.textAlign = "right"; g.fillText("نغم · Nagham", W - 90, H - 70);
    const blob = await new Promise(r => c.toBlob(r, "image/png"));
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `Nagham-Recap-${d.y}.png`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Recap picture saved to your Downloads");
    try { await Promise.race([navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]), new Promise((_, r) => setTimeout(r, 1500))]); toast("Recap picture saved and copied — paste it anywhere (Ctrl+V)"); } catch {}
  }
  window.openRecap = openRecap;

  /* ---------- a way in from Wrapped and the "you" menu, all year */
  const _me = $("#meBtn").onclick;
  $("#meBtn").onclick = e => {
    _me(e);
    const m = menuEl; if (!m) return;
    const y = recapYear() || new Date().getFullYear();
    const b = document.createElement("button"); b.className = "mi"; b.innerHTML = `<span style="width:16px;text-align:center">🎁</span><span class="grow">Your ${y} Recap</span>`;
    b.onclick = ev => { ev.stopPropagation(); closeMenu(); openRecap(y); };
    m.insertBefore(b, m.firstChild);
  };
  // a "Recap" button on the Wrapped page
  const _wr = VIEWS_EXTRA.wrapped;
  VIEWS_EXTRA.wrapped = key => _wr(key).replace('<div class="chips">', `<div class="chips"><button class="chip rc-chip" data-recap="${recapYear() || new Date().getFullYear()}">🎁 ${recapYear() || new Date().getFullYear()} Recap</button>`);

  const st = document.createElement("style");
  st.textContent = `
.rc-banner{display:flex;align-items:center;gap:16px;margin:4px 0 22px;padding:16px 18px;border-radius:18px;cursor:pointer;color:#fff;background:linear-gradient(120deg,#ff3d8b,#7b2ff7 55%,#1db9ff);box-shadow:0 10px 30px rgba(123,47,247,.35)}
.rc-banner b{display:block;font-size:18px}.rc-banner span{opacity:.9;font-size:13.5px}.rc-banner .grow{flex:1;min-width:0}.rc-banner .btn{background:#fff;color:#000;border:0}
.rc-bn-art{width:58px;height:58px;border-radius:14px;display:grid;place-items:center;font-weight:900;font-size:17px;background:rgba(0,0,0,.25);letter-spacing:.5px}
.rc-chip{background:linear-gradient(120deg,#ff3d8b,#7b2ff7)!important;color:#fff!important;border:0!important}
#recap{position:fixed;inset:0;z-index:9000;color:#fff;overflow:hidden;outline:none;user-select:none;font-family:inherit;transition:background 1s ease}
#recap.bg0{background:radial-gradient(circle at 20% 20%,#ff3d8b,transparent 50%),radial-gradient(circle at 80% 80%,#1db9ff,transparent 50%),#22104a}
#recap.bg1{background:linear-gradient(160deg,#1ed760,#0b5e3a 60%,#04140c)}
#recap.bg2{background:linear-gradient(160deg,#ff7a1a,#b3125a 60%,#2a0618)}
#recap.bg3{background:linear-gradient(160deg,#5b2bff,#24106e 60%,#0b0626)}
#recap.bg4{background:linear-gradient(160deg,#ff2d55,#7a0a3c 60%,#1c0310)}
#recap.bg5{background:linear-gradient(160deg,#00c2a8,#0a5468 60%,#03161d)}
#recap.bg6{background:linear-gradient(160deg,#ffcf3d,#c2560a 60%,#2a1003)}
#recap.bg7{background:linear-gradient(160deg,#2f80ff,#0f2d7a 60%,#050c22)}
#recap.bg8{background:radial-gradient(circle at 50% 30%,#ff5ca8,#7b2ff7 55%,#160733)}
#recap.bg9{background:linear-gradient(160deg,#7b2ff7,#2a0f5c 60%,#0a0614)}
#recap::before{content:"";position:absolute;inset:-20%;background:radial-gradient(circle,rgba(255,255,255,.18),transparent 40%) 20% 30%/60% 60% no-repeat,radial-gradient(circle,rgba(255,255,255,.12),transparent 40%) 80% 70%/50% 50% no-repeat;animation:rcDrift 14s ease-in-out infinite alternate;pointer-events:none}
@keyframes rcDrift{to{transform:translate(6%,-4%) rotate(8deg)}}
.rc-bars{position:absolute;top:14px;left:16px;right:16px;display:flex;gap:5px;z-index:3}
.rc-bars i{flex:1;height:4px;border-radius:4px;background:rgba(255,255,255,.3);overflow:hidden}.rc-bars b{display:block;height:100%;width:0;background:#fff}
.rc-bars i.done b{width:100%}.rc-bars i.now b{animation:rcBar linear forwards}#recap.held .rc-bars i.now b{animation-play-state:paused}
@keyframes rcBar{to{width:100%}}
.rc-top{position:absolute;top:28px;right:16px;display:flex;gap:8px;z-index:4}.rc-ib{border:0;width:40px;height:40px;border-radius:50%;background:rgba(0,0,0,.3);color:#fff;font-size:17px;cursor:pointer}
.rc-nav{position:absolute;top:70px;bottom:0;z-index:1;cursor:pointer}.rc-nav.prev{left:0;width:30%}.rc-nav.next{right:0;width:70%}
.rc-stage{position:absolute;inset:0;z-index:2;display:grid;place-items:center;pointer-events:none}
.rc-slide{width:min(560px,92vw);animation:rcIn .7s cubic-bezier(.2,.8,.2,1) both}.rc-slide .rc-btns,.rc-slide .rc-card{pointer-events:auto}
@keyframes rcIn{from{opacity:0;transform:translateY(40px) scale(.96)}}
.rc-c{text-align:center;display:flex;flex-direction:column;align-items:center;gap:10px}
.rc-c h1{font-size:clamp(34px,5vw,56px);line-height:1.05;margin:6px 0;font-weight:900;letter-spacing:-.5px}.rc-c h2{font-size:30px;margin:0;font-weight:900}.rc-c p{margin:0;font-size:17px;opacity:.92;line-height:1.5}
.rc-small{font-size:15px!important;opacity:.8!important;text-transform:uppercase;letter-spacing:1.5px;font-weight:700}
.rc-kick{font-weight:800;letter-spacing:2px;opacity:.85}.rc-year{font-size:clamp(110px,18vw,190px);font-weight:900;line-height:.9;letter-spacing:-6px;background:linear-gradient(90deg,#fff,#ffd6f0,#b9e8ff);-webkit-background-clip:text;background-clip:text;color:transparent;animation:rcPop 1s .1s both}
@keyframes rcPop{from{transform:scale(.4) rotate(-8deg);opacity:0}}
.rc-tap{margin-top:30px;opacity:.75;font-weight:700;animation:rcBlink 1.6s infinite}@keyframes rcBlink{50%{opacity:.3}}
.rc-num{font-size:clamp(90px,16vw,160px);font-weight:900;line-height:1;letter-spacing:-4px;font-variant-numeric:tabular-nums}
.rc-art{width:72px;height:72px;border-radius:12px;background:rgba(255,255,255,.15);overflow:hidden;flex:none;box-shadow:0 10px 30px rgba(0,0,0,.35)}.rc-art img{width:100%;height:100%;object-fit:cover}
.rc-art.round{border-radius:50%}.rc-art.big{width:min(300px,60vw);height:min(300px,60vw);border-radius:22px;animation:rcPop .9s .15s both}.rc-art.round.big{border-radius:50%}
.rc-art.spin-in{animation:rcSpin 1s .1s both}@keyframes rcSpin{from{transform:rotate(-25deg) scale(.5);opacity:0}}
.rc-name{max-width:100%;overflow-wrap:anywhere}.rc-pill{background:rgba(255,255,255,.18);padding:8px 16px;border-radius:999px;margin-top:6px!important}
.rc-list{align-items:stretch;text-align:left}.rc-list h2{text-align:center;margin-bottom:10px}
.rc-row{display:flex;align-items:center;gap:14px;animation:rcIn .6s var(--d) both}.rc-row .rc-art{width:60px;height:60px}.rc-row div{min-width:0}
.rc-row b{display:block;font-size:19px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rc-row span{opacity:.75;font-size:14px}
.rc-n{font-size:32px;font-weight:900;width:34px;text-align:center;opacity:.9}
.rc-months{display:grid;grid-template-columns:1fr 1fr;gap:10px}.rc-mo{display:flex;gap:10px;align-items:center;background:rgba(0,0,0,.2);border-radius:12px;padding:8px;animation:rcIn .5s var(--d) both;min-width:0}
.rc-mo .rc-art{width:44px;height:44px;border-radius:8px}.rc-mo div{min-width:0}.rc-mo span{display:block;font-size:12px;opacity:.75;font-weight:800;text-transform:uppercase}.rc-mo b{display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rc-hours{display:flex;align-items:flex-end;gap:3px;height:150px;width:100%;margin:14px 0 4px}.rc-hours i{flex:1;height:var(--h);background:rgba(255,255,255,.35);border-radius:4px 4px 0 0;animation:rcGrow .8s var(--d) both;transform-origin:bottom}.rc-hours i.on{background:#fff}
@keyframes rcGrow{from{transform:scaleY(0)}}.rc-hl{display:flex;justify-content:space-between;width:100%;font-size:11px;opacity:.7;margin-bottom:12px}
.rc-emoji{font-size:110px;line-height:1;animation:rcPop 1s both}.rc-ar{margin:0;font-size:24px;opacity:.9}
.rc-sum{gap:18px}.rc-card{width:100%;text-align:left;padding:24px;border-radius:24px;background:linear-gradient(150deg,rgba(255,255,255,.2),rgba(255,255,255,.06));border:1px solid rgba(255,255,255,.2);backdrop-filter:blur(10px)}
.rc-sh{display:flex;justify-content:space-between;gap:10px;align-items:baseline;margin-bottom:14px}.rc-sh span{opacity:.8;font-weight:700}.rc-sh b{font-size:18px}
.rc-cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}.rc-cols h4{margin:0 0 8px;opacity:.8;font-size:13px;text-transform:uppercase;letter-spacing:1px}.rc-cols p{font-size:15px;margin:4px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rc-cols i{font-style:normal;font-weight:900;margin-right:8px;opacity:.7}
.rc-sf{display:flex;gap:10px;margin-top:16px}.rc-sf div{flex:1;background:rgba(0,0,0,.22);border-radius:14px;padding:10px 12px}.rc-sf span{display:block;font-size:12px;opacity:.75}.rc-sf b{font-size:22px}
.rc-btns{display:flex;flex-wrap:wrap;gap:10px;justify-content:center}.rc-btns .btn{display:inline-flex;align-items:center;gap:8px}.rc-btns .btn svg{width:16px;height:16px}.rc-btns .btn:not(.accent){background:rgba(255,255,255,.16);color:#fff;border:0}
body.lite #recap::before,body.gaming #recap::before{animation:none}
body.lite #recap .rc-bars i.now b,body.gaming #recap .rc-bars i.now b{animation:rcBar 7s linear forwards!important}`;
  document.head.appendChild(st);
})();
