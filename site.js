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
  var SWITCH = '<span lang="sa">\u0905</span><span lang="sa-Latn">a</span>';
  function pageScript() { return root.dataset.script === "iast" ? "iast" : "deva"; }
  function syncScriptButton(b, script) {
    b.setAttribute("aria-pressed", String(script === "iast"));
    var what = b.hasAttribute("data-global") ? " by default" : "";
    b.title = script === "iast" ? "Show Devanagari" + what : "Show transliteration (IAST)" + what;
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
        var next = (fig.dataset.script || pageScript()) === "iast" ? "deva" : "iast";
        fig.dataset.script = next;
        syncScriptButton(b, next);
      });
      bq.insertBefore(b, bq.firstChild);
    });
    document.querySelectorAll("[data-script-toggle][data-global]").forEach(function (g) {
      syncScriptButton(g, pageScript());
      g.addEventListener("click", function () {
        var next = pageScript() === "iast" ? "deva" : "iast";
        if (next === "iast") root.dataset.script = "iast"; else delete root.dataset.script;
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

  function init() {
    syncThemeButton();
    initScripts();
    initToc();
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
