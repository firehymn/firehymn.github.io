// firehymn: theme toggle, Devanagari/IAST switch and Cmd/Ctrl+K search. No dependencies.
(function () {
  "use strict";
  var root = document.documentElement;

  // ---------- theme ----------
  var darkQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function effectiveTheme() {
    return root.dataset.theme || (darkQuery && darkQuery.matches ? "dark" : "light");
  }
  function syncThemeButton() {
    var dark = effectiveTheme() === "dark";
    document.querySelectorAll("[data-theme-toggle]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(dark));
      b.title = dark ? "Switch to light mode" : "Switch to dark mode";
    });
  }
  function toggleTheme() {
    var next = effectiveTheme() === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch (e) {}
    syncThemeButton();
  }
  if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener("change", syncThemeButton);

  // ---------- script switch (Devanagari / IAST) ----------
  // Quotes with both scripts (figure.quote.scripts) show one at a time. The header switch sets the default for
  // every quote, is remembered, and resets the page's quotes; each quote's own switch then overrides it.
  // Script switch, three states: Devanagari (deva), IAST (iast) or the Sanskrit hidden (none, the crossed-out eye).
  // Each click moves to the next state; the header switch sets the page default (remembered), each quote's own
  // switch overrides it for that quote.
  var EYE_OFF = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M1.6 8S4 3.6 8 3.6 14.4 8 14.4 8 12 12.4 8 12.4 1.6 8 1.6 8z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><circle cx="8" cy="8" r="2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.8 13.2 13.2 2.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
  var SWITCH = '<span lang="sa">\u0905</span><span lang="sa-Latn">a</span><span class="s-hide">' + EYE_OFF + '</span>';
  var STATES = ["deva", "iast", "none"];
  var STATE_NAME = { deva: "Devanagari", iast: "transliteration (IAST)", none: "Sanskrit hidden" };
  function nextScript(s) { return STATES[(STATES.indexOf(s) + 1) % STATES.length]; }
  function pageScript() { var s = root.dataset.script; return s === "iast" || s === "none" ? s : "deva"; }
  function setPageScript(s) { if (s === "deva") delete root.dataset.script; else root.dataset.script = s; }
  function syncScriptButton(b, script) {
    b.dataset.state = script;
    var now = script === "none" ? "Sanskrit hidden" : "Showing " + STATE_NAME[script];
    var next = nextScript(script);
    var to = next === "none" ? "hide the Sanskrit" : "show " + STATE_NAME[next];
    b.title = (b.hasAttribute("data-global") ? "Default for every quote: " : "") + now + " (click to " + to + ")";
    b.setAttribute("aria-label", b.title);
  }
  function initScripts() {
    var quotes = document.querySelectorAll("figure.quote.scripts");
    quotes.forEach(function (fig) {
      var bq = fig.querySelector("blockquote");
      if (!bq) return;
      var b = document.createElement("button");
      b.type = "button";
      b.className = "script-toggle";
      b.innerHTML = SWITCH;
      syncScriptButton(b, pageScript());
      b.addEventListener("click", function () {
        var next = nextScript(fig.dataset.script || pageScript());
        fig.dataset.script = next;
        syncScriptButton(b, next);
      });
      bq.insertBefore(b, bq.firstChild);
    });
    document.querySelectorAll("[data-script-toggle][data-global]").forEach(function (g) {
      g.innerHTML = SWITCH;
      g.removeAttribute("aria-pressed");
      syncScriptButton(g, pageScript());
      g.addEventListener("click", function () {
        var next = nextScript(pageScript());
        setPageScript(next);
        try { localStorage.setItem("script", next); } catch (e) {}
        syncScriptButton(g, next);
        quotes.forEach(function (fig) {
          delete fig.dataset.script;
          var b = fig.querySelector(".script-toggle");
          if (b) syncScriptButton(b, next);
        });
      });
    });
  }

  // ---------- search ----------
  var dialog, input, list, count, items = null, loading = null, results = [], selected = 0;

  function load() {
    if (!loading) {
      loading = fetch("/search.json")
        .then(function (r) { return r.ok ? r.json() : []; })
        .catch(function () { return []; })
        .then(function (data) { items = Array.isArray(data) ? data : []; });
    }
    return loading;
  }
  function fold(s) {
    return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  }
  // Every term must match. "#term" matches tags only; plain terms match titles or tags.
  function score(item, terms) {
    var title = fold(item.title), tags = (item.tags || []).map(fold), total = 0;
    for (var i = 0; i < terms.length; i++) {
      var tagOnly = terms[i].charAt(0) === "#", q = tagOnly ? terms[i].slice(1) : terms[i], best = 0;
      if (!q) continue;
      if (tags.indexOf(q) !== -1) best = 6;
      else if (tags.some(function (t) { return t.indexOf(q) === 0; })) best = 4;
      if (!tagOnly) {
        var at = title.indexOf(q);
        if (at === 0) best = Math.max(best, 8);
        else if (at > 0) best = Math.max(best, /[^a-z0-9]/.test(title.charAt(at - 1)) ? 6 : 3);
      }
      if (!best) return 0;
      total += best;
    }
    return total;
  }
  function find(query) {
    var terms = fold(query).trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return items.slice(0, 50);
    return items
      .map(function (it, i) { return { it: it, s: score(it, terms), i: i }; })
      .filter(function (x) { return x.s > 0; })
      .sort(function (a, b) { return b.s - a.s || a.i - b.i; })
      .slice(0, 50)
      .map(function (x) { return x.it; });
  }
  function highlight(el, text, query) {
    var terms = fold(query).split(/\s+/).filter(function (t) { return t && t.charAt(0) !== "#"; });
    var folded = fold(text), marks = [];
    terms.forEach(function (t) {
      var at = folded.indexOf(t);
      if (at !== -1 && folded.length === text.length) marks.push([at, at + t.length]);
    });
    marks.sort(function (a, b) { return a[0] - b[0]; });
    var pos = 0;
    marks.forEach(function (m) {
      if (m[0] < pos) return;
      el.appendChild(document.createTextNode(text.slice(pos, m[0])));
      var mk = document.createElement("mark");
      mk.textContent = text.slice(m[0], m[1]);
      el.appendChild(mk);
      pos = m[1];
    });
    el.appendChild(document.createTextNode(text.slice(pos)));
  }
  function render() {
    if (!items) return;
    var q = input.value;
    results = find(q);
    selected = Math.min(selected, Math.max(results.length - 1, 0));
    list.textContent = "";
    if (!results.length) {
      var none = document.createElement("li");
      none.className = "r-empty";
      none.textContent = items.length ? "No matches." : "No posts yet.";
      list.appendChild(none);
    }
    results.forEach(function (it, i) {
      var li = document.createElement("li"), a = document.createElement("a");
      li.setAttribute("role", "option");
      li.id = "search-r" + i;
      li.setAttribute("aria-selected", String(i === selected));
      a.href = it.url;
      var d = document.createElement("time"); d.textContent = it.date; a.appendChild(d);
      var t = document.createElement("span"); t.className = "r-title"; highlight(t, it.title, q); a.appendChild(t);
      var g = document.createElement("span"); g.className = "r-tags";
      g.textContent = (it.tags || []).map(function (x) { return "#" + x; }).join(" ");
      a.appendChild(g);
      a.addEventListener("mousemove", function () { if (selected !== i) { selected = i; mark(); } });
      li.appendChild(a);
      list.appendChild(li);
    });
    count.textContent = results.length ? results.length + (results.length === 1 ? " post" : " posts") : "";
    input.setAttribute("aria-activedescendant", results.length ? "search-r" + selected : "");
  }
  function mark() {
    Array.prototype.forEach.call(list.children, function (li, i) {
      li.setAttribute("aria-selected", String(i === selected));
    });
    var cur = list.children[selected];
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
    input.setAttribute("aria-activedescendant", results.length ? "search-r" + selected : "");
  }
  function openSearch(prefill) {
    if (!dialog) return;
    if (typeof prefill === "string") input.value = prefill;
    selected = 0;
    if (!dialog.open) dialog.showModal();
    input.focus();
    input.select();
    load().then(render);
  }
  function closeSearch() { if (dialog && dialog.open) dialog.close(); }

  function typing(e) {
    var t = e.target;
    return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  }

  // Contents list (posts with `toc:` in their header). The list under the title stays where it is; once it has
  // scrolled out of view, a copy floats to the left of the text when the window leaves room for it, and the
  // section being read is highlighted in that copy.
  function initToc() {
    var toc = document.querySelector("article nav.toc");
    var main = document.querySelector("main");
    if (!toc || !main || !window.requestAnimationFrame) return;
    var float = toc.cloneNode(true);
    float.className = "toc toc-float";
    float.setAttribute("aria-label", "Contents (follows the page)");
    document.body.appendChild(float);
    var links = float.querySelectorAll("a[href^='#']");
    var heads = [];
    for (var i = 0; i < links.length; i++) {
      heads.push(document.getElementById(links[i].getAttribute("href").slice(1)));
    }
    var GAP = 24, MIN = 160, MAX = 280, LINE = 90, fits = false, active = -1, queued = false;

    function layout() {
      var room = main.getBoundingClientRect().left - GAP - 16;
      fits = room >= MIN;
      if (fits) {
        var w = Math.min(room, MAX);
        // The list starts where it always did but reaches right up to the text column: long entries run into the
        // gap and stop at the column's edge (see .toc-float in style.css).
        float.style.width = (w + GAP) + "px";
        float.style.left = (main.getBoundingClientRect().left - GAP - w) + "px";
      }
    }

    function update() {
      queued = false;
      var shown = fits && toc.getBoundingClientRect().bottom < 0;
      float.classList.toggle("shown", shown);
      // The current section: the last heading that has reached the top area of the window.
      var now = -1;
      for (var i = 0; i < heads.length; i++) {
        if (heads[i] && heads[i].getBoundingClientRect().top <= LINE) now = i;
      }
      if (now === active) return;
      if (active >= 0) { links[active].classList.remove("active"); links[active].removeAttribute("aria-current"); }
      active = now;
      if (active < 0) return;
      var a = links[active];
      a.classList.add("active");
      a.setAttribute("aria-current", "location");
      // Keep the highlighted entry visible inside a long floating list (without scrolling the page).
      var top = a.offsetTop, bottom = top + a.offsetHeight;
      if (top < float.scrollTop + 8) float.scrollTop = top - 8;
      else if (bottom > float.scrollTop + float.clientHeight - 8) float.scrollTop = bottom - float.clientHeight + 8;
    }

    function schedule() { if (!queued) { queued = true; window.requestAnimationFrame(update); } }
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", function () { layout(); schedule(); });
    layout();
    update();
  }

  // Reading position ("save my spot", top bar). Nothing is stored until the reader asks: "Save my spot" starts saving the
  // spot in this post while they read, and "Resume reading" (shown once a spot exists) jumps back to it and goes on
  // saving. A spot is kept in this browser only, one per post, and is never deleted by the site. It is stored as the
  // nearest verse or heading id (plus which commentary block after it was open, and the offset from it), so it
  // survives the script switch, opened commentaries and rebuilds; the page fraction is kept as a fallback.
  function initSpot() {
    var article = document.querySelector("article.post");
    var tools = document.querySelector("header.site .site-tools");
    if (!article || !tools || document.documentElement.scrollHeight < 4 * window.innerHeight) return;
    var KEY = "spot:" + location.pathname, store;
    try { store = window.localStorage; store.getItem(KEY); } catch (e) { return; }
    var marks = article.querySelectorAll("figure[id], h2[id], h3[id]");
    if (!marks.length) return;
    var saving = false, timer = 0;

    function refY() { var h = document.querySelector("header.site"); return (h ? h.getBoundingClientRect().bottom : 0) + 12; }
    function read() { try { return JSON.parse(store.getItem(KEY)); } catch (e) { return null; } }
    // The last mark whose top is at or above the reference line (binary search: marks are in page order).
    function markAt(y) {
      var lo = 0, hi = marks.length - 1, best = -1;
      while (lo <= hi) { var mid = (lo + hi) >> 1; if (marks[mid].getBoundingClientRect().top <= y) { best = mid; lo = mid + 1; } else hi = mid - 1; }
      return best < 0 ? null : marks[best];
    }
    function label(el, det) {
      if (det) { var s = det.querySelector("summary"); if (s) return s.textContent.trim(); }
      var c = el.querySelector && el.querySelector("figcaption cite");
      return (c ? c.textContent : el.textContent).trim().replace(/^—\s*/, "");
    }
    function save() {
      timer = 0;
      if (!saving) return;
      var y = refY(), mark = markAt(y);
      if (!mark) return;  // still above the first verse or heading: keep whatever spot there is
      var target = mark, d = -1;
      var hit = document.elementFromPoint(article.getBoundingClientRect().left + 20, y);
      var det = hit && hit.closest && hit.closest("details");
      if (det && det.open && article.contains(det)) {
        for (var n = mark.nextElementSibling, k = 0; n; n = n.nextElementSibling) {
          if (n === det) { d = k; target = det; break; }
          if (n.tagName === "DETAILS") k++;
          if (n.id && n !== mark) break;
        }
      }
      var spot = { id: mark.id, d: d, off: Math.round(y - target.getBoundingClientRect().top),
                   f: window.scrollY / Math.max(1, document.documentElement.scrollHeight), label: label(mark, d >= 0 ? det : null) };
      try { store.setItem(KEY, JSON.stringify(spot)); } catch (e) {}
    }
    function queue() { if (saving && !timer) timer = setTimeout(save, 800); }
    function resume(spot) {
      var el = spot.id && document.getElementById(spot.id), target = el;
      if (el && spot.d >= 0) {
        for (var n = el.nextElementSibling, k = 0; n; n = n.nextElementSibling) {
          if (n.tagName === "DETAILS") { if (k === spot.d) { n.open = true; target = n; break; } k++; }
          if (n.id) break;
        }
      }
      var go = function () {
        var y = target ? target.getBoundingClientRect().top + window.scrollY + (spot.off || 0) - refY()
                       : (spot.f || 0) * document.documentElement.scrollHeight;
        window.scrollTo(0, Math.max(0, y));
      };
      go();
      setTimeout(go, 250);  // once more, after late layout (fonts, the floating contents list)
    }

    // The buttons sit in the top bar, left of Search, so they stay in reach while reading.
    var box = document.createElement("span");
    box.className = "spot";
    tools.insertBefore(box, tools.firstChild);
    // A label's second part ("reading", "my spot") is dropped on narrow screens (style.css).
    function button(text, more, fn, title) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = text; b.addEventListener("click", fn);
      b.setAttribute("aria-label", text);
      if (more) {
        var m = document.createElement("span"); m.className = "spot-more"; m.textContent = more; b.appendChild(m);
        b.setAttribute("aria-label", text + " " + more);
      }
      if (title) b.title = title;
      return b;
    }
    function draw() {
      box.textContent = "";
      if (saving) {
        var stop = button("Stop saving", "", function () { save(); saving = false; render(); },
                          "Your spot in this post is being saved as you read");
        stop.className = "spot-on";
        box.appendChild(stop);
        return;
      }
      var spot = read();
      if (spot) {
        var r = button("Resume", "reading", function () { saving = true; render(); resume(spot); setTimeout(save, 600); },
                       spot.label ? "Resume at " + spot.label : "");
        // The verse number of the saved spot (e.g. 1.1.4), shown in the button where there is room.
        var refs = (spot.label || "").match(/\d+(?:\.\d+)+(?:[–-]\d+)?/g);
        if (refs) {
          var ref = document.createElement("span"); ref.className = "spot-ref"; ref.textContent = refs[refs.length - 1]; r.appendChild(ref);
          r.setAttribute("aria-label", "Resume reading at " + ref.textContent);
        }
        box.appendChild(r);
      }
      box.appendChild(button("Save", "my spot", function () { saving = true; render(); save(); },
                             "Save your place in this post as you read (kept in this browser only)"));
    }
    // Cmd/Ctrl+S presses the first button (Save my spot, Resume reading or Stop saving); its hint sits on that button.
    var mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    function render() {
      draw();
      var first = box.querySelector("button");
      if (!first) return;
      var k = document.createElement("kbd");
      k.className = "spot-kbd"; k.textContent = mac ? "\u2318S" : "Ctrl S";
      first.appendChild(k);
      first.setAttribute("aria-keyshortcuts", mac ? "Meta+S" : "Control+S");
    }
    document.addEventListener("keydown", function (e) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s") return;
      var d = document.getElementById("search");
      if (d && d.open) return;
      var first = box.querySelector("button");
      if (!first) return;
      e.preventDefault();
      first.click();
    });
    window.addEventListener("scroll", queue, { passive: true });
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") save(); });
    window.addEventListener("pagehide", save);
    render();
  }

  function init() {
    syncThemeButton();
    initScripts();
    initToc();
    initSpot();
    document.querySelectorAll("[data-theme-toggle]").forEach(function (b) { b.addEventListener("click", toggleTheme); });

    dialog = document.getElementById("search");
    if (!dialog || typeof dialog.showModal !== "function") return;
    input = dialog.querySelector("input");
    list = dialog.querySelector(".search-results");
    count = dialog.querySelector(".search-count");

    var mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    document.querySelectorAll("[data-kbd]").forEach(function (k) { k.textContent = mac ? "\u2318K" : "Ctrl K"; });
    document.querySelectorAll("[data-search-open]").forEach(function (b) {
      b.addEventListener("click", function () { openSearch(); });
    });

    document.addEventListener("keydown", function (e) {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        dialog.open ? closeSearch() : openSearch();
      } else if (e.key === "/" && !dialog.open && !typing(e) && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        openSearch();
      }
    });
    input.addEventListener("input", function () { selected = 0; render(); });
    input.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
        e.preventDefault();
        if (results.length) { selected = (selected + 1) % results.length; mark(); }
      } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
        e.preventDefault();
        if (results.length) { selected = (selected - 1 + results.length) % results.length; mark(); }
      } else if (e.key === "Enter") {
        e.preventDefault();
        var hit = results[selected];
        if (hit) window.location.href = hit.url;
      }
    });
    // Click outside the box closes it.
    dialog.addEventListener("click", function (e) { if (e.target === dialog) closeSearch(); });

    // Tag links open the search filtered to that tag (they also work without JS via ?q=).
    document.addEventListener("click", function (e) {
      var tag = e.target.closest && e.target.closest("a[data-tag]");
      if (!tag || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      openSearch("#" + tag.getAttribute("data-tag"));
    });
    var q = new URLSearchParams(window.location.search).get("q");
    if (q) openSearch(q);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
