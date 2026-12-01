(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const MAX_ATTEMPTS = 3;

  const state = {
    allOkresy: [],
    byId: new Map(),
    mode: "easy", // "easy" | "hard"
    queue: [],
    currentIndex: 0,
    attemptsLeft: MAX_ATTEMPTS,
    awaitingNextAfterReveal: false,
    resolvedIds: new Set(),
    revealedIds: new Set(),
    mistakeIds: new Set(),
    totalClicks: 0,
    correctClicks: 0,
    firstTryHits: 0,
    startTime: null,
    timerInterval: null,
    elapsedSeconds: 0,
    // Pan & Zoom state
    scale: 1,
    tx: 0,
    ty: 0,
    isDragging: false,
    dragStartX: 0,
    dragStartY: 0,
    dragStartTx: 0,
    dragStartTy: 0,
    dragMoved: 0,
  };

  const els = {
    svg: document.getElementById("czMap"),
    viewport: document.getElementById("mapViewport"),
    okresyLayer: document.getElementById("okresyLayer"),
    labelsLayer: document.getElementById("labelsLayer"),
    targetCard: document.getElementById("targetCard"),
    targetName: document.getElementById("targetName"),
    attemptsDots: document.getElementById("attemptsDots"),
    nextAfterRevealBtn: document.getElementById("nextAfterRevealBtn"),
    btnEasy: document.getElementById("btnEasy"),
    btnHard: document.getElementById("btnHard"),
    btnReset: document.getElementById("btnReset"),
    statProgress: document.getElementById("statProgress"),
    statAccuracy: document.getElementById("statAccuracy"),
    statTimer: document.getElementById("statTimer"),
    feedbackBanner: document.getElementById("feedbackBanner"),
    zoomIn: document.getElementById("zoomIn"),
    zoomOut: document.getElementById("zoomOut"),
    zoomReset: document.getElementById("zoomReset"),
    resultModal: document.getElementById("resultModal"),
    finalTime: document.getElementById("finalTime"),
    finalAccuracy: document.getElementById("finalAccuracy"),
    finalFirstTry: document.getElementById("finalFirstTry"),
    mistakesSection: document.getElementById("mistakesSection"),
    mistakesCount: document.getElementById("mistakesCount"),
    mistakesList: document.getElementById("mistakesList"),
    btnPracticeMistakes: document.getElementById("btnPracticeMistakes"),
    btnPlayAgain: document.getElementById("btnPlayAgain"),
  };

  let feedbackTimeout = null;

  function shuffle(array) {
    const arr = array.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function formatTime(totalSec) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function computeLabelFontSize(area) {
    if (area < 180) return 5.5;
    if (area < 500) return 6.8;
    if (area < 1100) return 8.0;
    return 9.2;
  }

  function showFeedback(text, kind) {
    els.feedbackBanner.textContent = text;
    els.feedbackBanner.className = `feedback-banner show ${kind}`;
    clearTimeout(feedbackTimeout);
    feedbackTimeout = setTimeout(() => {
      els.feedbackBanner.classList.remove("show");
    }, 2200);
  }

  function renderMap() {
    els.okresyLayer.innerHTML = "";
    els.labelsLayer.innerHTML = "";

    for (const ok of state.allOkresy) {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", ok.d);
      path.setAttribute("class", "okres-path");
      path.dataset.id = ok.id;
      path.setAttribute("aria-label", ok.name);

      path.addEventListener("click", () => {
        if (state.dragMoved > 5) return;
        handleOkresClick(ok.id);
      });

      ok.pathEl = path;
      els.okresyLayer.appendChild(path);

      const label = document.createElementNS(SVG_NS, "text");
      label.setAttribute("x", ok.cx);
      label.setAttribute("y", ok.cy);
      label.setAttribute("class", "okres-label");
      label.setAttribute("font-size", computeLabelFontSize(ok.area));
      label.textContent = ok.name;

      ok.labelEl = label;
      els.labelsLayer.appendChild(label);
    }
  }

  function startTimer() {
    stopTimer();
    state.startTime = Date.now();
    state.elapsedSeconds = 0;
    els.statTimer.textContent = "00:00";
    state.timerInterval = setInterval(() => {
      state.elapsedSeconds = Math.floor((Date.now() - state.startTime) / 1000);
      els.statTimer.textContent = formatTime(state.elapsedSeconds);
    }, 500);
  }

  function stopTimer() {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
  }

  function startGame(customIds = null) {
    els.resultModal.classList.add("hidden");
    const pool = customIds
      ? customIds.map((id) => state.byId.get(id)).filter(Boolean)
      : state.allOkresy;

    state.queue = shuffle(pool);
    state.currentIndex = 0;
    state.attemptsLeft = MAX_ATTEMPTS;
    state.awaitingNextAfterReveal = false;
    state.resolvedIds.clear();
    state.revealedIds.clear();
    state.mistakeIds.clear();
    state.totalClicks = 0;
    state.correctClicks = 0;
    state.firstTryHits = 0;

    for (const ok of state.allOkresy) {
      ok.pathEl.className.baseVal = "okres-path";
      ok.labelEl.className.baseVal = "okres-label";
    }

    updateStatsUI();
    showCurrentTarget();
    startTimer();
  }

  function showCurrentTarget() {
    if (state.currentIndex >= state.queue.length) {
      finishGame();
      return;
    }

    const target = state.queue[state.currentIndex];
    state.attemptsLeft = MAX_ATTEMPTS;
    state.awaitingNextAfterReveal = false;

    els.targetCard.classList.remove("revealed-state");
    els.nextAfterRevealBtn.classList.add("hidden");
    els.targetName.textContent = target.name;
    updateAttemptsDots();
  }

  function updateAttemptsDots() {
    const dots = els.attemptsDots.querySelectorAll(".dot");
    dots.forEach((dot, idx) => {
      dot.classList.remove("active", "lost");
      if (idx < state.attemptsLeft) {
        dot.classList.add("active");
      } else {
        dot.classList.add("lost");
      }
    });
  }

  function updateStatsUI() {
    const total = state.queue.length || 77;
    const done = state.currentIndex;
    els.statProgress.textContent = `${done} / ${total}`;

    const acc =
      state.totalClicks === 0
        ? 100
        : Math.round((state.correctClicks / state.totalClicks) * 100);
    els.statAccuracy.textContent = `${acc} %`;
  }

  function handleOkresClick(clickedId) {
    if (state.currentIndex >= state.queue.length) return;
    const target = state.queue[state.currentIndex];
    const clicked = state.byId.get(clickedId);
    if (!clicked) return;

    // If we already revealed the answer after 3 misses, clicking the highlighted target advances
    if (state.awaitingNextAfterReveal) {
      if (clickedId === target.id) {
        advanceToNext();
      }
      return;
    }

    state.totalClicks += 1;

    if (clickedId === target.id) {
      state.correctClicks += 1;
      if (state.attemptsLeft === MAX_ATTEMPTS) {
        state.firstTryHits += 1;
      }
      state.resolvedIds.add(target.id);
      target.pathEl.classList.add("found");
      target.labelEl.classList.add("label-visible");
      showFeedback(`Správně! ${target.name} (${target.kraj})`, "is-ok");

      state.currentIndex += 1;
      updateStatsUI();
      showCurrentTarget();
      return;
    }

    // Wrong click
    state.attemptsLeft -= 1;
    state.mistakeIds.add(target.id);
    updateAttemptsDots();
    updateStatsUI();

    clicked.pathEl.classList.add("wrong-flash");
    setTimeout(() => {
      clicked.pathEl.classList.remove("wrong-flash");
    }, 550);

    if (state.attemptsLeft > 0) {
      const pokusWord = state.attemptsLeft === 1 ? "pokus" : "pokusy";
      showFeedback(
        `To je ${clicked.name}. Zbývají ${state.attemptsLeft} ${pokusWord}.`,
        "is-err"
      );
    } else {
      // 3rd miss -> reveal target in amber/pulse
      state.awaitingNextAfterReveal = true;
      state.revealedIds.add(target.id);
      target.pathEl.classList.add("hint-target");
      target.labelEl.classList.add("label-revealed");

      els.targetCard.classList.add("revealed-state");
      els.nextAfterRevealBtn.classList.remove("hidden");
      showFeedback(
        `Nápověda: ${target.name} je zvýrazněný žlutě. Klikni na něj nebo na „Další okres“.`,
        "is-hint"
      );
    }
  }

  function advanceToNext() {
    const target = state.queue[state.currentIndex];
    if (target) {
      target.pathEl.classList.remove("hint-target");
      target.pathEl.classList.add("revealed");
    }
    state.currentIndex += 1;
    updateStatsUI();
    showCurrentTarget();
  }

  function finishGame() {
    stopTimer();
    const total = state.queue.length;
    const acc =
      state.totalClicks === 0
        ? 100
        : Math.round((state.correctClicks / state.totalClicks) * 100);

    els.finalTime.textContent = formatTime(state.elapsedSeconds);
    els.finalAccuracy.textContent = `${acc} %`;
    els.finalFirstTry.textContent = `${state.firstTryHits} / ${total}`;

    const mistakes = Array.from(state.mistakeIds)
      .map((id) => state.byId.get(id))
      .filter(Boolean);

    els.mistakesCount.textContent = mistakes.length;
    els.mistakesList.innerHTML = "";

    if (mistakes.length === 0) {
      const chip = document.createElement("span");
      chip.className = "mistake-chip perfect";
      chip.textContent = "Bez jediné chyby!";
      els.mistakesList.appendChild(chip);
      els.btnPracticeMistakes.classList.add("hidden");
    } else {
      for (const m of mistakes) {
        const chip = document.createElement("span");
        chip.className = "mistake-chip";
        chip.textContent = m.name;
        els.mistakesList.appendChild(chip);
      }
      els.btnPracticeMistakes.classList.remove("hidden");
    }

    els.resultModal.classList.remove("hidden");
  }

  function setMode(mode) {
    state.mode = mode;
    els.btnEasy.classList.toggle("active", mode === "easy");
    els.btnHard.classList.toggle("active", mode === "hard");
    els.svg.classList.toggle("mode-hard", mode === "hard");
  }

  // Pan & Zoom helpers
  function applyTransform() {
    els.viewport.setAttribute(
      "transform",
      `translate(${state.tx.toFixed(2)}, ${state.ty.toFixed(2)}) scale(${state.scale.toFixed(4)})`
    );
  }

  function zoomAt(factor, clientX, clientY) {
    const rect = els.svg.getBoundingClientRect();
    const viewBoxW = 1200;
    const viewBoxH = 700;
    const svgScale = Math.min(rect.width / viewBoxW, rect.height / viewBoxH);
    const offsetX = (rect.width - viewBoxW * svgScale) / 2;
    const offsetY = (rect.height - viewBoxH * svgScale) / 2;

    const ptX = (clientX - rect.left - offsetX) / svgScale;
    const ptY = (clientY - rect.top - offsetY) / svgScale;

    const newScale = Math.max(1, Math.min(8, state.scale * factor));
    const ratio = newScale / state.scale;

    state.tx = ptX - (ptX - state.tx) * ratio;
    state.ty = ptY - (ptY - state.ty) * ratio;
    state.scale = newScale;

    if (state.scale <= 1.01) {
      state.scale = 1;
      state.tx = 0;
      state.ty = 0;
    }
    applyTransform();
  }

  function resetZoom() {
    state.scale = 1;
    state.tx = 0;
    state.ty = 0;
    applyTransform();
  }

  function bindEvents() {
    els.btnEasy.addEventListener("click", () => setMode("easy"));
    els.btnHard.addEventListener("click", () => setMode("hard"));
    els.btnReset.addEventListener("click", () => startGame());
    els.nextAfterRevealBtn.addEventListener("click", advanceToNext);

    els.btnPlayAgain.addEventListener("click", () => startGame());
    els.btnPracticeMistakes.addEventListener("click", () => {
      const ids = Array.from(state.mistakeIds);
      if (ids.length > 0) startGame(ids);
    });

    els.zoomIn.addEventListener("click", () => {
      const rect = els.svg.getBoundingClientRect();
      zoomAt(1.35, rect.left + rect.width / 2, rect.top + rect.height / 2);
    });
    els.zoomOut.addEventListener("click", () => {
      const rect = els.svg.getBoundingClientRect();
      zoomAt(1 / 1.35, rect.left + rect.width / 2, rect.top + rect.height / 2);
    });
    els.zoomReset.addEventListener("click", resetZoom);

    els.svg.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        zoomAt(factor, e.clientX, e.clientY);
      },
      { passive: false }
    );

    els.svg.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      state.isDragging = true;
      state.dragMoved = 0;
      state.dragStartX = e.clientX;
      state.dragStartY = e.clientY;
      state.dragStartTx = state.tx;
      state.dragStartTy = state.ty;
      els.svg.classList.add("dragging");
    });

    window.addEventListener("pointermove", (e) => {
      if (!state.isDragging) return;
      const dx = e.clientX - state.dragStartX;
      const dy = e.clientY - state.dragStartY;
      state.dragMoved = Math.hypot(dx, dy);

      if (state.scale > 1) {
        const rect = els.svg.getBoundingClientRect();
        const svgScale = Math.min(rect.width / 1200, rect.height / 700);
        state.tx = state.dragStartTx + dx / svgScale;
        state.ty = state.dragStartTy + dy / svgScale;
        applyTransform();
      }
    });

    window.addEventListener("pointerup", () => {
      if (!state.isDragging) return;
      state.isDragging = false;
      els.svg.classList.remove("dragging");
    });
  }

  function init() {
    const data = window.OKRESY_MAP_DATA;
    if (!data || !Array.isArray(data.okresy)) {
      els.targetName.textContent = "Chyba načtení mapy";
      return;
    }

    state.allOkresy = data.okresy;
    for (const ok of state.allOkresy) {
      state.byId.set(ok.id, ok);
    }

    renderMap();
    bindEvents();
    setMode("easy");
    startGame();
  }

  init();
})();
