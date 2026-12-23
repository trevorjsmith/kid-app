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

  // ---------- Sound: made-up effects plus the grown-up's own recordings ----------
  var Ctx = window.AudioContext || window.webkitAudioContext, audio = null, clips = {}, voices = [];
  function wake() {
    if (!Ctx) return;
    if (!audio) audio = new Ctx();
    if (audio.state !== 'running' && audio.resume) { var p = audio.resume(); if (p && p.catch) p.catch(function () {}); }
  }
  var primed = false;
  function firstTap() {
    wake();
    if (primed || !window.speechSynthesis) return;
    primed = true; // iOS only allows speech that first starts from a tap
    var u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u);
  }
  ['touchend', 'click'].forEach(function (n) { document.addEventListener(n, firstTap, true); });
  function tone(from, to, secs, type, wait, vol) {
    if (!audio) return;
    var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + (wait || 0);
    o.type = type || 'sine';
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + secs);
    g.gain.setValueAtTime(vol || 0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + secs);
    o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + secs);
  }
  var sfx = {
    squeak: function (n) { tone(320 + n * 40, 520 + n * 40, 0.16, 'triangle'); },
    pop: function () { tone(300, 900, 0.12); },
    nope: function () { tone(220, 140, 0.25, 'triangle'); },
    chomp: function () { for (var i = 0; i < 3; i++) tone(260, 90, 0.09, 'square', i * 0.13, 0.08); },
    burp: function () { for (var i = 0; i < 9; i++) tone(125 - i * 4, 80 - i * 3, 0.09, 'sawtooth', i * 0.07, 0.16); },
    ding: function () { tone(660, 660, 0.2); tone(880, 880, 0.35, 'sine', 0.12); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, f, 0.3, 'triangle', i * 0.12); }); }
  };

  // The built-in voice: voice.mp3 holds every clip, and voice.js says where each one is.
  // The phone's own voice is only a backup, and for names nobody has recorded.
  var PACK = window.VOICE || {}, pack = null, packState = 'loading';
  if (navigator.audioSession) { try { navigator.audioSession.type = 'playback'; } catch (e) {} } // ignore the silent switch (iOS 17+)
  (function () {
    function failed() { packState = 'failed'; }
    var Off = window.OfflineAudioContext || window.webkitOfflineAudioContext, x = new XMLHttpRequest(), dec;
    if (!Off) { failed(); return; }
    try { dec = new Off(1, 1, 24000); } catch (e) { dec = new Off(1, 1, 44100); } // older iOS needs 44100
    x.open('GET', 'voice.mp3'); x.responseType = 'arraybuffer'; x.onerror = failed;
    x.onload = function () {
      if (x.status !== 200) { failed(); return; }
      var p = dec.decodeAudioData(x.response, function (b) { pack = b; packState = 'ready'; }, failed);
      if (p && p.catch) p.catch(failed);
    };
    x.send();
  })();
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
  var PHRASES = { yum: 'Yum! All done!', done: 'You did it!' };
  function wordsFor(id) {
    var p = id.split(':');
    if (p[0] === 'card') return p[1] === 'X' ? 'Box ends with x' : p[1].toLowerCase() + ' is for ' + p[2];
    if (p[0] === 'key') return { 0: 'zero', '*': 'star', '#': 'pound' }[p[1]];
    if (p[0] === 'ask') return 'I want ' + p[1] + ' ' + p[2] + '!';
    if (p[0] === 'num') return NUMS[p[1] - 1];
    if (p[0] === 'letter') return p[1].toLowerCase(); // iOS reads a lone "A" as "capital A"
    if (p[0] === 'word') return p[1].toLowerCase();
    return PHRASES[id] || p.slice(1).join(':');
  }
  var talk = 0, speaking = null;
  function hush() {
    talk++;
    voices.forEach(function (v) { try { v.stop(); } catch (e) {} }); voices = [];
    if (window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
  }
  // Says one thing, using a recording if there is one, then calls next.
  function sayOne(id, next, tries) {
    var over = false, timer, c = id.indexOf('name:') === 0 && clips[id], at = PACK[id];
    function end() { if (!over) { over = true; clearTimeout(timer); next(); } }
    if (c && audio) {
      try {
        var b = audio.createBuffer(1, c.pcm.length, c.rate), d = b.getChannelData(0), n = audio.createBufferSource();
        for (var i = 0; i < d.length; i++) d[i] = c.pcm[i] / 32768;
        n.buffer = b; n.connect(audio.destination); n.start(0); voices.push(n);
        timer = setTimeout(end, b.duration * 1000 + 60); return;
      } catch (e) {}
    }
    if (at && audio && packState === 'loading' && (tries || 0) < 40) { // still opening: wait up to 4 seconds
      var me = talk;
      setTimeout(function () { if (me === talk) sayOne(id, next, (tries || 0) + 1); }, 100); return;
    }
    if (at && audio && pack) {
      var a = audio.createBufferSource();
      a.buffer = pack; a.connect(audio.destination);
      a.start(0, Math.max(0, at[0] - 0.02), at[1] + 0.1); // the clips have 0.3s of silence between them
      voices.push(a); timer = setTimeout(end, at[1] * 1000 + 80); return;
    }
    if (!window.speechSynthesis) { timer = setTimeout(end, 400); return; }
    var text = wordsFor(id), u = new SpeechSynthesisUtterance(text), v = pickVoice();
    u.lang = 'en-US'; u.rate = 0.9; u.pitch = 1.1; if (v) u.voice = v;
    u.onend = u.onerror = end;
    speaking = u; // keeps Safari from dropping it before onend fires
    timer = setTimeout(end, 1500 + text.length * 130); // in case onend never comes
    speechSynthesis.speak(u);
  }
  // Says things in order, then calls done. Anything said later cancels it.
  function say(ids, wait, done) {
    hush();
    var me = talk, i = 0;
    function next() {
      if (me !== talk) return;
      if (i < ids.length) sayOne(ids[i++], next); else if (done) done();
    }
    if (wait) setTimeout(next, wait * 1000); else next();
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
    if (current === 'studio') closeStudio();
    if (current === 'music') stopBeat();
    current = name;
    hush(); show(name);
    if (name === 'cards') drawCard();
    if (name === 'phone') hangUp();
    if (name === 'messages') drawDraft();
    if (name === 'letters') startLetters();
    if (name === 'numbers') { wins = 0; hungry(); }
    if (name === 'paint') { $('paint').classList.remove('choosing'); sizeCanvas(); }
    if (name === 'camera') { startCamera(); drawStrip(); }
    if (name === 'music' && audio) out(); // ready before the first note
    if (name === 'match') deal();
    if (name === 'studio') openStudio();
  }
  each(document.querySelectorAll('[data-go]'), function (b) {
    b.onclick = function () { go(b.getAttribute('data-go')); };
  });
  each(document.querySelectorAll('.back'), function (b) { b.onclick = function () { go('home'); }; });

  // ---------- Dragging ----------
  function el(cls, text) {
    var d = document.createElement('div'); d.className = cls; if (text) d.textContent = text; return d;
  }
  function place(e, x, y) { e.x = x; e.y = y; e.style.transform = 'translate(' + x + 'px,' + y + 'px)'; }
  function glide(e, x, y) { e.classList.add('glide'); place(e, x, y); }
  function draggable(e, on) {
    var id = null, dx, dy;
    function begin(i, x, y) {
      if (e.locked || id !== null) return;
      id = i; dx = e.x - x; dy = e.y - y;
      e.classList.remove('glide'); e.classList.add('held'); on.start();
    }
    function to(x, y) { place(e, x + dx, y + dy); if (on.move) on.move(); }
    function end() { id = null; e.classList.remove('held'); if (e.parentNode) on.end(); }
    function mine(ev, fn) { each(ev.changedTouches, function (t) { if (t.identifier === id) fn(t); }); }
    e.addEventListener('touchstart', function (ev) {
      ev.preventDefault(); wake();
      var t = ev.changedTouches[0]; begin(t.identifier, t.clientX, t.clientY);
    }, { passive: false });
    e.addEventListener('touchmove', function (ev) { ev.preventDefault(); mine(ev, function (t) { to(t.clientX, t.clientY); }); }, { passive: false });
    e.addEventListener('touchend', function (ev) { mine(ev, end); });
    e.addEventListener('touchcancel', function (ev) { mine(ev, end); });
    e.addEventListener('mousedown', function (ev) {
      begin('m', ev.clientX, ev.clientY);
      if (id !== 'm') return;
      function mv(m) { to(m.clientX, m.clientY); }
      function up() { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); end(); }
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    });
  }
  // Runs later, unless the child has moved on to another round or screen.
  var round = 0;
  function later(fn, ms) {
    var v = visit, r = round;
    setTimeout(function () { if (v === visit && r === round) fn(); }, ms);
  }
  function replay(e, cls) { e.classList.remove(cls); void e.offsetWidth; e.classList.add(cls); }

  // Reacts on touch-down, so fast little fingers never miss.
  function press(b, fn) {
    b.addEventListener('touchstart', function (e) { e.preventDefault(); wake(); b.classList.add('down'); fn(); }, { passive: false });
    ['touchend', 'touchcancel'].forEach(function (n) { b.addEventListener(n, function () { b.classList.remove('down'); }); });
    b.addEventListener('mousedown', function () { wake(); fn(); });
  }
  function key(cls, text, small, fn) {
    var b = document.createElement('button'), s = document.createElement('span');
    b.className = cls; s.textContent = text;
    if (small !== null) { var m = document.createElement('small'); m.textContent = small; s.appendChild(m); }
    b.appendChild(s); press(b, fn); return b;
  }

  // ---------- Flashcards ----------
  var ABC = ('A Apple 🍎|B Bear 🐻|C Cat 🐱|D Dog 🐶|E Elephant 🐘|F Fish 🐟|G Grapes 🍇|H Horse 🐴|I Ice-cream 🍦|J Jeans 👖|' +
    'K Key 🔑|L Lion 🦁|M Monkey 🐵|N Nose 👃|O Octopus 🐙|P Pig 🐷|Q Queen 👸|R Rabbit 🐰|S Star ⭐|T Turtle 🐢|' +
    'U Umbrella ☔|V Violin 🎻|W Whale 🐳|X Box 📦|Y Yellow 💛|Z Zebra 🦓').split('|').map(function (t) {
    var p = t.split(' '); return { big: p[0], pic: p[2], word: p[1].replace('-', ' '), say: ['card:' + p[0] + ':' + p[1].replace('-', ' ')] };
  });
  var COUNT = '🍎 🐶 🐟 ⭐ 🚗 🐱 🎈 🐢 🍓 🐝'.split(' ').map(function (t, i) {
    return { big: String(i + 1), pic: new Array(i + 2).join(t + ' '), word: 'one two three four five six seven eight nine ten'.split(' ')[i], say: ['num:' + (i + 1)], many: true };
  });
  var deck = ABC, order = ABC, mixed = false, cardAt = 0;
  function drawCard() {
    var k = order[cardAt], b = $('card');
    b.innerHTML = '';
    b.appendChild(el('big', k.big)); b.appendChild(el('pic' + (k.many ? ' many' : ''), k.pic)); b.appendChild(el('word', k.word));
    each($('deck').children, function (x, i) { x.className = (i === 0) === (deck === ABC) ? 'on' : ''; });
    $('mix').classList.toggle('on', mixed);
  }
  // Mixes the cards, or puts them back in order. "first" is a card that should not come up first.
  function arrange(first) {
    order = mixed ? shuffle(deck) : deck;
    if (mixed && order[0] === first) order.push(order.shift());
  }
  function turn(d) {
    var was = order[cardAt];
    hush(); cardAt += d;
    if (cardAt >= order.length) { cardAt = 0; arrange(was); } // a new mix each time through
    if (cardAt < 0) cardAt = order.length - 1;
    drawCard(); sfx.pop();
  }
  $('next').onclick = function () { turn(1); };
  $('prev').onclick = function () { turn(-1); };
  $('mix').onclick = function () {
    var was = order[cardAt];
    mixed = !mixed; hush(); arrange(was); cardAt = mixed ? 0 : deck.indexOf(was); drawCard(); sfx.pop();
  };
  $('deck').onclick = function () { deck = deck === ABC ? COUNT : ABC; cardAt = 0; hush(); arrange(); drawCard(); sfx.pop(); };
  $('card').onclick = function () { replay($('card'), 'hop'); say(order[cardAt].say); };

  // ---------- Pretend phone (only makes sounds: it cannot call anyone) ----------
  var dialed = '';
  function drawDialed() { $('dialed').textContent = dialed.slice(-14); }
  ('1 |2 ABC|3 DEF|4 GHI|5 JKL|6 MNO|7 PQRS|8 TUV|9 WXYZ|* |0 +|# ').split('|').forEach(function (t, i) {
    var p = t.split(' '), low = [697, 770, 852, 941][Math.floor(i / 3)], high = [1209, 1336, 1477][i % 3];
    $('pad').appendChild(key('', p[0], p[1], function () {
      dialed = (dialed + p[0]).slice(-30); drawDialed();
      tone(low, low, 0.22, 'sine', 0, 0.12); tone(high, high, 0.22, 'sine', 0, 0.12);
      say([(/[1-9]/.test(p[0]) ? 'num:' : 'key:') + p[0]], 0.15);
    }));
  });
  press($('undial'), function () { dialed = dialed.slice(0, -1); drawDialed(); });
  $('call').onclick = function () {
    round++; hush();
    $('phone').classList.add('incall'); $('who').textContent = dialed.slice(-14); $('timer').textContent = 'calling…';
    function ring() { tone(440, 430, 1, 'sine', 0, 0.12); tone(480, 470, 1, 'sine', 0, 0.12); }
    ring(); later(ring, 2000);
    later(function () { sfx.ding(); tick(0); }, 4000);
  };
  function tick(n) {
    $('timer').textContent = Math.floor(n / 60) + ':' + ('0' + n % 60).slice(-2);
    later(function () { tick(n + 1); }, 1000);
  }
  function hangUp() { round++; hush(); $('phone').classList.remove('incall'); dialed = ''; drawDialed(); }
  $('hangup').onclick = function () { hangUp(); tone(480, 300, 0.25); };

  // ---------- Pretend messages (nothing is sent or saved) ----------
  var draft = '', emoji = false;
  function drawDraft() { $('draft').textContent = draft; $('draft').scrollTop = 9999; $('thread').scrollTop = $('thread').scrollHeight; }
  function type(t) {
    if (draft.length < 120) draft += t;
    drawDraft(); tone(1100, 700, 0.04, 'square', 0, 0.04);
  }
  function drawKeys() {
    var rows = emoji ? ['😀 😂 😍 😎 😜 😱 😴', '🐶 🐱 🐰 🦄 🐸 🐵 🐝', '❤️ ⭐ 🌈 🎈 🎂 🍦 💩'] : ['Q W E R T Y U I O P', 'A S D F G H J K L', 'Z X C V B N M'];
    $('keys').innerHTML = '';
    rows.forEach(function (r, i) {
      var d = el('');
      r.split(' ').forEach(function (k) { d.appendChild(key(emoji ? 'w' : '', k, null, function () { type(k); })); });
      if (i === 2 && !emoji) d.appendChild(key('w', '⌫', null, erase));
      $('keys').appendChild(d);
    });
    var last = el('');
    last.appendChild(key('w', emoji ? 'ABC' : '😀', null, function () { emoji = !emoji; setTimeout(drawKeys, 0); }));
    last.appendChild(key('sp', ' ', null, function () { type(' '); }));
    if (emoji) last.appendChild(key('w', '⌫', null, erase));
    $('keys').appendChild(last);
  }
  function erase() {
    // Emoji can be several characters long, so remove a whole one.
    draft = draft.replace(/(?:[\uD800-\uDBFF][\uDC00-\uDFFF]|[\s\S])\uFE0F?$/, ''); drawDraft();
  }
  press($('send'), function () {
    if (!draft.trim()) return;
    var t = $('thread');
    t.appendChild(el('', draft)); if (t.children.length > 50) t.removeChild(t.firstChild);
    t.scrollTop = t.scrollHeight; draft = ''; drawDraft(); tone(500, 1200, 0.18);
  });
  $('wipe').onclick = function () { $('thread').innerHTML = ''; draft = ''; drawDraft(); };
  drawKeys();

  // ---------- Letter monsters ----------
  var WORDS = ('CAT 🐈|DOG 🐕|PIG 🐖|COW 🐄|BUS 🚌|BEE 🐝|SUN 🌞|FISH 🐟|FROG 🐸|DUCK 🦆|' +
    'FOX 🦊|VAN 🚐|JET ✈️|KEY 🔑|HAT 🎩|EGG 🥚|ZOO 🦁🦒|MOON 🌙|LION 🦁|QUEEN 👸').split('|').map(function (w) {
    var p = w.split(' '); return { text: p[0], pic: p[1], clip: 'word:' + p[0] };
  });
  var HUES = ['#e4572e', '#2878bd', '#2a9d73', '#8a56b8', '#d6881a', '#d9488a'];
  var childName = '', words = [], wordAt = 0;
  function kids() {
    return childName.split(/,|&|\n/).map(function (k) { return k.trim(); }).filter(Boolean);
  }
  function startLetters() {
    words = shuffle(WORDS); wordAt = 0;
    words = kids().map(function (k) {
      return { text: k.toUpperCase().replace(/[\s'’.-]/g, '').slice(0, 10), pic: '🥳', clip: 'name:' + k };
    }).filter(function (w) { return w.text; }).concat(words);
    spell();
  }
  function letterMonster(ch, s, h, hue) {
    var e = el('drag'), m = el('lm'), eyes = el('eyes'), c = el('ch', ch), i, k, leg;
    e.style.width = s + 'px'; e.style.height = h + 'px'; m.style.color = hue;
    for (i = 0; i < 2; i++) {
      k = el('eye'); k.style.width = k.style.height = s * 0.3 + 'px'; eyes.appendChild(k);
      leg = el('leg' + (i ? ' b' : ''));
      leg.style.cssText = 'background:' + hue + ';width:' + s * 0.08 + 'px;height:' + s * 0.24 + 'px;left:' + (i ? 60 : 32) + '%';
      m.appendChild(leg);
    }
    c.style.cssText = 'top:' + s * 0.2 + 'px;font-size:' + s + 'px;line-height:' + s + 'px';
    m.appendChild(eyes); m.appendChild(c); e.appendChild(m);
    return e;
  }
  function spell() {
    round++;
    var w = words[wordAt], chars = w.text.split(''), n = chars.length, box = $('yard');
    box.innerHTML = ''; $('hint').textContent = w.pic;
    var W = box.clientWidth, H = box.clientHeight, s = Math.floor(Math.min(100, W / n, H / 4.2)), h = s * 1.35;
    var x0 = (W - s * n) / 2, y0 = (H - h) / 2, left = n, team = [];
    var slots = chars.map(function (ch, i) {
      var d = el('slot', ch);
      d.style.cssText = 'left:' + (x0 + i * s) + 'px;top:' + (y0 + s * 0.2) + 'px;width:' + s + 'px;font-size:' + s + 'px;line-height:' + s + 'px';
      box.appendChild(d); return { ch: ch, x: x0 + i * s, y: y0, full: false };
    });
    say([w.clip]);
    var topN = Math.ceil(n / 2);
    shuffle(chars).forEach(function (ch, i) {
      var top = i < topN, inRow = top ? topN : n - topN, col = top ? i : i - topN;
      var cell = W / inRow, x = col * cell + (cell - s) / 2, room = Math.max(0, y0 - h);
      var y = (top ? 0 : y0 + h) + Math.random() * room;
      var e = letterMonster(ch, s, h, HUES[i % HUES.length]);
      place(e, x, y); box.appendChild(e);
      draggable(e, {
        start: function () { sfx.squeak(i); },
        end: function () {
          var best = null, far = Math.max(s, 60);
          slots.forEach(function (k) {
            var d = Math.sqrt(Math.pow(k.x - e.x, 2) + Math.pow(k.y - e.y, 2));
            if (!k.full && k.ch === ch && d < far) { far = d; best = k; }
          });
          if (!best) { glide(e, x, y); return; }
          best.full = true; e.locked = true; glide(e, best.x, best.y); sfx.pop();
          team[slots.indexOf(best)] = e;
          say(['letter:' + ch], 0, --left ? null : function () { later(function () { celebrate(w, team); }, 350); });
        }
      });
    });
  }
  function celebrate(w, team) {
    var i = 0;
    (function hop() {
      if (i < team.length) {
        replay(team[i], 'jump');
        say(['letter:' + w.text[i++]], 0, function () { later(hop, 120); }); return;
      }
      team.forEach(function (e) { replay(e, 'jump'); });
      $('yard').appendChild(el('runner', w.pic));
      say([w.clip], 0, function () { sfx.win(); later(nextWord, 2400); });
    })();
  }
  function nextWord() { hush(); wordAt = (wordAt + 1) % words.length; spell(); }
  $('skip').onclick = nextWord;

  // ---------- Feed the monster ----------
  var NUMS = 'one two three four five six seven eight nine ten'.split(' ');
  var FOODS = 'apples 🍎|bananas 🍌|strawberries 🍓|cookies 🍪|carrots 🥕'.split('|').map(function (f) {
    var p = f.split(' '); return { word: p[0], pic: p[1] };
  });
  var wins = 0, request = null;
  function hungry() {
    round++;
    var max = wins < 3 ? 3 : wins < 6 ? 5 : 7, n = 2 + Math.floor(Math.random() * (max - 1));
    var pick = shuffle(FOODS), good = pick[0], bad = pick[1], ate = 0, box = $('den'), want = $('want'), i;
    want.innerHTML = '';
    var num = document.createElement('b'), row = document.createElement('span'); num.textContent = n;
    row.textContent = good.pic;
    want.appendChild(num); want.appendChild(row);
    box.innerHTML = '';
    var mon = el(''); mon.id = 'mon'; mon.style.background = HUES[(wins + 3) % HUES.length];
    mon.appendChild(el('eye')); mon.appendChild(el('eye')); mon.appendChild(el('mouth')); box.appendChild(mon);
    mon.onclick = function () { if (request) say(request); };

    var W = box.clientWidth, H = box.clientHeight, wide = W > H, items = [];
    var tx = wide ? W * 0.5 : 0, ty = wide ? 0 : H * 0.56, tw = W - tx, th = H - ty;
    for (i = 0; i < n + 1; i++) items.push(good);
    items.push(bad, bad); items = shuffle(items);
    var cols = Math.max(2, Math.ceil(Math.sqrt(items.length * tw / th))), rows = Math.ceil(items.length / cols);
    var size = Math.min(tw / cols, th / rows, 92);
    items.forEach(function (f, i) {
      var e = el('drag food', f.pic), x = tx + (i % cols + 0.5) * tw / cols - size / 2, y = ty + (Math.floor(i / cols) + 0.5) * th / rows - size / 2;
      e.style.cssText = 'width:' + size + 'px;height:' + size + 'px;font-size:' + size * 0.74 + 'px;line-height:' + size + 'px';
      place(e, x, y); box.appendChild(e);
      function near() {
        var cx = e.x + size / 2, cy = e.y + size / 2;
        return cx > mon.offsetLeft - 15 && cx < mon.offsetLeft + mon.offsetWidth + 15 && cy > mon.offsetTop - 15 && cy < mon.offsetTop + mon.offsetHeight + 15;
      }
      function offer() {
        mon.classList.remove('open');
        if (ate >= n) { glide(e, x, y); return; }
        if (f !== good) { glide(e, x, y); replay(mon, 'no'); sfx.nope(); return; }
        box.removeChild(e); ate++;
        replay(mon, 'chomp'); sfx.chomp();
        if (ate < n) { say(['num:' + ate], 0.3); return; }
        request = null; // no repeating the order once it is full
        each(box.querySelectorAll('.food'), function (o) { o.locked = true; });
        say(['num:' + ate], 0.3, function () {
          later(function () {
            mon.classList.remove('chomp'); replay(mon, 'burp'); sfx.burp();
            say(['yum'], 0.8, function () { wins++; sfx.win(); later(hungry, 1300); });
          }, 300);
        });
      }
      var fromX, fromY;
      draggable(e, {
        start: function () { fromX = e.x; fromY = e.y; sfx.pop(); },
        move: function () { mon.classList.toggle('open', near() && ate < n); },
        end: function () {
          if (Math.abs(e.x - fromX) < 12 && Math.abs(e.y - fromY) < 12) { // a press: it flies to the mouth by itself
            if (ate >= n) { glide(e, x, y); return; }
            e.locked = true; mon.classList.add('open');
            glide(e, mon.offsetLeft + (mon.offsetWidth - size) / 2, mon.offsetTop + mon.offsetHeight * 0.65 - size / 2);
            later(function () { e.locked = false; offer(); }, 320);
          } else if (near()) offer();
          else { mon.classList.remove('open'); glide(e, x, y); }
        }
      });
    });
    request = ['ask:' + n + ':' + good.word];
    say(request);
  }
  $('want').onclick = function () { if (request) say(request); };
  window.addEventListener('resize', function () {
    if (current === 'letters') later(spell, 150);
    if (current === 'numbers') later(hungry, 150);
  });

  // ---------- Grown-ups: record your own voice (stays on this phone) ----------
  var hold = null, script = [], line = 0, mic = null, rec = null, asking = false;
  // The secret way in: hold the first and last icons together for 3 seconds.
  var opened = false;
  function shownTiles() { return Array.prototype.filter.call(document.querySelectorAll('.tile'), function (t) { return !t.hidden; }); }
  function watchHold(e) {
    if (opened) { // lifting the fingers must not also press something
      if (e.cancelable) e.preventDefault();
      if (!e.touches.length) opened = false;
      return;
    }
    var tiles = shownTiles(), need = [tiles[0], tiles[tiles.length - 1]];
    var held = Array.prototype.map.call(e.touches, function (t) {
      var x = t.target;
      while (x && !(x.classList && x.classList.contains('tile'))) x = x.parentNode;
      return x;
    });
    var ready = need.every(function (t) { return held.indexOf(t) >= 0; });
    if (!ready) { clearTimeout(hold); hold = null; return; }
    if (!hold) hold = setTimeout(function () { hold = null; opened = true; wake(); go('studio'); }, 3000);
  }
  ['touchstart', 'touchend', 'touchcancel'].forEach(function (n) { $('home').addEventListener(n, watchHold, { passive: false }); });

  // Turning apps on and off
  var APPS = { cards: '🔤 Flashcards', letters: '👀 Letter Monsters', numbers: '🍎 Feed the Monster', match: '🐶 Matching',
    paint: '🎨 Painting', camera: '📷 Camera', phone: '📞 Phone', messages: '💬 Messages', music: '🎵 Music' };
  var off = [];
  try { off = JSON.parse(localStorage.getItem('off')) || []; } catch (e) {}
  var appOrder = [];
  try { appOrder = JSON.parse(localStorage.getItem('order')) || []; } catch (e) {}
  appOrder = appOrder.filter(function (a) { return APPS[a]; });
  Object.keys(APPS).forEach(function (a) { if (appOrder.indexOf(a) < 0) appOrder.push(a); }); // apps added later go last
  function arrangeHome() {
    appOrder.forEach(function (a) { $('home').appendChild(document.querySelector('[data-go=' + a + ']')); });
    drawHome();
  }
  // Shares the screen among however many apps are on.
  function drawHome() {
    each(document.querySelectorAll('.tile'), function (t) {
      t.hidden = off.indexOf(t.getAttribute('data-go')) >= 0; t.style.display = t.hidden ? 'none' : '';
    });
    var tiles = shownTiles(), n = tiles.length, wide = window.innerWidth > window.innerHeight;
    var cols = wide ? (n < 4 ? n : Math.ceil(n / 2)) : (n < 4 ? 1 : 2), rows = Math.ceil(n / cols);
    tiles.forEach(function (t, i) {
      var span = i === n - 1 ? cols * rows - n + 1 : 1; // the last one fills any gap
      t.style.width = 'calc(' + Math.floor(10000 * span / cols) / 100 + '% - 12px)';
      t.style.height = 'calc(' + Math.floor(10000 / rows) / 100 + '% - 12px)';
    });
  }
  window.addEventListener('resize', drawHome);
  function drawApps() {
    each($('apps').children, function (b) {
      var on = off.indexOf(b.app) < 0;
      b.className = on ? 'on' : ''; b.setAttribute('aria-checked', on);
    });
  }
  appOrder.forEach(function (app) {
    var b = document.createElement('button'), grip = document.createElement('u'), p = APPS[app].split(' '), icon = document.createElement('b'), label = document.createElement('span');
    b.app = app; b.setAttribute('role', 'switch');
    icon.textContent = p.shift(); label.textContent = p.join(' ');
    grip.textContent = '≡'; grip.setAttribute('aria-label', 'Drag to move'); gripDrag(grip, b);
    b.appendChild(grip); b.appendChild(icon); b.appendChild(label); b.appendChild(document.createElement('i'));
    b.onclick = function () {
      var at = off.indexOf(app);
      if (at >= 0) off.splice(at, 1);
      else if (shownTiles().length > 1) off.push(app);
      else { replay(b, 'nudge'); return; } // always leave one on
      try { localStorage.setItem('off', JSON.stringify(off)); } catch (e) {}
      drawApps(); drawHome();
    };
    $('apps').appendChild(b);
  });
  arrangeHome();
  // Drag a row by its grip. The other rows step aside; the one being held never leaves the page,
  // because Safari can drop a touch if its element is moved.
  function gripDrag(grip, row) {
    var id = null, list = $('apps');
    function over(x, y) {
      var t = document.elementFromPoint(x, y);
      while (t && t.parentNode !== list) t = t.parentNode;
      if (!t || t === row) return;
      var rows = Array.prototype.slice.call(list.children), from = rows.indexOf(row), to = rows.indexOf(t);
      if (to > from) rows.slice(from + 1, to + 1).forEach(function (r) { list.insertBefore(r, row); });
      else { var after = row.nextSibling; rows.slice(to, from).forEach(function (r) { list.insertBefore(r, after); }); }
    }
    function drop() {
      if (id === null) return;
      id = null; row.classList.remove('moving');
      appOrder = Array.prototype.map.call(list.children, function (r) { return r.app; });
      try { localStorage.setItem('order', JSON.stringify(appOrder)); } catch (e) {}
      arrangeHome();
    }
    function mine(e, fn) { each(e.changedTouches, function (t) { if (t.identifier === id) fn(t); }); }
    grip.addEventListener('touchstart', function (e) {
      e.preventDefault();
      if (id !== null || list.querySelector('.moving')) return;
      id = e.changedTouches[0].identifier; row.classList.add('moving');
    }, { passive: false });
    grip.addEventListener('touchmove', function (e) { e.preventDefault(); mine(e, function (t) { over(t.clientX, t.clientY); }); }, { passive: false });
    ['touchend', 'touchcancel'].forEach(function (n) { grip.addEventListener(n, function (e) { mine(e, drop); }); });
    grip.addEventListener('click', function (e) { e.stopPropagation(); }); // the grip never flips the switch
  }
  function showTab(names) {
    stopRec(true); hush(); $('name').blur();
    $('studio').classList.toggle('onnames', names); $('studio').classList.toggle('onapps', !names);
    $('tabNames').className = names ? 'on' : ''; $('tabApps').className = names ? '' : 'on';
  }
  $('tabApps').onclick = function () { showTab(false); };
  $('tabNames').onclick = function () { showTab(true); };

  function buildScript() {
    script = kids().map(function (k) { return { id: 'name:' + k, text: k }; });
  }
  function openStudio() {
    showTab(false); drawApps();
    $('name').value = childName; buildScript(); line = 0;
    while (line < script.length - 1 && clips[script[line].id]) line++;
    drawLine('');
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
  }
  function audioMode(m) { if (navigator.audioSession) { try { navigator.audioSession.type = m; } catch (e) {} } }
  function closeStudio() {
    $('name').blur(); saveName(); stopRec(true);
    if (mic) mic.getTracks().forEach(function (t) { t.stop(); });
    mic = null; audioMode('playback');
  }
  function drawLine(msg) {
    var l = script[line], has = !!l && !!clips[l.id];
    $('kind').textContent = l ? 'Tap Record and say' : ''; $('line').textContent = l ? l.text : '';
    $('count').textContent = l ? script.filter(function (x) { return clips[x.id]; }).length + ' of ' + script.length + ' recorded' : '';
    $('status').textContent = msg || (!l ? 'Type a name above to add it to Letter Monsters.' : has ? '✓ Recorded' : 'Not recorded yet, so the phone’s voice will say it');
    $('sPlay').disabled = $('sDel').disabled = !has;
    $('rec').disabled = !l; $('sPrev').disabled = $('sNext').disabled = script.length < 2;
    $('rec').textContent = rec ? 'Stop' : has ? 'Record again' : 'Record';
    $('rec').className = rec ? 'on' : '';
  }
  function saveName() {
    var n = $('name').value.trim();
    if (n === childName) return;
    childName = n; put('name', n);
  }
  $('name').onchange = function () { saveName(); stopRec(true); buildScript(); line = 0; drawLine(''); };
  function step(d) { stopRec(true); hush(); line = (line + d + script.length) % script.length; drawLine(''); }
  $('sPrev').onclick = function () { step(-1); };
  $('sNext').onclick = function () { step(1); };
  $('sPlay').onclick = function () { say([script[line].id]); };
  $('sDel').onclick = function () {
    var id = script[line].id; stopRec(true); hush(); delete clips[id]; put('clip:' + id, null); drawLine('Deleted');
  };
  $('rec').onclick = function () {
    if (rec) { stopRec(false); return; }
    if (asking) return;
    if (!audio || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { drawLine('This iOS version can’t record in a web app.'); return; }
    if (mic) { startRec(); return; }
    asking = true; audioMode('play-and-record');
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
      asking = false;
      if (current !== 'studio') { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      mic = s; startRec();
    }).catch(function () { asking = false; if (current === 'studio') drawLine('No microphone access. Tap Record and choose Allow.'); });
  };
  function startRec() {
    hush(); wake();
    var r = { parts: [], src: audio.createMediaStreamSource(mic), node: audio.createScriptProcessor(4096, 1, 1) };
    r.node.onaudioprocess = function (e) { r.parts.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
    r.src.connect(r.node); r.node.connect(audio.destination);
    r.timer = setTimeout(function () { stopRec(false); }, 5000);
    rec = r; drawLine('Listening… tap Stop when done');
  }
  function stopRec(discard) {
    if (!rec) return;
    var r = rec; rec = null; clearTimeout(r.timer);
    r.node.onaudioprocess = null; r.src.disconnect(); r.node.disconnect();
    if (discard) return;
    var all = [], peak = 0, i, j;
    r.parts.forEach(function (p) { for (var k = 0; k < p.length; k++) { all.push(p[k]); peak = Math.max(peak, Math.abs(p[k])); } });
    if (peak < 0.01) { drawLine('I didn’t hear anything. Try again.'); return; }
    // Trim the quiet ends and even out the volume.
    var quiet = Math.max(0.006, peak * 0.06), pad = Math.round(audio.sampleRate * 0.08);
    for (i = 0; i < all.length && Math.abs(all[i]) < quiet;) i++;
    for (j = all.length - 1; j > i && Math.abs(all[j]) < quiet;) j--;
    all = all.slice(Math.max(0, i - pad), j + pad);
    var pcm = new Int16Array(all.length), gain = 0.9 / peak * 32767, id = script[line].id;
    for (i = 0; i < all.length; i++) pcm[i] = all[i] * gain;
    clips[id] = { rate: audio.sampleRate, pcm: pcm };
    put('clip:' + id, clips[id], function () { if (current === 'studio') drawLine('Couldn’t save this one. The phone may be full.'); });
    drawLine('✓ Recorded'); say([id]);
  }

  // ---------- Painting ----------
  var canvas = $('canvas'), ctx = canvas.getContext('2d'), color = '#e4572e', size = 16, page = '', last = {};
  ['#e4572e', '#f2b632', '#2a9d73', '#2878bd', '#8a56b8', '#ff7bac', '#2b2d42'].forEach(function (c, i) {
    var b = document.createElement('button');
    b.style.background = c; b.setAttribute('aria-label', 'Color ' + (i + 1));
    if (!i) b.className = 'on';
    b.onclick = function () {
      color = c;
      each($('colors').children, function (x) { x.className = ''; });
      b.className = 'on'; drawSizes();
    };
    $('colors').appendChild(b);
  });
  function drawSizes() {
    $('sizes').innerHTML = '';
    [6, 16, 28, 44].forEach(function (n, i) {
      var b = document.createElement('button'), dot = document.createElement('i');
      dot.style.cssText = 'width:' + n * 0.8 + 'px;height:' + n * 0.8 + 'px;background:' + color;
      b.setAttribute('aria-label', 'Brush size ' + (i + 1)); b.className = n === size ? 'on' : '';
      b.onclick = function () { size = n; drawSizes(); };
      b.appendChild(dot); $('sizes').appendChild(b);
    });
  }
  drawSizes();

  // Coloring book: the picture lies over the paint, so its lines never get covered.
  function picture(name) { return name ? '<svg viewBox="0 0 300 300">' + window.PAGES[name] + '</svg>' : ''; }
  function wipePaint() { ctx.clearRect(0, 0, canvas.width, canvas.height); }
  [''].concat(Object.keys(window.PAGES)).forEach(function (name) {
    var b = document.createElement('button');
    b.innerHTML = picture(name); b.setAttribute('aria-label', name || 'Blank page');
    b.onclick = function () {
      page = name; $('art').innerHTML = picture(name); wipePaint();
      $('paint').classList.remove('choosing'); sizeCanvas(); sfx.pop();
    };
    $('book').appendChild(b);
  });
  $('openbook').onclick = function () { $('paint').classList.toggle('choosing'); sizeCanvas(); };
  function sizeCanvas() {
    var r = $('paper').getBoundingClientRect(), s = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.round(r.width * s), h = Math.round(r.height * s);
    if (!w || !h || (canvas.width === w && canvas.height === h)) return;
    var old = document.createElement('canvas');
    old.width = canvas.width; old.height = canvas.height;
    old.getContext('2d').drawImage(canvas, 0, 0);
    canvas.width = w; canvas.height = h;
    if (page && old.width && old.height) { // keep the paint lined up with the picture when the phone turns
      var k = Math.min(w, h) / Math.min(old.width, old.height);
      ctx.drawImage(old, (w - old.width * k) / 2, (h - old.height * k) / 2, old.width * k, old.height * k);
    } else ctx.drawImage(old, 0, 0);
    ctx.scale(s, s); ctx.lineCap = ctx.lineJoin = 'round';
  }
  function stroke(id, x, y) {
    var r = canvas.getBoundingClientRect(), p = { x: x - r.left, y: y - r.top }, from = last[id] || p;
    ctx.strokeStyle = color; ctx.lineWidth = size; ctx.beginPath(); ctx.moveTo(from.x, from.y);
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
  $('clear').onclick = wipePaint;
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
  function put(key, val, failed) {
    failed = failed || function () {};
    if (!db) { failed(); return; }
    try {
      var tx = db.transaction('kv', 'readwrite'), store = tx.objectStore('kv');
      tx.onerror = tx.onabort = failed;
      if (val === null) store.delete(key); else store.put(val, key);
    } catch (e) { failed(); }
  }
  function save() { put('photos', photos); }
  try {
    var open = indexedDB.open('kid-app', 1);
    open.onupgradeneeded = function () { open.result.createObjectStore('kv'); };
    open.onsuccess = function () {
      db = open.result;
      db.transaction('kv').objectStore('kv').openCursor().onsuccess = function (e) {
        var c = e.target.result;
        if (!c) return;
        if (c.key === 'name') childName = c.value;
        else if (c.key.indexOf('clip:') === 0) clips[c.key.slice(5)] = c.value;
        else if (c.key === 'photos') {
          var fresh = photos.length;
          photos = photos.concat(c.value).slice(0, MAX_PHOTOS);
          if (fresh) save();
          if (current === 'camera') drawStrip();
        }
        c.continue();
      };
    };
  } catch (e) {}
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && current === 'studio') go('home');
    if (document.hidden) stopBeat();
    if (current !== 'camera') return;
    if (document.hidden) stopCamera(); else startCamera();
  });

  // ---------- Music ----------
  // Everything is built from simple waves. The notes are a five-note scale, so any mix sounds good.
  var mixer = null, hiss = null, instrument = 0, animal = 'cat';
  var ZOO = { cat: '🐱', dog: '🐶', duck: '🦆', cow: '🐮', frog: '🐸' };
  function out() {
    if (!mixer) { // evens out the volume when many fingers play at once
      mixer = audio.createDynamicsCompressor();
      mixer.threshold.value = -18; mixer.ratio.value = 12;
      var level = audio.createGain(); level.gain.value = 0.55; // headroom, and kinder to grown-ups
      mixer.connect(level); level.connect(audio.destination);
    }
    return mixer;
  }
  function wave(to, type, from, end, secs, vol, at) {
    var o = audio.createOscillator(), g = audio.createGain();
    o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(end, at + secs);
    g.gain.setValueAtTime(0.001, at); g.gain.linearRampToValueAtTime(vol, at + 0.004); g.gain.exponentialRampToValueAtTime(0.001, at + secs);
    o.connect(g); g.connect(to); o.start(at); o.stop(at + secs);
  }
  function noise(to, filter, freq, secs, vol, at) {
    if (!hiss) {
      hiss = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
      for (var d = hiss.getChannelData(0), i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    var n = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
    n.buffer = hiss; f.type = filter; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + secs);
    n.connect(f); f.connect(g); g.connect(to); n.start(at); n.stop(at + secs);
  }
  function chime(to, f, vol, at) {
    wave(to, 'sine', f, f, 0.9, vol, at); wave(to, 'sine', f * 4, f * 4, 0.18, vol * 0.35, at);
  }
  // An animal singing note i. The clips are already tuned.
  function sing(i) {
    var at = PACK[animal + ':' + i];
    if (!pack || !at) return false;
    var n = audio.createBufferSource(), g = audio.createGain();
    n.buffer = pack; g.gain.value = 0.7; n.connect(g); g.connect(out());
    n.start(0, at[0] - 0.01, at[1] + 0.05);
    return true;
  }
  var NOTES = [523, 587, 659, 784, 880, 1047, 1175, 1319];
  var DRUMS = [
    ['BOOM', '#e4572e', function (o, t, v) { wave(o, 'triangle', 230, 55, 0.32, 0.8 * v, t); }],
    ['TSSS', '#d6a21a', function (o, t, v) { noise(o, 'highpass', 6500, 0.7, 0.35 * v, t); }],
    ['SNAP', '#2878bd', function (o, t, v) { noise(o, 'bandpass', 2200, 0.18, 0.8 * v, t); wave(o, 'triangle', 240, 150, 0.12, 0.35 * v, t); }],
    ['DING', '#d9488a', function (o, t, v) { wave(o, 'square', 562, 562, 0.28, 0.13 * v, t); wave(o, 'square', 845, 845, 0.28, 0.13 * v, t); }],
    ['DUM', '#8a56b8', function (o, t, v) { wave(o, 'triangle', 330, 130, 0.35, 0.7 * v, t); }],
    ['CLAP', '#2a9d73', function (o, t, v) { for (var i = 0; i < 3; i++) noise(o, 'bandpass', 1400, i < 2 ? 0.03 : 0.2, 0.8 * v, t + i * 0.022); }]
  ];
  NOTES.forEach(function (f, i) {
    var b = el('');
    b.style.cssText = '--len:' + (100 - i * 6) + '%;background:' + ['#e4572e', '#f0862d', '#f2b632', '#34b352', '#22a6a1', '#3d8bfd', '#8a56b8', '#d9488a'][i];
    b.appendChild(document.createElement('span'));
    b.hit = function () { if (instrument !== 2 || !sing(i)) chime(out(), f, 0.3, audio.currentTime); };
    $('xylo').appendChild(b);
  });
  DRUMS.forEach(function (d) {
    var b = el('', d[0]);
    b.style.background = d[1];
    b.hit = function () { d[2](out(), audio.currentTime, 1); };
    $('drums').appendChild(b);
  });
  // Several fingers can play, and sliding across the xylophone rings each bar.
  function playable(box, slides) {
    var on = {};
    function strike(id, x, y) {
      var b = document.elementFromPoint(x, y);
      if (!b || !b.hit || b.parentNode !== box) { on[id] = null; return; }
      if (on[id] === b) return;
      on[id] = b; lastPlayed = Date.now();
      if (audio) b.hit();
      replay(b, 'hit');
    }
    box.addEventListener('touchstart', function (e) {
      e.preventDefault(); wake();
      each(e.changedTouches, function (t) { delete on[t.identifier]; strike(t.identifier, t.clientX, t.clientY); });
    }, { passive: false });
    box.addEventListener('touchmove', function (e) {
      e.preventDefault();
      if (slides) each(e.changedTouches, function (t) { strike(t.identifier, t.clientX, t.clientY); });
    }, { passive: false });
    ['touchend', 'touchcancel'].forEach(function (n) {
      box.addEventListener(n, function (e) { each(e.changedTouches, function (t) { delete on[t.identifier]; }); });
    });
    box.addEventListener('mousedown', function (e) { wake(); delete on.m; strike('m', e.clientX, e.clientY); });
    box.addEventListener('mousemove', function (e) { if (slides && e.buttons) strike('m', e.clientX, e.clientY); });
  }
  playable($('xylo'), true); playable($('drums'), false);

  // A soft loop to play along with. It stops after a minute with nobody playing.
  var beatTimer = null, beatOut = null, beatAt = 0, beatStep = 0, lastPlayed = 0;
  var BASS = [262, 0, 0, 262, 330, 0, 0, 0, 220, 0, 0, 220, 262, 0, 0, 0, 196, 0, 0, 196, 294, 0, 0, 0, 262, 0, 0, 330, 392, 0, 0, 0];
  function beatTick() {
    if (Date.now() - lastPlayed > 60000) { stopBeat(); return; }
    if (audio.state !== 'running') return;
    beatAt = Math.max(beatAt, audio.currentTime + 0.05);
    while (beatAt < audio.currentTime + 0.35) {
      var k = beatStep % 8;
      if (k === 0 || k === 4) DRUMS[0][2](beatOut, beatAt, 0.35);
      if (k === 2 || k === 6) noise(beatOut, 'bandpass', 2200, 0.1, 0.16, beatAt);
      if (k % 2) noise(beatOut, 'highpass', 7000, 0.05, 0.08, beatAt);
      if (BASS[beatStep]) wave(beatOut, 'triangle', BASS[beatStep], BASS[beatStep], 0.3, 0.13, beatAt);
      beatStep = (beatStep + 1) % BASS.length; beatAt += 0.3;
    }
  }
  function stopBeat() {
    if (!beatTimer) return;
    clearInterval(beatTimer); beatTimer = null; beatOut.disconnect();
    $('beat').textContent = '▶'; $('beat').classList.remove('on');
  }
  $('beat').onclick = function () {
    if (beatTimer) { stopBeat(); return; }
    if (!audio) return;
    beatOut = audio.createGain(); beatOut.connect(out());
    beatStep = 0; beatAt = 0; lastPlayed = Date.now();
    beatTimer = setInterval(beatTick, 100); beatTick();
    $('beat').textContent = '■'; $('beat').classList.add('on');
  };
  function drawInstrument() {
    $('music').className = $('music').className.replace(/ ?(tuned|drumming|animals)/g, '') + [' tuned', ' drumming', ' tuned animals'][instrument];
    each($('instrument').children, function (x, i) { x.className = i === instrument ? 'on' : ''; });
    each($('xylo').querySelectorAll('span'), function (x) { x.textContent = ZOO[animal]; });
    each($('zoo').children, function (x) { x.className = x.kind === animal ? 'on' : ''; });
  }
  $('instrument').onclick = function (e) {
    var i = Array.prototype.indexOf.call(this.children, e.target);
    instrument = i < 0 ? (instrument + 1) % 3 : i; drawInstrument();
  };
  Object.keys(ZOO).forEach(function (kind) {
    var b = document.createElement('button');
    b.textContent = ZOO[kind]; b.kind = kind; b.setAttribute('aria-label', kind);
    b.onclick = function () { animal = kind; drawInstrument(); lastPlayed = Date.now(); if (audio) sing(2); };
    $('zoo').appendChild(b);
  });
  drawInstrument();

  // ---------- Matching ----------
  var PICS = '🐶 🐱 🐻 🐷 🐸 🐵 🚗 🚂 🍎 🍌 ⭐ 🎈'.split(' '), pairs = 4, open1 = null, busy = false, found = 0;
  function deal() {
    var set = shuffle(PICS).slice(0, pairs), all = shuffle(set.concat(set)), board = $('board');
    var wide = window.innerWidth > window.innerHeight, cols = wide ? 4 : 2, rows = all.length / cols;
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
      if (++found < pairs) { sfx.ding(); return; }
      sfx.win(); say(['done'], 0.5); yay(); busy = true;
      setTimeout(function () {
        if (v !== visit) return;
        deal();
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
