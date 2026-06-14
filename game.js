/* Wordsmith — a shape-shifting word game */
(function () {
  "use strict";

  // ---- Dictionary -------------------------------------------------------
  const DICT = new Set(window.WORD_LIST || []);
  function isWord(w) { return DICT.has(w); }

  // Common, recognisable 6-letter words to start a game with.
  const STARTERS = (
    "anchor animal artist autumn avenue banana basket beacon beetle bottle " +
    "breath breeze bridge bright bronze bundle butter button camera candle " +
    "canyon carrot castle celery cheese cherry church circle clever cloudy " +
    "coffee copper cotton cradle dancer danger desert dinner doctor dragon " +
    "driver falcon family farmer fellow flames flower forest friend frosty " +
    "frozen garden gentle golden grapes guitar hammer handle hollow indigo " +
    "island jungle knight lizard lawyer little marble market maroon meadow " +
    "middle mirror monkey nature office orange parrot pencil people pepper " +
    "person pewter pickle pillow planet pocket potato purple puzzle rabbit " +
    "radish reason ribbon riddle rocket saddle school season shadow silken " +
    "silver simple singer smooth spider spring square stream street strong " +
    "summer sunset switch temple tomato travel turtle valley velvet violet " +
    "violin willow window winter wisdom wizard wonder yellow"
  ).split(" ").filter((w) => DICT.has(w));

  const MIN_LEN = 4;
  const MAX_LEN = 8;
  const START_TIME = 15;
  const MAX_TIME = 60;
  const TIME_BONUS = 5;
  const START_LIVES = 3;
  // Relative odds when picking a turn type. "change" is favoured so the
  // majority of turns are letter changes; add/remove stay an occasional spice.
  const WEIGHTS = { change: 6, add: 1, remove: 1 };

  // ---- DOM --------------------------------------------------------------
  const el = (id) => document.getElementById(id);
  const dom = {
    score: el("score"), best: el("best"), lives: el("lives"),
    scoreBox: el("scoreBox"), bestBox: el("bestBox"), livesBox: el("livesBox"),
    timerWrap: document.querySelector(".timer-wrap"),
    timerBar: el("timerBar"), timerText: el("timerText"),
    instruction: el("instruction"), word: el("word"), message: el("message"),
    startBtn: el("startBtn"), skipBtn: el("skipBtn"), restartBtn: el("restartBtn"),
    overlay: el("overlay"), overTitle: el("overTitle"),
    overText: el("overText"), overBtn: el("overBtn"),
  };

  // ---- State ------------------------------------------------------------
  let state = null;

  function freshState() {
    return {
      word: "",          // committed word at start of the turn
      working: "",       // word reflecting the staged edit
      type: null,        // "change" | "add" | "remove"
      changePos: -1,     // position to change (change turns)
      insertIndex: -1,   // chosen gap (add turns)
      staged: false,     // a legal move has been prepared
      locked: false,     // input frozen during the invalid-word reveal
      lastMove: null,    // type of the previous successful move (anti-loop)
      score: 0,
      lives: START_LIVES,
      time: START_TIME,
      running: false,
      lastTick: 0,
      best: loadBest(),
      announcedBest: false,
    };
  }

  function loadBest() {
    const v = parseInt(localStorage.getItem("wordsmith_best") || "0", 10);
    return isNaN(v) ? 0 : v;
  }
  function saveBest(v) { localStorage.setItem("wordsmith_best", String(v)); }

  // ---- Helpers ----------------------------------------------------------
  function randInt(n) { return Math.floor(Math.random() * n); }
  function pick(arr) { return arr[randInt(arr.length)]; }
  const LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");

  // Solvability checks: only set a player a task that CAN be solved.
  function changeablePositions(w) {
    const out = [];
    for (let i = 0; i < w.length; i++) {
      for (const c of LETTERS) {
        if (c === w[i]) continue;
        if (isWord(w.slice(0, i) + c + w.slice(i + 1))) { out.push(i); break; }
      }
    }
    return out;
  }
  function canAdd(w) {
    if (w.length >= MAX_LEN) return false;
    for (let i = 0; i <= w.length; i++)
      for (const c of LETTERS)
        if (isWord(w.slice(0, i) + c + w.slice(i))) return true;
    return false;
  }
  function canRemove(w) {
    if (w.length <= MIN_LEN) return false;
    for (let i = 0; i < w.length; i++)
      if (isWord(w.slice(0, i) + w.slice(i + 1))) return true;
    return false;
  }

  function weightedPick(types) {
    const total = types.reduce((s, t) => s + (WEIGHTS[t] || 1), 0);
    let r = Math.random() * total;
    for (const t of types) {
      r -= WEIGHTS[t] || 1;
      if (r < 0) return t;
    }
    return types[types.length - 1];
  }

  // Replace the current word with a fresh, solvable one and reward some time.
  // Used when the word has painted itself into a corner with no legal moves.
  function rerollWord(reason) {
    let next = state.word;
    let guard = 0;
    do {
      next = pick(STARTERS);
    } while (
      guard++ < 50 &&
      (next === state.word ||
        (!changeablePositions(next).length && !canAdd(next) && !canRemove(next)))
    );
    state.word = next;
    state.lastMove = null;
    state.time = Math.min(MAX_TIME, state.time + TIME_BONUS);
    updateTimer();
    flash(`${reason} New word — “${next.toUpperCase()}”  +${TIME_BONUS}s`, "good");
  }

  function chooseInstruction() {
    let w = state.word;
    let changePositions = changeablePositions(w);

    // Dead end: no change, add, or remove yields a valid word. Swap the word
    // for a fresh one and gift some time instead of forcing a guaranteed loss.
    if (!changePositions.length && !canAdd(w) && !canRemove(w)) {
      rerollWord("No moves left!");
      w = state.word;
      changePositions = changeablePositions(w);
    }

    // Candidate turn types, each guaranteed to have at least one valid result.
    const options = [];
    if (changePositions.length) options.push("change");
    if (canAdd(w)) options.push("add");
    if (canRemove(w)) options.push("remove");

    // Anti-loop: don't let the player farm points by adding then removing the
    // same letter (or vice versa). Never follow an add with a remove, or a
    // remove with an add — unless that would leave no playable turn at all.
    let allowed = options.slice();
    if (state.lastMove === "add") allowed = allowed.filter((t) => t !== "remove");
    if (state.lastMove === "remove") allowed = allowed.filter((t) => t !== "add");
    if (!allowed.length) allowed = options;

    const type = allowed.length ? weightedPick(allowed) : "change";

    state.type = type;
    state.changePos = -1;
    state.insertIndex = -1;
    state.staged = false;
    state.working = w;

    if (type === "change") {
      state.changePos = changePositions.length
        ? pick(changePositions)
        : randInt(w.length);
    }
  }

  // ---- Rendering --------------------------------------------------------
  function instructionText() {
    if (!state.running) return "Press <strong>Start</strong> to play!";
    if (state.type === "change") {
      return `Change the letter in position <span class="hl">${state.changePos + 1}</span> to make a new word.`;
    }
    if (state.type === "add") {
      return `Add a letter — tap a <span class="hl">+ gap</span>, then choose a letter (max ${MAX_LEN}).`;
    }
    if (state.type === "remove") {
      return `Remove a letter — tap one to delete it (min ${MIN_LEN}).`;
    }
    return "";
  }

  function render() {
    dom.instruction.innerHTML = instructionText();
    clearKeyboard();
    dom.word.innerHTML = "";
    dom.word.className = "word";

    if (!state.running) {
      const s = el("submitBtn");
      if (s) s.remove();
      return;
    }

    if (state.type === "add") renderAdd();
    else if (state.type === "remove") renderRemove();
    else renderChange();

    ensureSubmit();
  }

  function renderChange() {
    const w = state.working;
    for (let i = 0; i < w.length; i++) {
      const t = tileWrap(i + 1, tileFor(i, w[i]));
      if (i === state.changePos) {
        t.querySelector(".tile").classList.add(state.staged ? "changed" : "target");
      }
      dom.word.appendChild(t);
    }
    buildKeyboard();
  }

  function renderAdd() {
    const word = state.word;
    for (let i = 0; i <= word.length; i++) {
      if (state.staged && i === state.insertIndex) {
        const tile = tileFor(i, state.working[i]);
        tile.classList.add("changed");
        dom.word.appendChild(tileWrap("✦", tile));
      } else {
        dom.word.appendChild(caretEl(i));
      }
      if (i < word.length) dom.word.appendChild(tileWrap(i + 1, tileFor(i, word[i])));
    }
    buildKeyboard();
  }

  function renderRemove() {
    dom.word.classList.add("clickable");
    const word = state.word;
    for (let i = 0; i < word.length; i++) {
      const t = tileWrap(i + 1, tileFor(i, word[i]));
      const tile = t.querySelector(".tile");
      if (state.staged && state.removeIdxDisplay === i) tile.classList.add("removeSel");
      tile.addEventListener("click", () => stageRemove(i));
      dom.word.appendChild(t);
    }
  }

  function caretEl(i) {
    const caret = document.createElement("button");
    caret.className = "caret" + (state.insertIndex === i ? " sel" : "");
    caret.textContent = "+";
    caret.addEventListener("click", () => selectGap(i));
    return caret;
  }

  function tileFor(idx, ch) {
    const tile = document.createElement("div");
    tile.className = "tile pop";
    tile.style.animationDelay = idx * 0.04 + "s";
    tile.textContent = ch;
    return tile;
  }
  function tileWrap(num, tile) {
    const wrap = document.createElement("div");
    wrap.className = "tile-wrap";
    const n = document.createElement("div");
    n.className = "pos-num";
    n.textContent = num;
    wrap.appendChild(n);
    wrap.appendChild(tile);
    return wrap;
  }

  // ---- On-screen keyboard ----------------------------------------------
  const KB_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
  function clearKeyboard() {
    const k = document.querySelector(".keyboard");
    if (k) k.remove();
  }
  function buildKeyboard() {
    clearKeyboard();
    const kb = document.createElement("div");
    kb.className = "keyboard";
    for (const row of KB_ROWS) {
      const r = document.createElement("div");
      r.className = "kb-row";
      for (const c of row) {
        const k = document.createElement("button");
        k.className = "key";
        k.textContent = c;
        k.addEventListener("click", () => typeLetter(c));
        r.appendChild(k);
      }
      kb.appendChild(r);
    }
    // place keyboard after the word
    dom.word.insertAdjacentElement("afterend", kb);
    ensureSubmit();
  }

  function ensureSubmit() {
    let btn = el("submitBtn");
    if (!btn) {
      btn = document.createElement("button");
      btn.id = "submitBtn";
      btn.className = "btn btn-submit";
      btn.textContent = "Submit";
      btn.addEventListener("click", submitMove);
      dom.skipBtn.insertAdjacentElement("beforebegin", btn);
    }
    btn.disabled = !state.staged;
  }

  // ---- Move staging -----------------------------------------------------
  function selectGap(i) {
    if (!state.running || state.locked || state.type !== "add") return;
    state.insertIndex = i;
    state.staged = false;
    state.working = state.word;
    render();
  }

  function typeLetter(c) {
    if (!state.running || state.locked) return;
    c = c.toLowerCase();
    if (!/[a-z]/.test(c)) return;

    if (state.type === "change") {
      const p = state.changePos;
      if (c === state.word[p]) return; // must actually change
      state.working = state.word.slice(0, p) + c + state.word.slice(p + 1);
      state.staged = true;
      render();
    } else if (state.type === "add") {
      if (state.insertIndex < 0) {
        flash("Pick a + gap first!", "bad");
        return;
      }
      const i = state.insertIndex;
      state.working = state.word.slice(0, i) + c + state.word.slice(i);
      state.staged = true;
      render();
    }
  }

  function stageRemove(i) {
    if (!state.running || state.locked || state.type !== "remove") return;
    state.working = state.word.slice(0, i) + state.word.slice(i + 1);
    state.removeIdxDisplay = i;
    state.staged = true;
    render();
  }

  // ---- Submitting / validating -----------------------------------------
  function submitMove() {
    if (!state.running || state.locked || !state.staged) return;
    const candidate = state.working;
    if (isWord(candidate) && candidate !== state.word) {
      // success
      state.word = candidate;
      state.lastMove = state.type;
      state.score += 1;
      state.time = Math.min(MAX_TIME, state.time + TIME_BONUS);
      flash(`“${candidate.toUpperCase()}” ✓  +1  +${TIME_BONUS}s`, "good");
      celebrate();
      pulse(dom.scoreBox);
      maybeBeatBest();
      updateHud();
      nextTurn();
    } else {
      // invalid -> lose a life, revert
      loseLife(`“${candidate.toUpperCase()}” isn’t a valid word!`);
    }
  }

  function maybeBeatBest() {
    if (state.score > state.best) {
      state.best = state.score;
      saveBest(state.best);
      pulse(dom.bestBox);
      if (!state.announcedBest && state.score > 0) {
        state.announcedBest = true;
        flash("🏆 New high score!", "good");
      }
    }
  }

  function loseLife(reason) {
    state.lives -= 1;
    state.staged = false;
    state.locked = true;
    updateHud();
    pulse(dom.livesBox);
    dom.word.classList.add("shake");
    const sub = el("submitBtn");
    if (sub) sub.disabled = true;
    flash(reason + "  −1 life", "bad");
    if (state.lives <= 0) {
      setTimeout(() => gameOver("Out of lives!"), 800);
      return;
    }
    setTimeout(nextTurn, 800);
  }

  function skipTurn() {
    if (!state.running || state.locked) return;
    loseLife("Turn skipped.");
  }

  // ---- Turn / game flow -------------------------------------------------
  function nextTurn() {
    if (!state.running) return;
    state.locked = false;
    dom.word.classList.remove("shake");
    chooseInstruction();
    clearMessageSoon();
    render();
  }

  function startGame() {
    state = freshState();
    state.running = true;
    state.word = pick(STARTERS);
    state.announcedBest = false;
    dom.overlay.classList.add("hidden");
    dom.startBtn.classList.add("hidden");
    dom.skipBtn.disabled = false;
    dom.message.textContent = "";
    dom.message.className = "message";
    updateHud();
    chooseInstruction();
    render();
    state.lastTick = performance.now();
    requestAnimationFrame(tick);
  }

  function gameOver(reason) {
    state.running = false;
    const sub = el("submitBtn");
    if (sub) sub.remove();
    const kb = document.querySelector(".keyboard");
    if (kb) kb.remove();
    dom.skipBtn.disabled = true;
    dom.startBtn.classList.remove("hidden");
    dom.startBtn.textContent = "Play again";

    maybeBeatBest();
    const beat = state.score > 0 && state.score >= state.best;
    dom.overTitle.textContent = reason;
    dom.overText.innerHTML =
      `You reached <span class="big">${state.score}</span> point${state.score === 1 ? "" : "s"}.` +
      (beat ? `<br>🏆 That's a new high score!` : `<br>Best: ${state.best}`);
    dom.overlay.classList.remove("hidden");
  }

  // ---- Timer ------------------------------------------------------------
  function tick(now) {
    if (!state.running) return;
    const dt = (now - state.lastTick) / 1000;
    state.lastTick = now;
    state.time -= dt;
    if (state.time <= 0) {
      state.time = 0;
      updateTimer();
      gameOver("Time's up!");
      return;
    }
    updateTimer();
    requestAnimationFrame(tick);
  }

  function updateTimer() {
    const pct = Math.max(0, Math.min(100, (state.time / MAX_TIME) * 100));
    dom.timerBar.style.width = pct + "%";
    dom.timerText.textContent = state.time.toFixed(1) + "s";
    dom.timerWrap.classList.toggle("low", state.time <= 5);
  }

  // ---- HUD --------------------------------------------------------------
  function updateHud() {
    dom.score.textContent = state.score;
    dom.best.textContent = state.best;
    dom.lives.textContent = state.lives > 0
      ? "♥ ".repeat(state.lives).trim()
      : "—";
    updateTimer();
  }

  // ---- Feedback effects -------------------------------------------------
  let msgTimer = null;
  function flash(html, kind) {
    dom.message.innerHTML = html;
    dom.message.className = "message pop " + (kind || "");
    void dom.message.offsetWidth; // restart animation
    dom.message.classList.add("pop");
  }
  function clearMessageSoon() {
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => {
      if (state && state.running) {
        dom.message.textContent = "";
        dom.message.className = "message";
      }
    }, 1400);
  }
  function pulse(node) {
    node.classList.remove("bump");
    void node.offsetWidth;
    node.classList.add("bump");
  }
  function celebrate() {
    const colors = ["#ff5fa2", "#5ff0c8", "#ffd95f", "#786eff", "#2ee6a0"];
    for (let i = 0; i < 22; i++) {
      const c = document.createElement("div");
      c.className = "confetti";
      c.style.left = Math.random() * 100 + "vw";
      c.style.background = colors[randInt(colors.length)];
      c.style.animationDuration = 0.9 + Math.random() * 0.8 + "s";
      c.style.transform = `rotate(${randInt(360)}deg)`;
      document.body.appendChild(c);
      setTimeout(() => c.remove(), 1800);
    }
  }

  // ---- Global keyboard --------------------------------------------------
  document.addEventListener("keydown", (e) => {
    if (!state || !state.running) {
      if (e.key === "Enter") startGame();
      return;
    }
    if (e.key === "Enter") { submitMove(); return; }
    if (e.key === "Escape") { skipTurn(); return; }
    if (/^[a-zA-Z]$/.test(e.key)) {
      if (state.type === "remove") return;
      typeLetter(e.key);
      return;
    }
    // digits: select gap (add) or remove tile (remove)
    if (/^[1-9]$/.test(e.key)) {
      const n = parseInt(e.key, 10);
      if (state.type === "add" && n - 1 <= state.word.length) selectGap(n - 1);
      else if (state.type === "remove" && n <= state.word.length) stageRemove(n - 1);
    }
  });

  // ---- Wire up ----------------------------------------------------------
  state = freshState();
  updateHud();
  dom.startBtn.addEventListener("click", startGame);
  dom.restartBtn.addEventListener("click", startGame);
  dom.overBtn.addEventListener("click", startGame);
  dom.skipBtn.addEventListener("click", skipTurn);

  // expose a tiny bit for debugging
  window.__wordsmith = {
    isWord, STARTERS, DICT,
    // test hooks
    _state: () => state,
    _choose: chooseInstruction,
  };
})();
