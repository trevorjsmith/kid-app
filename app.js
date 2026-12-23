// Plain ES5 on purpose: this runs on an old iPhone.
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function each(list, fn) { Array.prototype.forEach.call(list, fn); }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  // Friendliest first. Without this, the browser may pick a novelty voice.
  var VOICES = ['Ava', 'Zoe', 'Allison', 'Samantha', 'Susan', 'Google US English', 'Karen', 'Moira'];
  if (window.speechSynthesis) speechSynthesis.getVoices(); // starts loading the list
  function pickVoice() {
    var all = speechSynthesis.getVoices().filter(function (v) { return /^en/i.test(v.lang); });
    for (var i = 0; i < VOICES.length; i++) {
      var hits = all.filter(function (v) { return v.name.indexOf(VOICES[i]) === 0; });
      var good = hits.filter(function (v) { return /premium|enhanced/i.test(v.name + v.voiceURI); });
      if (hits.length) return good[0] || hits[0];
    }
    return null;
  }
  function say(text) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text);
    var v = pickVoice();
    u.lang = 'en-US'; u.rate = 0.95; u.pitch = 1.1;
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  function yay() {
    var y = $('yay');
    y.className = ''; void y.offsetWidth; y.className = 'on';
    setTimeout(function () { y.className = ''; }, 950);
  }

  // ---------- Navigation ----------
  var current = 'home', visit = 0;
  function show(id) {
    each(document.querySelectorAll('.screen'), function (s) { s.classList.remove('on'); });
    $(id).classList.add('on');
  }
  function go(name) {
    visit++;
    if (current === 'camera') stopCamera();
    current = name;
    if (name === 'letters' || name === 'numbers') { show('cards'); startCards(name); }
    else {
      show(name);
      if (name === 'home' && window.speechSynthesis) speechSynthesis.cancel();
      if (name === 'paint') sizeCanvas();
      if (name === 'camera') { startCamera(); drawStrip(); }
      if (name === 'match') { pairs = 3; deal(); }
    }
  }
  each(document.querySelectorAll('[data-go]'), function (b) {
    b.onclick = function () { go(b.getAttribute('data-go')); };
  });
  each(document.querySelectorAll('.back'), function (b) { b.onclick = function () { go('home'); }; });

  // ---------- Letters and numbers ----------
  var LETTERS = ('A Apple 🍎|B Bear 🐻|C Cat 🐱|D Dog 🐶|E Elephant 🐘|F Fish 🐟|G Grapes 🍇|H Horse 🐴|' +
    'I Ice-cream 🍦|J Jeans 👖|K Key 🔑|L Lion 🦁|M Monkey 🐵|N Nose 👃|O Octopus 🐙|P Pig 🐷|Q Queen 👸|' +
    'R Rabbit 🐰|S Star ⭐|T Turtle 🐢|U Umbrella ☔|V Violin 🎻|W Whale 🐳|X Box 📦|Y Yellow 💛|Z Zebra 🦓')
    .split('|').map(function (s) {
      var p = s.split(' '), w = p[1].replace('-', ' ');
      return { key: p[0], word: w, pic: p[2], say: p[0] === 'X' ? 'X. Box ends with X.' : p[0] + '. ' + p[0] + ' is for ' + w + '.' };
    });
  var NAMES = 'one two three four five six seven eight nine ten'.split(' ');
  var THINGS = '🍎 🐶 🐟 ⭐ 🚗 🐱 🎈 🐢 🍓 🐝'.split(' ');
  var NUMBERS = NAMES.map(function (n, i) {
    return { key: String(i + 1), word: n, pic: new Array(i + 2).join(THINGS[i] + ' '), many: true, say: NAMES.slice(0, i + 1).join(', ') + '!' };
  });
  var deck = LETTERS, at = 0, quizzing = false, answer = null;

  function startCards(name) {
    deck = name === 'letters' ? LETTERS : NUMBERS;
    at = 0; setQuiz(false);
  }
  function setQuiz(on) {
    quizzing = on;
    $('cards').classList.toggle('quizzing', on);
    $('mode').textContent = on ? '🃏' : '🔍';
    if (on) newQuestion(); else drawCard();
  }
  function div(cls, text) {
    var d = document.createElement('div'); d.className = cls; d.textContent = text; return d;
  }
  function drawCard() {
    var c = deck[at], el = $('card');
    el.innerHTML = '';
    el.appendChild(div('big', deck === LETTERS ? c.key + c.key.toLowerCase() : c.key));
    el.appendChild(div('pic' + (c.many ? ' many' : ''), c.pic));
    el.appendChild(div('word', c.word));
    say(c.say);
  }
  function move(d) { at = (at + d + deck.length) % deck.length; drawCard(); }
  $('card').onclick = function () { say(deck[at].say); };
  $('next').onclick = function () { move(1); };
  $('prev').onclick = function () { move(-1); };
  $('mode').onclick = function () { setQuiz(!quizzing); };

  function ask() { say('Find the ' + (deck === LETTERS ? 'letter ' : 'number ') + answer.key + '.'); }
  $('ask').onclick = function () { ask(); };
  function newQuestion() {
    var last = answer, three = shuffle(deck.filter(function (c) { return c !== last; })).slice(0, 3);
    var box = $('choices'), solved = false;
    answer = three[Math.floor(Math.random() * 3)];
    box.innerHTML = '';
    three.forEach(function (c) {
      var b = document.createElement('button');
      b.textContent = c.key;
      b.onclick = function () {
        if (solved) return;
        if (c !== answer) { b.className = 'no'; ask(); return; }
        solved = true; b.className = 'yes';
        say('Yes! ' + c.key + '!'); yay();
        var v = visit;
        setTimeout(function () { if (v === visit && quizzing) newQuestion(); }, 1800);
      };
      box.appendChild(b);
    });
    ask();
  }

  // ---------- Painting ----------
  var canvas = $('canvas'), ctx = canvas.getContext('2d'), color = '#e4572e', last = {};
  ['#e4572e', '#f2b632', '#2a9d73', '#2878bd', '#8a56b8', '#ff7bac', '#2b2d42'].forEach(function (c, i) {
    var b = document.createElement('button');
    b.style.background = c; b.setAttribute('aria-label', 'Color ' + (i + 1));
    if (!i) b.className = 'on';
    b.onclick = function () {
      color = c;
      each($('colors').children, function (x) { x.className = ''; });
      b.className = 'on';
    };
    $('colors').appendChild(b);
  });
  function sizeCanvas() {
    var r = $('paper').getBoundingClientRect(), s = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.round(r.width * s), h = Math.round(r.height * s);
    if (!w || !h || (canvas.width === w && canvas.height === h)) return;
    var old = document.createElement('canvas');
    old.width = canvas.width; old.height = canvas.height;
    old.getContext('2d').drawImage(canvas, 0, 0);
    canvas.width = w; canvas.height = h;
    ctx.drawImage(old, 0, 0);
    ctx.scale(s, s); ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = 16;
  }
  function stroke(id, x, y) {
    var r = canvas.getBoundingClientRect(), p = { x: x - r.left, y: y - r.top }, from = last[id] || p;
    ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(from.x, from.y);
    ctx.lineTo(p.x + 0.01, p.y); ctx.stroke(); last[id] = p;
  }
  function touchPaint(e) {
    e.preventDefault();
    each(e.changedTouches, function (t) { stroke(t.identifier, t.clientX, t.clientY); });
  }
  function touchDone(e) { each(e.changedTouches, function (t) { delete last[t.identifier]; }); }
  canvas.addEventListener('touchstart', touchPaint, { passive: false });
  canvas.addEventListener('touchmove', touchPaint, { passive: false });
  canvas.addEventListener('touchend', touchDone);
  canvas.addEventListener('touchcancel', touchDone);
  var mouse = false;
  canvas.addEventListener('mousedown', function (e) { mouse = true; stroke('m', e.clientX, e.clientY); });
  window.addEventListener('mousemove', function (e) { if (mouse) stroke('m', e.clientX, e.clientY); });
  window.addEventListener('mouseup', function () { mouse = false; delete last.m; });
  $('clear').onclick = function () { ctx.clearRect(0, 0, canvas.width, canvas.height); };
  window.addEventListener('resize', function () {
    if (current === 'paint') setTimeout(sizeCanvas, 100);
  });

  // ---------- Camera (photos stay on this phone, inside the app) ----------
  var MAX_PHOTOS = 40, video = $('video'), stream = null, facing = 'environment', camTry = 0, db = null, photos = [];
  function stopCamera() {
    camTry++;
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null; video.srcObject = null; $('photo').style.display = 'none';
  }
  function startCamera() {
    stopCamera();
    var mine = camTry;
    // Without live camera support, the shutter opens the normal iPhone camera.
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false }).then(function (s) {
      if (mine !== camTry) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = s; video.srcObject = s;
      video.className = facing === 'user' ? 'mirror' : '';
      var p = video.play(); if (p) p.catch(function () {});
    }).catch(function () {});
  }
  function keep(src, w, h, mirror) {
    var k = Math.min(1, 1000 / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    var g = c.getContext('2d');
    if (mirror) { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(src, 0, 0, c.width, c.height);
    var data = c.toDataURL('image/jpeg', 0.8);
    photos.unshift(data); photos = photos.slice(0, MAX_PHOTOS);
    save(); drawStrip(); view(data);
  }
  function view(data) {
    var v = visit, img = $('photo');
    img.src = data; img.style.display = 'block';
    clearTimeout(view.t);
    view.t = setTimeout(function () { if (v === visit) img.style.display = 'none'; }, 2500);
  }
  $('photo').onclick = function () { this.style.display = 'none'; };
  function drawStrip() {
    $('strip').innerHTML = '';
    photos.forEach(function (d) {
      var i = document.createElement('img'); i.src = d; i.alt = 'Photo';
      i.onclick = function () { view(d); };
      $('strip').appendChild(i);
    });
  }
  $('snap').onclick = function () {
    if (stream && video.videoWidth) keep(video, video.videoWidth, video.videoHeight, facing === 'user');
    else $('file').click();
  };
  $('flip').onclick = function () { facing = facing === 'user' ? 'environment' : 'user'; startCamera(); };
  $('file').onchange = function () {
    var f = this.files[0]; this.value = '';
    if (!f) return;
    var url = URL.createObjectURL(f), i = new Image();
    i.onload = function () { keep(i, i.naturalWidth, i.naturalHeight, false); URL.revokeObjectURL(url); };
    i.src = url;
  };
  function save() {
    if (!db) return;
    try { db.transaction('kv', 'readwrite').objectStore('kv').put(photos, 'photos'); } catch (e) {}
  }
  try {
    var open = indexedDB.open('kid-app', 1);
    open.onupgradeneeded = function () { open.result.createObjectStore('kv'); };
    open.onsuccess = function () {
      db = open.result;
      var get = db.transaction('kv').objectStore('kv').get('photos');
      get.onsuccess = function () {
        var fresh = photos.length;
        photos = photos.concat(get.result || []).slice(0, MAX_PHOTOS);
        if (fresh) save();
        if (current === 'camera') drawStrip();
      };
    };
  } catch (e) {}
  document.addEventListener('visibilitychange', function () {
    if (current !== 'camera') return;
    if (document.hidden) stopCamera(); else startCamera();
  });

  // ---------- Matching ----------
  var PICS = '🐶 🐱 🐻 🐷 🐸 🐵 🚗 🚂 🍎 🍌 ⭐ 🎈'.split(' '), pairs = 3, open1 = null, busy = false, found = 0;
  function deal() {
    var set = shuffle(PICS).slice(0, pairs), all = shuffle(set.concat(set)), board = $('board');
    var wide = window.innerWidth > window.innerHeight, cols = wide ? pairs : (pairs === 6 ? 3 : 2), rows = all.length / cols;
    open1 = null; busy = false; found = 0; board.innerHTML = '';
    all.forEach(function (pic) {
      var b = document.createElement('button');
      b.style.width = 'calc(' + 100 / cols + '% - 10px)';
      b.style.height = 'calc(' + 100 / rows + '% - 10px)';
      b.setAttribute('aria-label', 'Card');
      b.onclick = function () { flip(b, pic); };
      board.appendChild(b);
    });
  }
  function flip(b, pic) {
    if (busy || b.className) return;
    b.className = 'up'; b.textContent = pic;
    if (!open1) { open1 = { b: b, pic: pic }; return; }
    var a = open1, v = visit; open1 = null;
    if (a.pic === pic) {
      a.b.className = b.className = 'done';
      if (++found < pairs) { say('Match!'); return; }
      say('You did it!'); yay(); busy = true;
      setTimeout(function () {
        if (v !== visit) return;
        pairs = pairs === 3 ? 4 : 6; deal();
      }, 2000);
    } else {
      busy = true;
      setTimeout(function () {
        if (v !== visit) return;
        a.b.className = b.className = ''; a.b.textContent = b.textContent = ''; busy = false;
      }, 1100);
    }
  }

  // ---------- Feel like an app ----------
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
