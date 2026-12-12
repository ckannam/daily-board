'use strict';
/* Daily Board frontend glue. */

// Backend: same origin where a server serves both the page and the /api routes
// (localhost and any Render deploy, incl. a friend-hosted one). On a static host
// like GitHub Pages there is no /api server, so point at the Render backend.
var RENDER_URL = 'https://daily-board-l49e.onrender.com';
var servesApi = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ||
  /\.onrender\.com$/.test(location.hostname);
var API_BASE = servesApi ? '' : RENDER_URL;

var POLL_MS = 4000;
var state = { scores: [], win: 'today', parsed: null, name: localStorage.getItem('db_name') || '' };

// ── Date helpers (keyed to the configured timezone) ───────────────────────────
function dayKey(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CONFIG.TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}
function todayKey() { return dayKey(new Date()); }
function daysAgoKey(n) {
  var parts = todayKey().split('-').map(Number);
  var ms = Date.UTC(parts[0], parts[1] - 1, parts[2]) - n * 86400000;
  return dayKey(new Date(ms));
}
function windowRange(win) {
  if (win === 'today') return { from: todayKey(), to: todayKey() };
  if (win === 'week')  return { from: daysAgoKey(6), to: todayKey() };
  return {}; // all-time
}

// ── Data ──────────────────────────────────────────────────────────────────────
function fetchScores() {
  return fetch(API_BASE + '/api/scores', { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      state.scores = (d && d.scores) || [];
      setLive(true);
      render();
      maybeShowSundayAwards();
    })
    .catch(function () { setLive(false); });
}

function setLive(ok) {
  var el = document.getElementById('liveText');
  if (!ok) { el.textContent = 'reconnecting…'; return; }
  var playingToday = new Set(state.scores.filter(function (s) { return s.date === todayKey(); }).map(function (s) { return s.player; }));
  el.textContent = 'live · ' + playingToday.size + ' playing today';
}

// ── Render ──────────────────────────────────────────────────────────────────
var medals = ['🥇', '🥈', '🥉'];

function render() {
  renderGames();
  renderOverall();
  if (state.detailGame) renderDetail();
}

function renderGames() {
  var host = document.getElementById('games');
  var range = windowRange(state.win);
  host.innerHTML = CONFIG.GAMES.map(function (g) {
    var rows, played;
    if (state.win === 'today') {
      rows = SCORING.gameBoard(state.scores, g.id, todayKey());
      played = rows.length;
      rows = rows.map(function (r, i) { return boardRow(r, i, r.score); });
    } else {
      var only = state.scores.filter(function (s) { return s.game === g.id; });
      var tally = SCORING.overall(only, range); // per-player points for this game
      played = tally.length;
      rows = tally.map(function (r, i) { return boardRow({ player: r.player, points: r.points }, i, r.points + ' pts', r.gamesPlayed + 'd'); });
    }
    var body = played
      ? rows.join('')
      : '<div class="empty">No scores yet</div>';
    var subtitle = state.win === 'today'
      ? played + ' played'
      : played + ' competing';
    return '<div class="game" data-game="' + g.id + '" role="button" tabindex="0">' +
           '<div class="gh"><b>' + g.emoji + ' ' + g.label + '</b>' +
           '<span>' + subtitle + ' <i class="chev">›</i></span></div>' + body + '</div>';
  }).join('');
}

function boardRow(r, i, scoreText, extra) {
  var pos = i < 3 ? medals[i] : (i + 1);
  var cls = i === 0 ? 'row top' : 'row';
  var pts = (state.win === 'today' && r.points != null)
    ? '<span class="pts">+' + r.points + '</span>' : '';
  return '<div class="' + cls + '"><div class="pos">' + pos + '</div>' +
         '<div class="nm">' + esc(r.player) + pts + '</div>' +
         '<div class="sc">' + esc(scoreText) + '</div></div>';
}

function renderOverall() {
  var host = document.getElementById('overall');
  var range = windowRange(state.win);
  var standings = SCORING.overall(state.scores, range);
  var label = { today: 'today', week: 'this week', all: 'all-time' }[state.win];
  var rows = standings.length
    ? standings.map(function (r, i) {
        var pos = i < 3 ? medals[i] : (i + 1);
        var cls = i === 0 ? 'row top' : 'row';
        var games = '<span class="pts">' + r.gamesPlayed + (r.gamesPlayed === 1 ? ' game' : ' games') + '</span>';
        return '<div class="' + cls + '"><div class="pos">' + pos + '</div>' +
               '<div class="nm">' + esc(r.player) + games + '</div>' +
               '<div class="pts-big">' + r.points + '</div></div>';
      }).join('')
    : '<div class="empty">No scores yet — be the first</div>';
  host.innerHTML = '<div class="ttl">Overall standings · ' + label + '</div>' + rows;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// ── Tabs ──────────────────────────────────────────────────────────────────────
Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
  b.addEventListener('click', function () {
    document.querySelectorAll('.tabs button').forEach(function (x) { x.classList.remove('on'); });
    b.classList.add('on');
    state.win = b.dataset.win;
    render();
  });
});

// ── Submit modal ──────────────────────────────────────────────────────────────
var modalBg   = document.getElementById('modalBg');
var pasteBox  = document.getElementById('pasteBox');
var preview   = document.getElementById('preview');
var nameSec   = document.getElementById('nameSection');
var nameInput = document.getElementById('nameInput');
var suggest   = document.getElementById('suggest');
var submitBtn = document.getElementById('submitBtn');

function openModal() {
  pasteBox.value = '';
  preview.className = 'preview';
  preview.textContent = '';
  nameSec.style.display = 'none';
  state.parsed = null;
  state.newMode = false;
  nameInput.value = state.name;
  renderSuggest(state.name);
  updateSubmitEnabled();
  modalBg.classList.add('show');
  setTimeout(function () { pasteBox.focus(); }, 50);
}
function closeModal() { modalBg.classList.remove('show'); }

document.getElementById('openSubmit').addEventListener('click', openModal);
document.getElementById('cancelBtn').addEventListener('click', closeModal);
modalBg.addEventListener('click', function (e) { if (e.target === modalBg) closeModal(); });

pasteBox.addEventListener('input', function () {
  var r = parseScore(pasteBox.value);
  state.parsed = r;
  if (r) {
    var g = CONFIG.GAME_BY_ID[r.game];
    var dayTxt = r.day ? ' ' + (/^\d+$/.test(r.day) ? '#' + r.day : r.day) : '';
    preview.className = 'preview ok';
    preview.innerHTML = '<div class="big">' + g.emoji + ' ' + g.label + dayTxt + '</div>Score: <b>' + r.score + '</b>';
    nameSec.style.display = 'block';
  } else {
    preview.className = pasteBox.value.trim() ? 'preview err' : 'preview';
    preview.textContent = pasteBox.value.trim() ? "Couldn't recognize that game — paste the full share text." : '';
    nameSec.style.display = 'none';
  }
  updateSubmitEnabled();
});

// Roster shown in the picker = seed names (config) ∪ everyone already on the
// board, deduped case-insensitively so it grows as new people add themselves.
function knownPlayers() {
  var seen = {}, out = [];
  function add(n) { var k = (n || '').toLowerCase(); if (n && !seen[k]) { seen[k] = true; out.push(n); } }
  CONFIG.PLAYERS.forEach(add);
  state.scores.forEach(function (s) { add(s.player); });
  return out;
}

function renderSuggest(filter) {
  var f = (filter || '').toLowerCase().trim();
  var roster = knownPlayers();
  var matches = roster.filter(function (p) { return !f || p.toLowerCase().indexOf(f) >= 0; });
  var exists  = roster.some(function (p) { return p.toLowerCase() === f; });

  var html = matches.map(function (p) {
    return '<button data-name="' + esc(p) + '"' + (p === state.name ? ' class="sel"' : '') + '>' + esc(p) + '</button>';
  }).join('');
  // The "add me" chip — labelled with the typed name when there is a new one.
  var addLabel = (f && !exists) ? '＋ Add “' + esc(filter.trim()) + '”' : '＋ New name';
  html += '<button class="add-new' + (state.newMode ? ' sel' : '') + '" data-add="1">' + addLabel + '</button>';

  suggest.innerHTML = html;
  Array.prototype.forEach.call(suggest.querySelectorAll('button'), function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.add) {
        state.newMode = true;
        var typed = nameInput.value.trim();
        if (typed && !roster.some(function (p) { return p.toLowerCase() === typed.toLowerCase(); })) {
          state.name = typed;          // a new name is already typed → take it
        } else {
          state.name = '';             // nothing typed yet → let them type it now
          nameInput.focus();
        }
      } else {
        state.newMode = false;
        state.name = b.dataset.name;   // picked an existing player
        nameInput.value = state.name;
      }
      renderSuggest(nameInput.value);
      updateSubmitEnabled();
    });
  });
}

nameInput.addEventListener('input', function () {
  var roster = knownPlayers();
  var f = nameInput.value.trim();
  var exact = roster.filter(function (p) { return p.toLowerCase() === f.toLowerCase(); });
  if (exact.length)            state.name = exact[0];  // matches an existing player
  else if (state.newMode && f) state.name = f;         // adding a new name — accept it
  else                         state.name = '';        // unknown & not adding → hit ＋
  renderSuggest(nameInput.value);
  updateSubmitEnabled();
});

function updateSubmitEnabled() {
  submitBtn.disabled = !(state.parsed && state.name);
}

submitBtn.addEventListener('click', function () {
  if (!state.parsed || !state.name) return;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Adding…';
  localStorage.setItem('db_name', state.name);
  fetch(API_BASE + '/api/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      player: state.name, game: state.parsed.game,
      day: state.parsed.day, score: state.parsed.score, raw: pasteBox.value,
    }),
  })
    .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
    .then(function (res) {
      submitBtn.textContent = 'Add it';
      if (!res.ok) { toast(res.d.error || 'Something went wrong'); submitBtn.disabled = false; return; }
      closeModal();
      toast('Score added 🎉');
      fetchScores();
    })
    .catch(function () {
      submitBtn.textContent = 'Add it';
      submitBtn.disabled = false;
      toast('Server waking up — try again in ~30s');
    });
});

// ── Toast ─────────────────────────────────────────────────────────────────────
var toastEl = document.getElementById('toast');
var toastTimer;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2600);
}

// ── Game detail (charts) ──────────────────────────────────────────────────────
var PALETTE = ['#6ceaf7','#ffb703','#ff5d8f','#8bd450','#b48cff','#ff924c',
               '#4cc9f0','#f15bb5','#80ed99','#fee440','#9b5de5','#00bbf9'];
function colorFor(player) {
  var i = knownPlayers().indexOf(player);
  return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
}
function uniq(v, i, a) { return a.indexOf(v) === i; }
function shortDate(d) { var p = d.split('-'); return p.length === 3 ? (+p[1]) + '/' + (+p[2]) : d; }

var detailBg = document.getElementById('detailBg');
var detailPanel = document.getElementById('detailPanel');

function openGameDetail(gameId) {
  state.detailGame = gameId;
  renderDetail();
  detailBg.classList.add('show');
}
function closeDetail() { state.detailGame = null; detailBg.classList.remove('show'); }
detailBg.addEventListener('click', function (e) { if (e.target === detailBg) closeDetail(); });

function renderDetail() {
  var gameId = state.detailGame;
  if (!gameId) return;
  var g = CONFIG.GAME_BY_ID[gameId];
  var subs = SCORING.dedupe(state.scores).filter(function (s) { return s.game === gameId; });
  var standings = SCORING.overall(subs, {}); // all-time points for this game

  var html =
    '<div class="detail-head" data-game="' + gameId + '">' +
      '<b>' + g.emoji + ' ' + g.label + '</b>' +
      '<button class="detail-close" aria-label="Close">✕</button>' +
    '</div>' +
    '<div class="chart-title">Scores over time</div>' +
    lineChart(gameId) +
    '<div class="chart-title">Who owns ' + g.label + '</div>' +
    pointsBars(standings, g.accent);

  detailPanel.innerHTML = html;
  detailPanel.querySelector('.detail-close').addEventListener('click', closeDetail);
}

// Multi-series line chart (one line per player) as inline SVG.
function lineChart(gameId) {
  var subs = SCORING.dedupe(state.scores).filter(function (s) { return s.game === gameId; });
  var label = CONFIG.GAME_BY_ID[gameId].label;
  if (!subs.length) return '<div class="chart-empty">No scores yet — play ' + label + " and everyone's runs will chart here.</div>";

  var dates = subs.map(function (s) { return s.date; }).filter(uniq).sort();
  var roster = knownPlayers();
  var players = subs.map(function (s) { return s.player; }).filter(uniq)
                    .sort(function (a, b) { return roster.indexOf(a) - roster.indexOf(b); });
  var byPD = {}; subs.forEach(function (s) { byPD[s.player + '|' + s.date] = s.score; });

  var vals = subs.map(function (s) { return s.score; });
  var yMax = Math.max.apply(null, vals), yMin = Math.min.apply(null, vals);
  if (yMax === yMin) { yMax += 1; yMin -= 1; }
  var padV = (yMax - yMin) * 0.12; yMax += padV; yMin -= padV;

  var W = 320, H = 182, L = 36, R = 12, T = 12, B = 26;
  function X(i) { return dates.length <= 1 ? (L + (W - L - R) / 2) : L + (i / (dates.length - 1)) * (W - L - R); }
  function Y(v) { return T + (1 - (v - yMin) / (yMax - yMin)) * (H - T - B); }

  var svg = '<svg class="linechart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img">';
  // gridlines + y labels at min / mid / max
  [yMin, (yMin + yMax) / 2, yMax].forEach(function (v) {
    var y = Y(v);
    svg += '<line x1="' + L + '" y1="' + y + '" x2="' + (W - R) + '" y2="' + y + '" class="grid"/>';
    svg += '<text x="' + (L - 5) + '" y="' + (y + 3) + '" class="ylab">' + Math.round(v) + '</text>';
  });
  // x labels (first + last date)
  svg += '<text x="' + X(0) + '" y="' + (H - 8) + '" class="xlab" text-anchor="start">' + shortDate(dates[0]) + '</text>';
  if (dates.length > 1)
    svg += '<text x="' + X(dates.length - 1) + '" y="' + (H - 8) + '" class="xlab" text-anchor="end">' + shortDate(dates[dates.length - 1]) + '</text>';

  players.forEach(function (p) {
    var pts = [];
    dates.forEach(function (d, i) { if (byPD[p + '|' + d] != null) pts.push([X(i), Y(byPD[p + '|' + d])]); });
    var c = colorFor(p);
    if (pts.length > 1)
      svg += '<polyline fill="none" stroke="' + c + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="' +
             pts.map(function (q) { return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' ') + '"/>';
    pts.forEach(function (q) { svg += '<circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="3" fill="' + c + '"/>'; });
  });
  svg += '</svg>';

  var legend = '<div class="legend">' + players.map(function (p) {
    return '<span class="lg"><i style="background:' + colorFor(p) + '"></i>' + esc(p) + '</span>';
  }).join('') + '</div>';

  return svg + legend;
}

// Horizontal placement-points bars (who's winning this game overall).
function pointsBars(standings, accent) {
  if (!standings.length) return '<div class="chart-empty">No points yet.</div>';
  var max = standings[0].points || 1;
  return '<div class="bars">' + standings.map(function (r) {
    var w = Math.max(6, (r.points / max) * 100);
    return '<div class="bar-row"><div class="bar-nm">' + esc(r.player) + '</div>' +
           '<div class="bar-track"><div class="bar-fill" style="width:' + w + '%;background:' + accent + '"></div></div>' +
           '<div class="bar-val">' + r.points + '</div></div>';
  }).join('') + '</div>';
}

// Open detail on card tap / keyboard activate (delegated — cards re-render on poll).
document.getElementById('games').addEventListener('click', function (e) {
  var card = e.target.closest('.game');
  if (card) openGameDetail(card.dataset.game);
});
document.getElementById('games').addEventListener('keydown', function (e) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  var card = e.target.closest('.game');
  if (card) { e.preventDefault(); openGameDetail(card.dataset.game); }
});

// ── Weekly awards ───────────────────────────────────────────────────────────────
// Krill/Q/Tapper/Most-Farflung of the week + overall Week Champion, over the
// trailing 7 days. Auto-pops once on the first Sunday open; the 🏆 button reopens
// it any day. "Winner" = most placement points; ties show co-winners.
var CHAMPION_AWARD = 'Week Champion';
var awardsBg    = document.getElementById('awardsBg');
var awardsPanel = document.getElementById('awardsPanel');

function awardCard(emoji, title, winners, points, accent, gameId) {
  var names = winners.length ? winners.map(esc).join(' & ') : '—';
  var meta  = winners.length ? points + ' pts' : 'nobody played';
  var attr  = gameId ? ' data-game="' + gameId + '"' : ' data-champion';
  return '<div class="award"' + attr + ' style="--aw:' + accent + '">' +
         '<div class="aw-emoji">' + emoji + '</div>' +
         '<div class="aw-body"><div class="aw-title">' + esc(title) + '</div>' +
         '<div class="aw-winner">' + names + '</div></div>' +
         '<div class="aw-pts">' + esc(meta) + '</div></div>';
}

function renderAwards() {
  var a = SCORING.weeklyAwards(state.scores, windowRange('week'));
  var gameById = {};
  a.games.forEach(function (g) { gameById[g.gameId] = g; });
  var cards = awardCard('👑', CHAMPION_AWARD, a.champion.winners, a.champion.points, 'var(--gold)', null) +
    CONFIG.GAMES.map(function (g) {
      var w = gameById[g.id];
      return awardCard(g.emoji, g.award, w.winners, w.points, g.accent, g.id);
    }).join('');
  awardsPanel.innerHTML =
    '<div class="awards-head"><b>🏆 Awards of the Week</b>' +
      '<button class="awards-close" aria-label="Close">✕</button></div>' +
    '<div class="awards-sub">last 7 days</div>' +
    (a.champion.winners.length
      ? cards
      : '<div class="awards-empty">No scores in the last 7 days yet — play some games and check back Sunday.</div>');
  awardsPanel.querySelector('.awards-close').addEventListener('click', closeAwards);
}

function openAwards() { renderAwards(); awardsBg.classList.add('show'); }
function closeAwards() { awardsBg.classList.remove('show'); }
document.getElementById('openAwards').addEventListener('click', openAwards);
awardsBg.addEventListener('click', function (e) { if (e.target === awardsBg) closeAwards(); });

function nyWeekday() {
  return new Intl.DateTimeFormat('en-US', { timeZone: CONFIG.TIMEZONE, weekday: 'short' }).format(new Date());
}
function maybeShowSundayAwards() {
  if (state.awardsAutoChecked) return;      // once per page load, after data arrives
  state.awardsAutoChecked = true;
  if (nyWeekday() !== 'Sun') return;        // Sundays only
  var key = todayKey();
  if (localStorage.getItem('db_awards_seen') === key) return; // once per person per week
  localStorage.setItem('db_awards_seen', key);
  openAwards();
}

// ── Go ─────────────────────────────────────────────────────────────────────────
fetchScores();
setInterval(fetchScores, POLL_MS);
