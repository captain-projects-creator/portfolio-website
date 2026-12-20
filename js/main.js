(function () {
  'use strict';

  var root = document.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var conn = navigator.connection || {};
  var small = window.innerWidth < 768 || conn.saveData;
  if (reduceMotion) root.classList.add('reduced-motion');

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { return t * t * (3 - 2 * t); }

  /* ---------- Smooth scrolling (Lenis, already part of the project) ---------- */
  var lenis = null;
  if (!reduceMotion && window.Lenis) {
    lenis = new window.Lenis({ duration: 1.1, smoothWheel: true });
    (function raf(t) { lenis.raf(t); requestAnimationFrame(raf); })(performance.now());
  }

  /* ---------- Scroll scenes (pinned frame animations) ---------- */
  var FRAME_COUNT = 97;
  function framePath(dir, prefix) {
    var base = 'animations/' + dir + '/' + (small ? 'sm/' : '');
    return function (i) { return base + prefix + '-' + String(i + 1).padStart(3, '0') + '.jpg'; };
  }

  var scenes = [];
  function createScene(id, dir, prefix, focusX) {
    var el = document.getElementById(id);
    if (!el) return null;
    var canvas = el.querySelector('canvas');
    var seq = new window.FrameSequence({
      canvas: canvas,
      count: FRAME_COUNT,
      src: framePath(dir, prefix),
      focusX: focusX,
      ease: reduceMotion ? 1 : 0.16,
      onFirstFrame: function () { el.classList.add('is-ready'); }
    });
    var scene = { el: el, seq: seq, beats: el.querySelectorAll('[data-beat]'), progress: -1, top: 0, len: 1 };
    scenes.push(scene);
    return scene;
  }

  // Hero: character stands right of centre (≈73% across the frame).
  var hero = createScene('hero', 'hero', 'hero', function (p, aspect) {
    return aspect < 1 ? 0.73 : aspect < 1.4 ? 0.62 : 0.5;
  });
  // About: character walks from ≈27% to the chair at ≈72% — follow them on narrow screens.
  var about = createScene('about', 'about', 'about', function (p, aspect) {
    if (aspect >= 1.4) return 0.5;
    var walk = smooth(clamp((p - 0.05) / 0.55, 0, 1));
    return aspect < 1 ? lerp(0.3, 0.68, walk) : lerp(0.42, 0.6, walk);
  });

  if (hero) hero.seq.start();
  if (about) {
    // Lazy-load About frames once the visitor approaches the section.
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) { about.seq.start(); io.disconnect(); }
      }, { rootMargin: '400% 0px' });
      io.observe(about.el);
    } else about.seq.start();
  }

  function measure() {
    var y = window.scrollY;
    scenes.forEach(function (s) {
      var r = s.el.getBoundingClientRect();
      s.top = r.top + y;
      s.len = Math.max(1, s.el.offsetHeight - window.innerHeight);
      s.seq.resize();
    });
  }

  function applyBeats(s, p) {
    for (var i = 0; i < s.beats.length; i++) {
      var b = s.beats[i];
      var start = parseFloat(b.dataset.start), end = parseFloat(b.dataset.end);
      var fade = parseFloat(b.dataset.fade || 0.08);
      var o;
      if (reduceMotion) o = p >= start && p <= end ? 1 : 0;
      else o = Math.min(clamp((p - start) / fade, 0, 1), clamp((end - p) / fade, 0, 1));
      if (start <= 0 && p <= start) o = 1;
      if (end >= 1 && p >= end) o = 1;
      var shift = (1 - o) * (p < start + fade ? 28 : -28);
      b.style.opacity = o.toFixed(3);
      b.style.transform = 'translate3d(0,' + shift.toFixed(1) + 'px,0)';
      b.style.visibility = o < 0.01 ? 'hidden' : 'visible';
      b.classList.toggle('is-active', o > 0.6);
    }
  }

  function updateScenes() {
    var y = window.scrollY, vh = window.innerHeight;
    scenes.forEach(function (s) {
      var p = clamp((y - s.top) / s.len, 0, 1);
      var near = y + vh > s.top - vh && y < s.top + s.len + vh * 2;
      if (!near || Math.abs(p - s.progress) < 0.0004) return;
      s.progress = p;
      s.seq.setProgress(p, reduceMotion);
      s.el.style.setProperty('--p', p.toFixed(4));
      applyBeats(s, p);
    });
  }

  /* ---------- Navigation ---------- */
  var navbar = document.getElementById('navbar');
  var toggle = document.getElementById('menu-toggle');
  var drawer = document.getElementById('mobile-drawer');
  var navLinks = Array.prototype.slice.call(document.querySelectorAll('[data-nav]'));
  var sectionIds = ['hero', 'about', 'skills', 'experience', 'projects', 'education', 'contact'];

  function setMenu(open) {
    navbar.classList.toggle('is-open', open);
    if (open) navbar.classList.remove('is-hidden');
    toggle.setAttribute('aria-expanded', String(open));
    drawer.setAttribute('aria-hidden', String(!open));
    document.body.classList.toggle('menu-open', open);
    if (lenis) open ? lenis.stop() : lenis.start();
  }
  toggle.addEventListener('click', function () { setMenu(!navbar.classList.contains('is-open')); });
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape') setMenu(false); });

  document.querySelectorAll('a[href^="#"]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      var id = a.getAttribute('href').slice(1);
      var target = id ? document.getElementById(id) : null;
      if (!target) return;
      e.preventDefault();
      setMenu(false);
      // For the pinned About scene, land on the moment the character is seated.
      var offset = id === 'about' && about ? about.len * 0.62 : 0;
      var y = target.getBoundingClientRect().top + window.scrollY + offset - (id === 'hero' || id === 'about' ? 0 : 70);
      if (lenis) lenis.scrollTo(y, { duration: 1.4 });
      else window.scrollTo({ top: y, behavior: reduceMotion ? 'auto' : 'smooth' });
      history.replaceState(null, '', '#' + id);
    });
  });

  var lastNavY = 0;
  function updateNav() {
    var y = window.scrollY;
    navbar.classList.toggle('is-scrolled', y > 40);
    // Hide while scrolling down, reveal on scroll up; always shown near the top or with the menu open.
    var dy = y - lastNavY;
    if (y < 80 || navbar.classList.contains('is-open')) navbar.classList.remove('is-hidden');
    else if (dy > 6) navbar.classList.add('is-hidden');
    else if (dy < -6) navbar.classList.remove('is-hidden');
    if (Math.abs(dy) > 6 || y < 80) lastNavY = y;
    var mid = y + window.innerHeight * 0.4;
    var active = 'hero';
    sectionIds.forEach(function (id) {
      var el = document.getElementById(id);
      if (el && el.getBoundingClientRect().top + y <= mid) active = id;
    });
    navLinks.forEach(function (l) { l.classList.toggle('is-active', l.dataset.nav === active); });
  }

  /* ---------- Reveal on scroll ---------- */
  var reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && !reduceMotion) {
    var rio = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('is-visible'); rio.unobserve(en.target); }
      });
    }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' });
    reveals.forEach(function (el) { rio.observe(el); });
  } else reveals.forEach(function (el) { el.classList.add('is-visible'); });

  // Timeline progress line
  var timeline = document.querySelector('.timeline');
  function updateTimeline() {
    if (!timeline) return;
    var r = timeline.getBoundingClientRect();
    var p = clamp((window.innerHeight * 0.6 - r.top) / r.height, 0, 1);
    timeline.style.setProperty('--tl', p.toFixed(3));
  }

  /* ---------- Subtle pointer tilt / glow on cards (desktop only) ---------- */
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches && !reduceMotion) {
    document.querySelectorAll('.glow-card').forEach(function (card) {
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect();
        card.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
        card.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
      });
    });
  }

  /* ---------- Main scroll loop ---------- */
  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      updateScenes();
      updateNav();
      updateTimeline();
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });

  var lastW = window.innerWidth, lastH = window.innerHeight;
  window.addEventListener('resize', function () {
    // Ignore small height changes from mobile address-bar collapse.
    if (window.innerWidth === lastW && Math.abs(window.innerHeight - lastH) < 120) return;
    lastW = window.innerWidth; lastH = window.innerHeight;
    measure();
    scenes.forEach(function (s) { s.progress = -1; });
    onScroll();
  });
  window.addEventListener('load', function () { measure(); onScroll(); });

  measure();
  updateScenes();
  updateNav();

  /* ---------- Contact form ---------- */
  var form = document.getElementById('contact-form');
  if (form) {
    var status = document.getElementById('form-status');
    var rules = {
      name: function (v) { return v.trim().length >= 2 || 'Please enter your name.'; },
      email: function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) || 'Please enter a valid email address.'; },
      subject: function (v) { return v.trim().length >= 3 || 'Please add a short subject.'; },
      message: function (v) { return v.trim().length >= 10 || 'Your message should be at least 10 characters.'; }
    };
    function check(field) {
      var res = rules[field.name] ? rules[field.name](field.value) : true;
      var err = form.querySelector('[data-error-for="' + field.name + '"]');
      field.setAttribute('aria-invalid', res === true ? 'false' : 'true');
      if (err) err.textContent = res === true ? '' : res;
      return res === true;
    }
    Object.keys(rules).forEach(function (n) {
      var f = form.elements[n];
      f.addEventListener('blur', function () { check(f); });
      f.addEventListener('input', function () { if (f.getAttribute('aria-invalid') === 'true') check(f); });
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var ok = Object.keys(rules).map(function (n) { return check(form.elements[n]); }).every(Boolean);
      if (!ok) { status.textContent = 'Please fix the highlighted fields.'; status.className = 'form-status is-error'; return; }
      if (form.elements.website.value) return; // honeypot

      var data = {
        name: form.elements.name.value.trim(),
        email: form.elements.email.value.trim(),
        subject: form.elements.subject.value.trim(),
        message: form.elements.message.value.trim()
      };
      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true; btn.classList.add('is-loading');
      status.textContent = 'Sending…'; status.className = 'form-status';

      fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        status.textContent = 'Thank you, ' + data.name + '! Your message was sent. I will get back to you soon.';
        status.className = 'form-status is-success';
        form.reset();
      }).catch(function () {
        // No backend available (e.g. static hosting): fall back to the visitor's mail client.
        var body = encodeURIComponent(data.message + '\n\n— ' + data.name + ' (' + data.email + ')');
        window.location.href = 'mailto:dhanushgurusamy163@gmail.com?subject=' + encodeURIComponent(data.subject) + '&body=' + body;
        status.textContent = 'Opening your email app to send the message…';
        status.className = 'form-status is-success';
      }).then(function () { btn.disabled = false; btn.classList.remove('is-loading'); });
    });
  }

  /* ---------- Project details dialog ---------- */
  var dialog = document.getElementById('project-dialog');
  if (dialog && dialog.showModal) {
    var body = dialog.querySelector('.dialog-body');
    var opener = null;
    document.querySelectorAll('[data-details]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var tpl = document.getElementById(btn.dataset.details);
        if (!tpl) return;
        body.innerHTML = '';
        body.appendChild(tpl.content.cloneNode(true));
        var h = body.querySelector('h3'); if (h) h.id = 'dialog-title';
        opener = btn;
        dialog.showModal();
        body.scrollTop = 0;
        if (lenis) lenis.stop();
      });
    });
    dialog.querySelector('.dialog-close').addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('click', function (e) { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener('close', function () { if (lenis) lenis.start(); if (opener) opener.focus(); });
  } else {
    document.querySelectorAll('[data-details]').forEach(function (b) { b.hidden = true; });
  }

  var year = document.getElementById('year');
  if (year) year.textContent = new Date().getFullYear();
})();
