// All cues are positions in the original MP3, in seconds. The audio element is the only clock.
const closePlayer = (() => {
  const $ = id => document.getElementById(id);
  const modal = $('player'), mini = $('mini'), audio = $('track-audio');
  const list = $('lyrics'), chapters = $('chapters'), hint = $('track-hint');
  const seek = $('seek-track'), volume = $('volume'), note = $('audio-note');
  const followButton = $('follow'), playButtons = [$('play-track'), $('mini-play')];
  const cards = Array.from(document.querySelectorAll('.listen'));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const tracks = window.songbook;
  let index = -1, rows = [], parts = [], current = -1, section = -1;
  let request, blobUrl, frame = 0, manual = false, followTimer;
  let shuffle = false, queue = [], history = [], savedVolume = 1;
  let opener = null, pending = null;
  const time = seconds => {
    const t = Math.floor(Math.max(0, seconds || 0));
    return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
  };
  const duration = () => Number.isFinite(audio.duration) ? audio.duration : 0;
  const progress = (el, value) => el.style.setProperty('--progress', (value * 100) + '%');
  function icon(button, id, label) {
    button.querySelector('use').setAttribute('href', '#i-' + id);
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  // A clue points at the word itself. Give it a little context, then hold the line.
  let markedWord = null, excerpt = null;
  const cueStamp = n => time(n) + ',' + (Math.round(n * 10) % 10);

  function clueButton(i, fromQuest) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cue-button';
    const stamp = document.createElement('time');
    stamp.textContent = cueStamp(tracks[i].clue.at);
    const triangle = document.createElement('span');
    triangle.setAttribute('aria-hidden','true');
    b.append(triangle, 'Слушать фрагмент', stamp);
    b.title = fromQuest ? 'Открыть фрагмент в новой вкладке' : 'Повторить строку с подсказкой';
    b.onclick = () => {
      if (fromQuest) launch(i, true, b);
      else {
        closeMenus();
        $('hint-button').focus({preventScroll:true});
        playClue();
      }
    };
    return b;
  }
  function markWord() {
    const clue = tracks[index].clue;
    const i = rows.findIndex((row,n) => row.at <= clue.at && (!rows[n+1] || rows[n+1].at > clue.at));
    if (i < 0) return;
    const line = rows[i].node, text = line.textContent;
    const match = Array.from(text.matchAll(/[a-z]+/ig)).find(m => m[0].toLowerCase() === clue.word);
    if (!match) return;
    line.dataset.label = 'Слово ' + (index + 1) + ' из ' + tracks.length;
    markedWord = document.createElement('span');
    markedWord.className = 'clue-word';
    markedWord.textContent = match[0];
    line.replaceChildren(text.slice(0,match.index), markedWord, text.slice(match.index + match[0].length));
  }
  function clearClue() {
    if (excerpt) {
      modal.classList.remove('excerpt');
      requestAnimationFrame(() => center(true));
    }
    excerpt = null;
    markedWord?.classList.remove('lit');
    $('rehearse').hidden = true;
  }
  function playClue(play = true) {
    closeMenus();
    const at = tracks[index].clue.at;
    const end = (rows.find(row => row.at > at)?.at || at + 2.5) - .16;
    excerpt = {at, end, done:false};
    modal.classList.add('excerpt');
    $('rehearse').hidden = false;
    $('replay-clue').querySelector('time').textContent = cueStamp(at);
    go(Math.max(0, at - .65), play, true);
  }
  $('replay-clue').onclick = () => playClue();
  $('leave-clue').onclick = () => {
    clearClue();
    $('play-track').focus({preventScroll:true});
  };

  function drawSong() {
    clearClue();
    markedWord = null;
    rows = [];
    parts = [];
    current = section = -1;
    const lines = document.createDocumentFragment();
    const menu = document.createDocumentFragment();
    const card = cards[index];
    modal.dataset.track = mini.dataset.track = card.dataset.track;
    $('playing').textContent = $('mini-title').textContent = card.dataset.title;
    if (separate) document.title = card.dataset.title + ' · Три песни до рассвета';
    const description = document.createElement('p');
    description.textContent = card.closest('article').querySelector('details p').textContent;
    hint.replaceChildren(description, clueButton(index, false));
    for (const part of tracks[index].sections) {
      const start = part.lines[0][0];
      const item = document.createElement('button');
      const stamp = document.createElement('time');
      item.type = 'button';
      stamp.textContent = time(start);
      item.append(part.name, stamp);
      item.onclick = () => {
        closeMenus();
        $('song-part').focus({preventScroll:true});
        go(start, true);
      };
      menu.append(item);
      const partIndex = parts.length;
      parts.push({node:item, name:part.name});
      for (const [at, words] of part.lines) {
        const line = document.createElement('button');
        line.type = 'button';
        line.className = 'line';
        line.dataset.time = time(at);
        line.dataset.at = at;
        line.tabIndex = -1;
        if (words) line.textContent = words;
        else {
          line.lang = 'ru';
          const dots = document.createElement('span');
          dots.className = 'rest';
          dots.setAttribute('aria-hidden', 'true');
          dots.append(...Array.from({length:3}, () => document.createElement('i')));
          line.append(dots);
        }
        line.setAttribute('aria-label', time(at) + ' · ' + (words || part.name));
        line.onclick = () => go(at, true);
        rows.push({at, node:line, part:partIndex});
        lines.append(line);
      }
    }
    markWord();
    chapters.replaceChildren(menu);
    list.replaceChildren(lines);
    list.scrollTop = 0;
    resetFollow();
    syncLine(0, true);
  }
  function center(snap = false) {
    if (!modal.open || !rows[current] || manual) return;
    const row = rows[current].node;
    const box = list.getBoundingClientRect(), line = row.getBoundingClientRect();
    const anchor = excerpt ? box.height * .45 : Math.max(box.height * .36, Math.min(box.height / 2, line.height / 2 + 12));
    if (excerpt) {
      const panel = $('rehearse');
      const gap = Math.min(32, box.height * .045);
      panel.style.top = Math.min(box.height - panel.offsetHeight - 4, anchor + line.height / 2 + gap) + 'px';
    }
    const top = list.scrollTop + line.top - box.top + line.height / 2 - anchor;
    list.scrollTo({top, behavior: snap || reduced.matches ? 'instant' : 'smooth'});
  }
  function syncLine(position, snap = false) {
    if (!rows.length) return;
    let lo = 0, hi = rows.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid].at <= position + .0001) lo = mid;
      else hi = mid;
    }
    if (lo === current) {
      if (snap) center(true);
      return;
    }
    const hadFocus = document.activeElement === rows[current]?.node;
    current = lo;
    rows.forEach(({node}, i) => {
      node.classList.toggle('past', i < current);
      node.tabIndex = i === current ? 0 : -1;
      if (i === current) node.setAttribute('aria-current','true');
      else node.removeAttribute('aria-current');
    });
    if (hadFocus && !manual) rows[current].node.focus({preventScroll:true});
    if (section !== rows[current].part) {
      parts[section]?.node.removeAttribute('aria-current');
      section = rows[current].part;
      parts[section].node.setAttribute('aria-current','true');
      $('section-title').textContent = parts[section].name;
    }
    center(snap);
  }
  function resetFollow() {
    clearTimeout(followTimer);
    manual = false;
    followButton.hidden = true;
  }
  function follow() {
    resetFollow();
    center();
  }
  function browse() {
    clearClue();
    manual = true;
    followButton.hidden = false;
    clearTimeout(followTimer);
    followTimer = setTimeout(follow, 5500);
  }
  for (const ev of ['wheel','touchmove']) list.addEventListener(ev,browse,{passive:true});
  list.addEventListener('keydown', e => {
    if (['PageDown','PageUp','Home','End'].includes(e.key)) browse();
    if (!['ArrowDown','ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const from = rows.findIndex(row => row.node === e.target);
    const to = (from < 0 ? current : from) + (e.key === 'ArrowDown' ? 1 : -1);
    if (rows[to]) {
      browse();
      rows[to].node.focus({preventScroll:true});
      rows[to].node.scrollIntoView({block:'nearest'});
    }
  });
  followButton.onclick = follow;
  new ResizeObserver(() => center(true)).observe(list);
  document.fonts?.addEventListener("loadingdone", () => center(true));

  function update(snap = false) {
    if (index < 0) return;
    const d = duration();
    let t = pending?.at ?? audio.currentTime ?? 0;
    if (excerpt && !pending) {
      if (!excerpt.done && t >= excerpt.end && d) {
        excerpt.done = true;
        audio.pause();
        if (t > excerpt.end + .025) audio.currentTime = excerpt.end;
        t = excerpt.end;
      }
      markedWord?.classList.toggle('lit', t >= excerpt.at && t <= excerpt.end + .06);
    }
    const value = d ? Math.min(t / d, 1) : 0;
    if (d) seek.value = String(t);
    progress(seek, value);
    progress(mini, value);
    syncLine(t, snap);
    const stamp = time(t);
    if ($('track-time').textContent !== stamp || snap) {
      $('track-time').textContent = stamp;
      seek.setAttribute('aria-valuetext', stamp + ' из ' + time(d));
    }
    const summary = parts[section].name + ' · ' + stamp;
    if ($('mini-section').textContent !== summary) $('mini-section').textContent = summary;
    if (separate) notifyQuest(t,d);
  }
  function tick() {
    frame = 0;
    if (index < 0 || audio.paused || document.hidden || audio.ended || !modal.open) return;
    update();
    frame = requestAnimationFrame(tick);
  }
  function transport() {
    const playing = !audio.paused && !audio.ended && !audio.error;
    modal.classList.toggle('is-playing', playing);
    for (const b of playButtons) icon(b, playing ? 'pause' : 'play', playing ? 'Пауза' : 'Слушать');
    cancelAnimationFrame(frame);
    update();
    if (playing && !document.hidden) frame = requestAnimationFrame(tick);
  }
  async function start() {
    if (index < 0 || !audio.hasAttribute('src')) return;
    if (excerpt?.done) clearClue();
    const token = request;
    try {
      if (audio.ended) audio.currentTime = 0;
      await audio.play();
      if (token === request) note.textContent = '';
    } catch (error) {
      if (token === request && error.name !== 'AbortError' && !audio.error) {
        note.textContent = 'Нажми ▶, чтобы включить песню.';
      }
    }
  }
  function toggle() {
    if (index < 0) return;
    if (audio.error || (!audio.hasAttribute('src') && !playButtons[0].disabled)) {
      select(index);
    } else if (audio.paused || audio.ended) start();
    else audio.pause();
  }
  function go(at, play = false, keepClue = false) {
    if (!keepClue) clearClue();
    resetFollow();
    if (!duration()) {
      pending = {at, play};
    } else {
      pending = null;
      audio.currentTime = Math.max(0, Math.min(at, duration()));
      if (play && audio.paused) start();
    }
    update(true);
  }
  function ready() {
    if (index < 0 || !duration()) return;
    seek.max = String(duration());
    seek.disabled = false;
    $('duration').textContent = time(duration());
    if (pending) go(pending.at, pending.play, true);
    update(true);
  }
  function stopSource() {
    request?.abort();
    request = null;
    pending = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = null;
    seek.disabled = true;
    seek.max = 1;
    seek.value = 0;
    $('duration').textContent = '0:00';
    note.textContent = '';
    cancelAnimationFrame(frame);
  }
  function failure() {
    if (index === -1) return;
    note.textContent = 'Не удалось загрузить песню. Нажми ▶, чтобы повторить.';
    seek.disabled = true;
    playButtons.forEach(b => b.disabled = false);
    transport();
  }
  async function select(next, withClue = false) {
    stopSource();
    index = next;
    const token = request = new AbortController();
    closeMenus();
    drawSong();
    if (withClue) playClue(false);
    playButtons.forEach(b => b.disabled = true);
    transport();
    note.textContent = 'Загрузка…';
    const path = tracks[index].file;
    try {
      if (location.protocol === 'file:' || path.startsWith('data:')) {
        audio.src = path;
      } else {
        // Some static servers ignore Range requests. A local Blob remains seekable there.
        const response = await fetch(path, {signal:token.signal});
        if (!response.ok) throw Error('Audio ' + response.status);
        const data = await response.blob();
        if (request !== token) return;
        blobUrl = URL.createObjectURL(data.slice(0, data.size, 'audio/mpeg'));
        audio.src = blobUrl;
      }
      playButtons.forEach(b => b.disabled = false);
      start();
    } catch (error) {
      if (request === token && error.name !== 'AbortError') failure();
    }
  }
  function switchTrack(direction, automatic = false) {
    let next = index + direction;
    if (shuffle) {
      if (direction < 0 && history.length) {
        queue.unshift(index);
        next = history.pop();
      } else {
        if (!queue.length) {
          if (automatic) return;
          queue = cards.map((_, i) => i).filter(i => i !== index);
          if (Math.random() < .5) queue.reverse();
        }
        history.push(index);
        next = queue.shift();
      }
    } else if (automatic && next === cards.length) return;
    select((next + cards.length) % cards.length);
  }
  function setQueue(first) {
    history = [];
    queue = cards.map((_, i) => i).filter(i => i !== first);
    if (Math.random() < .5) queue.reverse();
  }
  function closeMenus() {
    for (const b of [$('song-part'), $('hint-button')]) {
      b.setAttribute('aria-expanded','false');
      $(b.getAttribute('aria-controls')).hidden = true;
    }
  }
  for (const b of [$('song-part'), $('hint-button')]) b.onclick = () => {
    const menu = $(b.getAttribute('aria-controls'));
    const opening = menu.hidden;
    closeMenus();
    if (opening) {
      b.setAttribute('aria-expanded','true');
      menu.hidden = false;
      menu.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
    }
  };
  modal.addEventListener('pointerdown', e => {
    if (!e.target.closest('#song-part,#hint-button,.player-menu')) closeMenus();
  });
  function show(button) {
    opener = button;
    if (!modal.open) modal.showModal();
    mini.hidden = true;
    resetFollow();
    if (index >= 0) {
      transport();
      update(true);
    }
  }
  function collapse() {
    closeMenus();
    resetFollow();
    if (modal.open) modal.close();
    mini.hidden = index < 0;
    document.body.classList.toggle('has-mini', index >= 0);
    if (index >= 0 && opener && !opener.closest('[hidden]')) opener.focus({preventScroll:true});
  }
  function stop(restore = false) {
    const prior = cards[index];
    index = -1;
    clearClue();
    collapse();
    stopSource();
    rows = [];
    parts = [];
    list.replaceChildren();
    chapters.replaceChildren();
    if (restore && prior) prior.focus();
  }
  // Reuse one player tab for this quest. file: pages can have opaque origins,
  // so verify both the window and a per-opening identifier on every message.
  const route = new URLSearchParams(location.hash.slice(1));
  let separate = document.documentElement.classList.contains('player-tab');
  let link = route.get('session'), remote = null, linked = false, queued = null;
  let previousState = '', remoteTimer = 0;
  const targetOrigin = location.origin === 'null' || location.protocol === 'file:' ? '*' : location.origin;

  function send(win, type, fields = {}) {
    if (!win || win.closed) return;
    win.postMessage({playerLink:link, type, ...fields}, targetOrigin);
  }
  function notifyQuest(position, total) {
    if (!window.opener || !link || index < 0) return;
    const playing = !audio.paused && !audio.ended;
    const state = [index, section, Math.floor(position), playing, !!total].join('/');
    if (state === previousState) return;
    previousState = state;
    send(window.opener, 'status', {index, section, position, total, playing});
  }
  function forgetTab() {
    clearInterval(remoteTimer);
    remote = null;
    linked = false;
    queued = null;
    if (index < 0) {
      mini.hidden = true;
      document.body.classList.remove('has-mini');
    }
  }
  function openSong(i, withClue) {
    if (!tracks[i]) return;
    if (index !== i || audio.error) {
      setQueue(i);
      select(i, withClue);
    } else if (withClue) playClue();
    else {
      closeMenus();
      if (excerpt?.done) start();
      else if (excerpt) clearClue();
      follow();
    }
  }
  function launch(i, withClue, trigger) {
    if (remote && !remote.closed) {
      const command = {index:i, withClue};
      if (linked) send(remote,'choose',command);
      else queued = command;
      remote.focus();
      return;
    }
    forgetTab();
    link = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    const url = new URL(location.href);
    url.hash = new URLSearchParams({player:String(i+1),session:link,clue:withClue?'1':'0'}).toString();
    try { remote = window.open(url.href, '_blank'); } catch { remote = null; }
    if (!remote) {
      // A browser that refuses new tabs can still play the song here.
      show(trigger);
      openSong(i, withClue);
      return;
    }
    if (index >= 0) stop();
    remoteTimer = setInterval(() => {
      if (!remote || remote.closed) forgetTab();
    }, 900);
  }
  function displayRemote(data) {
    const song = tracks[data.index], card = cards[data.index];
    const part = song?.sections[data.section];
    if (!part || !card || !Number.isFinite(data.position) || !Number.isFinite(data.total)) return;
    mini.dataset.track = card.dataset.track;
    $('mini-title').textContent = card.dataset.title;
    $('mini-section').textContent = part.name + ' · ' + time(data.position) + ' ↗';
    progress(mini, data.total ? data.position / data.total : 0);
    icon($('mini-play'), data.playing ? 'pause' : 'play', data.playing ? 'Пауза' : 'Слушать');
    $('mini-play').disabled = !data.total;
    mini.hidden = false;
    document.body.classList.add('has-mini');
  }
  function backToQuest() {
    if (!separate) {collapse(); return;}
    closeMenus();
    if (window.opener && !window.opener.closed && link) {
      window.opener.focus();
      // Some mobile browsers do not let a page move focus to a different tab.
      setTimeout(() => {
        if (document.hasFocus() && !document.hidden) {
          const tip = $('tab-tip');
          tip.hidden = false;
          setTimeout(() => tip.hidden = true, 4000);
        }
      }, 350);
      return;
    }
    // A shared player link also works when opened without its original tab.
    separate = false;
    document.documentElement.classList.remove('player-tab');
    document.title = 'Три песни до рассвета';
    try { window.history.replaceState(null,'',location.href.split('#')[0]); } catch {}
    $('collapse').querySelector('span').textContent = 'К песням';
    collapse();
  }
  function initTabs() {
    addEventListener('message', e => {
      const msg = e.data;
      if (!link || !msg || msg.playerLink !== link || (targetOrigin !== '*' && e.origin !== targetOrigin)) return;
      if (separate) {
        if (!window.opener || e.source !== window.opener) return;
        if (msg.type === 'choose' && Number.isInteger(msg.index)) openSong(msg.index, !!msg.withClue);
        if (msg.type === 'toggle') toggle();
        if (msg.type === 'stop') {audio.pause();window.close();}
      } else {
        if (!remote || e.source !== remote) return;
        if (msg.type === 'ready') {
          linked = true;
          if (queued) {send(remote,'choose',queued);queued = null;}
        } else if (msg.type === 'status') displayRemote(msg);
        else if (msg.type === 'leaving') {
          linked = false;
          mini.hidden = true;
          document.body.classList.remove('has-mini');
        }
      }
    });
    cards.forEach((button, i) => {
      button.onclick = () => launch(i,false,button);
      button.closest('article').querySelector('details').append(clueButton(i,true));
    });
    $('collapse').onclick = backToQuest;
    $('expand').onclick = () => {
      if (remote && !remote.closed) remote.focus();
      else if (index >= 0) show($('expand'));
      else forgetTab();
    };
    $('mini-play').onclick = () => {
      if (remote && !remote.closed) send(remote,'toggle');
      else if (index >= 0) toggle();
      else forgetTab();
    };
    $('close-player').onclick = () => {
      if (remote) {send(remote,'stop');forgetTab();}
      else stop(true);
    };
    if (!separate) return;
    const home = $('collapse');
    home.querySelector('span').textContent = 'К квесту';
    home.title = 'Вернуться во вкладку квеста';
    home.setAttribute('aria-label',home.title);
    const i = Number(route.get('player')) - 1;
    show(null);
    openSong(i, route.get('clue') === '1');
    send(window.opener,'ready');
    addEventListener('pagehide', () => {
      if (separate) send(window.opener,'leaving');
    });
    addEventListener('pageshow', e => {
      if (!separate || !e.persisted) return;
      previousState = '';
      send(window.opener,'ready');
      update(true);
    });
  }
  modal.addEventListener('cancel', e => {
    e.preventDefault();
    if (!chapters.hidden || !hint.hidden) closeMenus();
    else backToQuest();
  });
  modal.addEventListener('keydown', e => {
    if (e.target.matches('input')) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      go(audio.currentTime + (e.key === 'ArrowRight' ? 5 : -5));
    } else if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      toggle();
    }
  });
  $('play-track').onclick = toggle;
  $('prev').onclick = () => switchTrack(-1);
  $('next').onclick = () => switchTrack(1);
  $('shuffle').onclick = e => {
    shuffle = !shuffle;
    e.currentTarget.setAttribute('aria-pressed', String(shuffle));
    setQueue(index);
  };
  $('repeat').onclick = e => {
    audio.loop = !audio.loop;
    e.currentTarget.setAttribute('aria-pressed', String(audio.loop));
  };
  seek.oninput = () => go(Number(seek.value));
  seek.onkeydown = e => {
    if (['ArrowLeft','ArrowDown','ArrowRight','ArrowUp'].includes(e.key)) {
      e.preventDefault();
      go(audio.currentTime + (['ArrowLeft','ArrowDown'].includes(e.key) ? -5 : 5));
    }
  };
  function drawVolume() {
    const v = audio.muted ? 0 : audio.volume;
    volume.value = v;
    progress(volume, v);
    icon($('mute'), v ? 'volume' : 'mute', v ? 'Выключить звук' : 'Включить звук');
  }
  volume.oninput = () => {
    audio.muted = false;
    audio.volume = Number(volume.value);
    if (audio.volume > 0) savedVolume = audio.volume;
    drawVolume();
  };
  $('mute').onclick = () => {
    if (audio.volume === 0) {
      audio.volume = savedVolume;
      audio.muted = false;
    } else audio.muted = !audio.muted;
  };
  audio.onvolumechange = drawVolume;
  audio.onloadedmetadata = audio.ondurationchange = ready;
  audio.ontimeupdate = () => update();
  audio.onseeking = audio.onseeked = () => update(true);
  audio.onplay = audio.onpause = audio.onplaying = transport;
  audio.onended = () => {
    if (index < 0 || !audio.ended) return;
    transport();
    switchTrack(1, true);
  };
  audio.onerror = () => { if (audio.hasAttribute('src') && audio.error) failure(); };
  document.addEventListener('visibilitychange', () => {
    if (index >= 0) {transport();update(true);}
  });
  for (const b of document.querySelectorAll('.lyrics-player button[aria-label],#mini button[aria-label]')) {
    b.title = b.getAttribute('aria-label');
  }
  initTabs();
  return () => {
    if (remote && !remote.closed) send(remote, 'stop');
    forgetTab();
    stop();
  };
})();
