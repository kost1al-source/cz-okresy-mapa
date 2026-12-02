(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const MAX_ATTEMPTS = 3;
  const FREE_DAILY_LIMIT = 15;
  const ADMIN_PIN = "2026";
  const RECORDS_KEY = "cz_okresy_records_v1";
  const USER_ID_KEY = "cz_okresy_uid_v1";
  const QUOTA_KEY = "cz_okresy_quota_v1";
  const APPROVED_USERS_KEY = "cz_okresy_approved_v1";
  const PRO_KEY = "cz_okresy_pro_v1";

  const state = {
    allOkresy: [],
    byId: new Map(),
    krajeList: [], // [{ nuts3, name, count }]
    gameMode: "find", // "find" | "reverse" | "atlas"
    difficulty: "easy", // "easy" | "hard"
    krajFilter: "ALL", // "ALL" | nuts3
    krajColors: false,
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
    bestRecordBadge: document.getElementById("bestRecordBadge"),
    targetCard: document.getElementById("targetCard"),
    targetLabel: document.getElementById("targetLabel"),
    targetName: document.getElementById("targetName"),
    attemptsDots: document.getElementById("attemptsDots"),
    nextAfterRevealBtn: document.getElementById("nextAfterRevealBtn"),
    reverseOptions: document.getElementById("reverseOptions"),
    statsGroup: document.getElementById("statsGroup"),
    gmFind: document.getElementById("gmFind"),
    gmReverse: document.getElementById("gmReverse"),
    gmAtlas: document.getElementById("gmAtlas"),
    difficultyGroup: document.getElementById("difficultyGroup"),
    btnEasy: document.getElementById("btnEasy"),
    btnHard: document.getElementById("btnHard"),
    krajSelect: document.getElementById("krajSelect"),
    btnKrajColors: document.getElementById("btnKrajColors"),
    btnReset: document.getElementById("btnReset"),
    statProgress: document.getElementById("statProgress"),
    statAccuracy: document.getElementById("statAccuracy"),
    statTimer: document.getElementById("statTimer"),
    feedbackBanner: document.getElementById("feedbackBanner"),
    zoomIn: document.getElementById("zoomIn"),
    zoomOut: document.getElementById("zoomOut"),
    zoomReset: document.getElementById("zoomReset"),
    resultModal: document.getElementById("resultModal"),
    newRecordBadge: document.getElementById("newRecordBadge"),
    finalTime: document.getElementById("finalTime"),
    finalAccuracy: document.getElementById("finalAccuracy"),
    finalFirstTry: document.getElementById("finalFirstTry"),
    mistakesCount: document.getElementById("mistakesCount"),
    mistakesList: document.getElementById("mistakesList"),
    btnPracticeMistakes: document.getElementById("btnPracticeMistakes"),
    btnPlayAgain: document.getElementById("btnPlayAgain"),
    // Menu, Pricing & Admin
    mainMenuScreen: document.getElementById("mainMenuScreen"),
    menuStatusBar: document.getElementById("menuStatusBar"),
    menuPlanText: document.getElementById("menuPlanText"),
    menuUserId: document.getElementById("menuUserId"),
    btnStartPractice: document.getElementById("btnStartPractice"),
    btnOpenPricing: document.getElementById("btnOpenPricing"),
    btnMainMenu: document.getElementById("btnMainMenu"),
    planPill: document.getElementById("planPill"),
    planLabel: document.getElementById("planLabel"),
    planValue: document.getElementById("planValue"),
    pricingModal: document.getElementById("pricingModal"),
    limitReachedBadge: document.getElementById("limitReachedBadge"),
    btnPay50: document.getElementById("btnPay50"),
    userIdBox: document.getElementById("userIdBox"),
    paymentUserId: document.getElementById("paymentUserId"),
    btnCopyUserId: document.getElementById("btnCopyUserId"),
    accessCodeInput: document.getElementById("accessCodeInput"),
    btnUnlockCode: document.getElementById("btnUnlockCode"),
    unlockError: document.getElementById("unlockError"),
    unlockSuccess: document.getElementById("unlockSuccess"),
    btnClosePricing: document.getElementById("btnClosePricing"),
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

  function getTodayKey() {
    return new Date().toISOString().slice(0, 10);
  }

  function getOrCreateUserId() {
    let uid = localStorage.getItem(USER_ID_KEY);
    if (!uid) {
      uid = `USR-${Math.floor(1000 + Math.random() * 9000)}`;
      localStorage.setItem(USER_ID_KEY, uid);
    }
    return uid;
  }

  function getApprovedUsers() {
    try {
      return JSON.parse(localStorage.getItem(APPROVED_USERS_KEY) || "[]");
    } catch {
      return [];
    }
  }

  function saveApprovedUsers(list) {
    localStorage.setItem(APPROVED_USERS_KEY, JSON.stringify(list));
  }

  function computeActivationCode(uid) {
    let hash = 0;
    for (let i = 0; i < uid.length; i++) {
      hash = (hash * 31 + uid.charCodeAt(i)) % 10000;
    }
    return `CZ-${String(hash).padStart(4, "0")}`;
  }

  function isProActive() {
    if (localStorage.getItem(PRO_KEY) === "1") return true;
    const uid = getOrCreateUserId();
    return getApprovedUsers().includes(uid);
  }

  function getQuotaState() {
    const today = getTodayKey();
    try {
      const raw = JSON.parse(localStorage.getItem(QUOTA_KEY) || "{}");
      if (raw.date === today && typeof raw.used === "number") {
        return raw;
      }
    } catch {
      // ignore
    }
    return { date: today, used: 0 };
  }

  function getRemainingFree() {
    if (isProActive()) return Infinity;
    const q = getQuotaState();
    return Math.max(0, FREE_DAILY_LIMIT - q.used);
  }

  function consumeFreeQuota() {
    if (isProActive()) return true;
    const q = getQuotaState();
    if (q.used >= FREE_DAILY_LIMIT) {
      openPricingModal(true);
      return false;
    }
    q.used += 1;
    localStorage.setItem(QUOTA_KEY, JSON.stringify(q));
    updatePlanUI();
    if (q.used >= FREE_DAILY_LIMIT) {
      setTimeout(() => openPricingModal(true), 450);
    }
    return true;
  }

  function updatePlanUI() {
    const uid = getOrCreateUserId();
    els.menuUserId.textContent = uid;
    els.paymentUserId.textContent = uid;

    if (isProActive()) {
      els.planPill.classList.add("is-pro");
      els.planLabel.textContent = "Doživotní";
      els.planValue.textContent = "PRO";
      els.menuStatusBar.classList.add("is-pro");
      els.menuPlanText.innerHTML = "Doživotní přístup <strong>PRO</strong> je aktivní (77/77 bez limitu)";
      return;
    }

    const rem = getRemainingFree();
    els.planPill.classList.remove("is-pro");
    els.planLabel.textContent = "Zdarma";
    els.planValue.textContent = `${rem} / ${FREE_DAILY_LIMIT}`;
    els.menuStatusBar.classList.remove("is-pro");
    els.menuPlanText.innerHTML = `Tarif Zdarma · zbývá <strong>${rem} / ${FREE_DAILY_LIMIT}</strong> okresů dnes`;
  }

  function openPricingModal(limitReached = false) {
    els.limitReachedBadge.classList.toggle("hidden", !limitReached);
    els.unlockError.classList.add("hidden");
    els.unlockSuccess.classList.toggle("hidden", !isProActive());
    els.pricingModal.classList.remove("hidden");
  }

  function renderAdminUsers() {
    const list = getApprovedUsers();
    els.adminUsersCount.textContent = list.length;
    els.adminUsersList.innerHTML = "";
    if (list.length === 0) {
      els.adminUsersList.innerHTML = '<div class="admin-user-row"><span>Zatím žádní uživatelé</span></div>';
      return;
    }
    for (const uid of list) {
      const row = document.createElement("div");
      row.className = "admin-user-row";
      const code = computeActivationCode(uid);
      row.innerHTML = `<span><code>${uid}</code> · kód: <code>${code}</code></span>`;
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "btn-remove-uid";
      rm.textContent = "Odebrat";
      rm.addEventListener("click", () => {
        saveApprovedUsers(getApprovedUsers().filter((x) => x !== uid));
        renderAdminUsers();
        updatePlanUI();
      });
      row.appendChild(rm);
      els.adminUsersList.appendChild(row);
    }
  }

  // Records (localStorage)
  function loadRecords() {
    try {
      return JSON.parse(localStorage.getItem(RECORDS_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function getRecordKey() {
    const diffPart = state.gameMode === "reverse" ? "reverse" : state.difficulty;
    return `${state.krajFilter}:${diffPart}`;
  }

  function updateRecordBadge() {
    if (state.gameMode === "atlas") {
      els.bestRecordBadge.textContent = "Režim prohlížení";
      return;
    }
    const records = loadRecords();
    const rec = records[getRecordKey()];
    if (rec) {
      els.bestRecordBadge.textContent = `Rekord: ${formatTime(rec.time)} · ${rec.accuracy} %`;
    } else {
      const count = getFilteredOkresy().length;
      els.bestRecordBadge.textContent = `${count} územních jednotek`;
    }
  }

  function maybeSaveRecord(accuracy, timeSec) {
    const key = getRecordKey();
    const records = loadRecords();
    const prev = records[key];
    const isBetter =
      !prev ||
      accuracy > prev.accuracy ||
      (accuracy === prev.accuracy && timeSec < prev.time);

    if (isBetter) {
      records[key] = { accuracy, time: timeSec };
      try {
        localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
      } catch {
        // ignore storage quota errors
      }
      updateRecordBadge();
      return true;
    }
    return false;
  }

  function populateKrajeSelect() {
    const map = new Map();
    for (const ok of state.allOkresy) {
      if (!map.has(ok.nuts3)) {
        map.set(ok.nuts3, { nuts3: ok.nuts3, name: ok.kraj, count: 0 });
      }
      map.get(ok.nuts3).count += 1;
    }
    state.krajeList = Array.from(map.values()).sort((a, b) =>
      a.name.localeCompare(b.name, "cs")
    );

    for (const k of state.krajeList) {
      const opt = document.createElement("option");
      opt.value = k.nuts3;
      opt.textContent = `${k.name} (${k.count})`;
      els.krajSelect.appendChild(opt);
    }
  }

  function getFilteredOkresy() {
    if (state.krajFilter === "ALL") return state.allOkresy;
    return state.allOkresy.filter((ok) => ok.nuts3 === state.krajFilter);
  }

  function renderMap() {
    els.okresyLayer.innerHTML = "";
    els.labelsLayer.innerHTML = "";

    for (const ok of state.allOkresy) {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", ok.d);
      path.setAttribute("class", "okres-path");
      path.dataset.id = ok.id;
      path.dataset.nuts3 = ok.nuts3;
      path.setAttribute("aria-label", ok.name);

      path.addEventListener("click", () => {
        if (state.dragMoved > 5) return;
        handleOkresClick(ok.id);
      });

      path.addEventListener("mouseenter", () => {
        if (state.gameMode === "atlas") {
          els.targetLabel.textContent = ok.kraj;
          els.targetName.textContent = ok.name;
        }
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

  function syncMapAppearance() {
    const forceHardLabels = state.gameMode === "reverse" || state.difficulty === "hard";
    els.svg.classList.toggle("mode-hard", forceHardLabels);
    els.svg.classList.toggle("kraj-colors", state.krajColors);

    const activeIds = new Set(getFilteredOkresy().map((o) => o.id));
    for (const ok of state.allOkresy) {
      const isDimmed = !activeIds.has(ok.id);
      ok.pathEl.classList.toggle("dimmed", isDimmed);
      ok.labelEl.classList.toggle("dimmed", isDimmed);
    }
  }

  function startGame(customIds = null) {
    els.resultModal.classList.add("hidden");
    const basePool = getFilteredOkresy();
    const pool = customIds
      ? customIds.map((id) => state.byId.get(id)).filter(Boolean)
      : basePool;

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

    syncMapAppearance();
    updateRecordBadge();

    if (state.gameMode === "atlas") {
      stopTimer();
      els.statsGroup.classList.add("hidden");
      els.attemptsDots.classList.add("hidden");
      els.reverseOptions.classList.add("hidden");
      els.nextAfterRevealBtn.classList.add("hidden");
      els.targetCard.className = "hud-target atlas-state";
      els.targetLabel.textContent = "Režim Atlas";
      els.targetName.textContent = "Najeď nebo klikni na okres";
      return;
    }

    els.statsGroup.classList.remove("hidden");
    els.attemptsDots.classList.remove("hidden");
    updateStatsUI();
    showCurrentTarget();
    startTimer();
  }

  function buildReverseOptions(target) {
    els.reverseOptions.innerHTML = "";
    const sameKraj = state.allOkresy.filter(
      (o) => o.id !== target.id && o.nuts3 === target.nuts3
    );
    const others = state.allOkresy.filter(
      (o) => o.id !== target.id && o.nuts3 !== target.nuts3
    );
    const distractors = [
      ...shuffle(sameKraj).slice(0, 2),
      ...shuffle(others),
    ].slice(0, 3);

    const choices = shuffle([target, ...distractors]);
    for (const choice of choices) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "rev-opt-btn";
      btn.textContent = choice.name;
      btn.dataset.id = choice.id;
      btn.addEventListener("click", () => handleReverseChoice(choice.id, btn));
      els.reverseOptions.appendChild(btn);
    }
  }

  function showCurrentTarget() {
    if (state.currentIndex >= state.queue.length) {
      finishGame();
      return;
    }

    const target = state.queue[state.currentIndex];
    state.attemptsLeft = MAX_ATTEMPTS;
    state.awaitingNextAfterReveal = false;

    for (const ok of state.allOkresy) {
      ok.pathEl.classList.remove("reverse-target");
    }

    els.targetCard.className = "hud-target";
    els.nextAfterRevealBtn.classList.add("hidden");
    updateAttemptsDots();

    if (state.gameMode === "reverse") {
      els.targetLabel.textContent = `Poznej okres (${target.kraj})`;
      els.targetName.textContent = "Jak se jmenuje zvýrazněný okres?";
      els.reverseOptions.classList.remove("hidden");
      target.pathEl.classList.add("reverse-target");
      buildReverseOptions(target);
    } else {
      els.targetLabel.textContent = "Najdi okres";
      els.targetName.textContent = target.name;
      els.reverseOptions.classList.add("hidden");
    }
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
    const total = state.queue.length || getFilteredOkresy().length;
    const done = state.currentIndex;
    els.statProgress.textContent = `${done} / ${total}`;

    const acc =
      state.totalClicks === 0
        ? 100
        : Math.round((state.correctClicks / state.totalClicks) * 100);
    els.statAccuracy.textContent = `${acc} %`;
  }

  function handleReverseChoice(chosenId, btnEl) {
    if (state.awaitingNextAfterReveal || state.currentIndex >= state.queue.length) return;
    if (!isProActive() && getRemainingFree() <= 0) {
      openPricingModal(true);
      return;
    }
    const target = state.queue[state.currentIndex];
    state.totalClicks += 1;

    if (chosenId === target.id) {
      state.correctClicks += 1;
      if (state.attemptsLeft === MAX_ATTEMPTS) {
        state.firstTryHits += 1;
      }
      btnEl.classList.add("is-correct");
      target.pathEl.classList.remove("reverse-target");
      target.pathEl.classList.add("found");
      target.labelEl.classList.add("label-visible");
      showFeedback(`Správně! ${target.name}`, "is-ok");

      state.currentIndex += 1;
      updateStatsUI();
      consumeFreeQuota();
      showCurrentTarget();
      return;
    }

    state.attemptsLeft -= 1;
    state.mistakeIds.add(target.id);
    btnEl.classList.add("is-wrong");
    btnEl.disabled = true;
    updateAttemptsDots();
    updateStatsUI();

    if (state.attemptsLeft > 0) {
      const pokusWord = state.attemptsLeft === 1 ? "pokus" : "pokusy";
      showFeedback(`Špatně. Zbývají ${state.attemptsLeft} ${pokusWord}.`, "is-err");
    } else {
      state.awaitingNextAfterReveal = true;
      target.pathEl.classList.remove("reverse-target");
      target.pathEl.classList.add("hint-target");
      target.labelEl.classList.add("label-revealed");

      const rightBtn = els.reverseOptions.querySelector(`[data-id="${target.id}"]`);
      if (rightBtn) rightBtn.classList.add("is-hint");

      els.targetCard.classList.add("revealed-state");
      els.nextAfterRevealBtn.classList.remove("hidden");
      showFeedback(`Správná odpověď je ${target.name}.`, "is-hint");
    }
  }

  function handleOkresClick(clickedId) {
    const clicked = state.byId.get(clickedId);
    if (!clicked) return;

    if (state.gameMode === "atlas") {
      for (const ok of state.allOkresy) {
        ok.pathEl.classList.remove("atlas-selected");
      }
      clicked.pathEl.classList.add("atlas-selected");
      els.targetLabel.textContent = clicked.kraj;
      els.targetName.textContent = clicked.name;
      showFeedback(`${clicked.name} — ${clicked.kraj}`, "is-ok");
      return;
    }

    if (state.gameMode === "reverse") return;
    if (state.currentIndex >= state.queue.length) return;
    if (!isProActive() && getRemainingFree() <= 0) {
      openPricingModal(true);
      return;
    }

    const target = state.queue[state.currentIndex];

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
      consumeFreeQuota();
      showCurrentTarget();
      return;
    }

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
    consumeFreeQuota();
    showCurrentTarget();
  }

  function finishGame() {
    stopTimer();
    const total = state.queue.length;
    const acc =
      state.totalClicks === 0
        ? 100
        : Math.round((state.correctClicks / state.totalClicks) * 100);

    const isPracticeSubset = total < getFilteredOkresy().length;
    const isNewRecord = !isPracticeSubset && maybeSaveRecord(acc, state.elapsedSeconds);
    els.newRecordBadge.classList.toggle("hidden", !isNewRecord);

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

  function setDifficulty(diff) {
    state.difficulty = diff;
    els.btnEasy.classList.toggle("active", diff === "easy");
    els.btnHard.classList.toggle("active", diff === "hard");
    syncMapAppearance();
    updateRecordBadge();
  }

  function setGameMode(gm) {
    state.gameMode = gm;
    els.gmFind.classList.toggle("active", gm === "find");
    els.gmReverse.classList.toggle("active", gm === "reverse");
    els.gmAtlas.classList.toggle("active", gm === "atlas");
    els.difficultyGroup.classList.toggle("hidden", gm === "reverse");
    startGame();
  }

  // Pan & Zoom helpers
  function applyTransform() {
    els.viewport.setAttribute(
      "transform",
      `translate(${state.tx.toFixed(2)}, ${state.ty.toFixed(2)}) scale(${state.scale.toFixed(4)})`
    );
  }

  function clientToSvg(clientX, clientY) {
    const rect = els.svg.getBoundingClientRect();
    const viewBoxW = 1200;
    const viewBoxH = 700;
    const svgScale = Math.min(rect.width / viewBoxW, rect.height / viewBoxH);
    const offsetX = (rect.width - viewBoxW * svgScale) / 2;
    const offsetY = (rect.height - viewBoxH * svgScale) / 2;
    return {
      x: (clientX - rect.left - offsetX) / svgScale,
      y: (clientY - rect.top - offsetY) / svgScale,
      svgScale,
    };
  }

  function zoomAt(factor, clientX, clientY) {
    const pt = clientToSvg(clientX, clientY);
    const newScale = Math.max(1, Math.min(8, state.scale * factor));
    const ratio = newScale / state.scale;

    state.tx = pt.x - (pt.x - state.tx) * ratio;
    state.ty = pt.y - (pt.y - state.ty) * ratio;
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
    els.btnStartPractice.addEventListener("click", () => {
      els.mainMenuScreen.classList.add("hidden");
      startGame();
    });
    els.btnMainMenu.addEventListener("click", () => {
      stopTimer();
      updatePlanUI();
      els.mainMenuScreen.classList.remove("hidden");
    });
    els.btnOpenPricing.addEventListener("click", () => openPricingModal(false));
    els.planPill.addEventListener("click", () => openPricingModal(false));
    els.btnClosePricing.addEventListener("click", () => {
      els.pricingModal.classList.add("hidden");
    });

    els.btnPay50.addEventListener("click", () => {
      els.paymentUserId.textContent = getOrCreateUserId();
      els.userIdBox.classList.remove("hidden");
    });

    els.btnCopyUserId.addEventListener("click", async () => {
      const uid = getOrCreateUserId();
      try {
        await navigator.clipboard.writeText(uid);
        els.btnCopyUserId.textContent = "Zkopírováno!";
        setTimeout(() => {
          els.btnCopyUserId.textContent = "Kopírovat";
        }, 1600);
      } catch {
        els.btnCopyUserId.textContent = uid;
      }
    });

    els.btnUnlockCode.addEventListener("click", () => {
      const code = els.accessCodeInput.value.trim().toUpperCase();
      const uid = getOrCreateUserId();
      const expectedCode = computeActivationCode(uid);
      if (code === expectedCode) {
        localStorage.setItem(PRO_KEY, "1");
        els.unlockError.classList.add("hidden");
        els.unlockSuccess.classList.remove("hidden");
        els.limitReachedBadge.classList.add("hidden");
        updatePlanUI();
      } else {
        els.unlockSuccess.classList.add("hidden");
        els.unlockError.classList.remove("hidden");
      }
    });

    els.gmFind.addEventListener("click", () => setGameMode("find"));
    els.gmReverse.addEventListener("click", () => setGameMode("reverse"));
    els.gmAtlas.addEventListener("click", () => setGameMode("atlas"));

    els.btnEasy.addEventListener("click", () => setDifficulty("easy"));
    els.btnHard.addEventListener("click", () => setDifficulty("hard"));

    els.krajSelect.addEventListener("change", () => {
      state.krajFilter = els.krajSelect.value;
      startGame();
    });

    els.btnKrajColors.addEventListener("click", () => {
      state.krajColors = !state.krajColors;
      els.btnKrajColors.classList.toggle("active", state.krajColors);
      els.btnKrajColors.setAttribute("aria-pressed", String(state.krajColors));
      syncMapAppearance();
    });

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

    const activePointers = new Map();
    let pinchState = null;

    function beginSinglePan(pt) {
      state.isDragging = true;
      state.dragStartX = pt.clientX;
      state.dragStartY = pt.clientY;
      state.dragStartTx = state.tx;
      state.dragStartTy = state.ty;
      els.svg.classList.add("dragging");
    }

    function beginPinch() {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return;
      const [p1, p2] = pts;
      const dist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
      const midClientX = (p1.clientX + p2.clientX) / 2;
      const midClientY = (p1.clientY + p2.clientY) / 2;
      pinchState = {
        startDist: Math.max(dist, 1),
        startMidSvg: clientToSvg(midClientX, midClientY),
        startScale: state.scale,
        startTx: state.tx,
        startTy: state.ty,
      };
      state.isDragging = false;
      state.dragMoved = 999;
      els.svg.classList.remove("dragging");
    }

    els.svg.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

      if (activePointers.size === 1) {
        state.dragMoved = 0;
        pinchState = null;
        beginSinglePan({ clientX: e.clientX, clientY: e.clientY });
      } else if (activePointers.size === 2) {
        beginPinch();
      }
    });

    window.addEventListener("pointermove", (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

      if (activePointers.size === 2 && pinchState) {
        const [p1, p2] = Array.from(activePointers.values());
        const dist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
        const midSvg = clientToSvg(
          (p1.clientX + p2.clientX) / 2,
          (p1.clientY + p2.clientY) / 2
        );
        const newScale = Math.max(
          1,
          Math.min(8, pinchState.startScale * (dist / pinchState.startDist))
        );
        const ratio = newScale / pinchState.startScale;

        state.scale = newScale;
        state.tx = midSvg.x - (pinchState.startMidSvg.x - pinchState.startTx) * ratio;
        state.ty = midSvg.y - (pinchState.startMidSvg.y - pinchState.startTy) * ratio;

        if (state.scale <= 1.01) {
          state.scale = 1;
          state.tx = 0;
          state.ty = 0;
        }
        applyTransform();
        return;
      }

      if (activePointers.size === 1 && state.isDragging) {
        const dx = e.clientX - state.dragStartX;
        const dy = e.clientY - state.dragStartY;
        state.dragMoved = Math.max(state.dragMoved, Math.hypot(dx, dy));

        if (state.scale > 1) {
          const { svgScale } = clientToSvg(e.clientX, e.clientY);
          state.tx = state.dragStartTx + dx / svgScale;
          state.ty = state.dragStartTy + dy / svgScale;
          applyTransform();
        }
      }
    });

    function endPointer(e) {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.delete(e.pointerId);

      if (activePointers.size === 1) {
        pinchState = null;
        const remaining = Array.from(activePointers.values())[0];
        beginSinglePan(remaining);
        state.dragMoved = 999;
      } else if (activePointers.size === 0) {
        pinchState = null;
        state.isDragging = false;
        els.svg.classList.remove("dragging");
      }
    }

    window.addEventListener("pointerup", endPointer);
    window.addEventListener("pointercancel", endPointer);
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

    populateKrajeSelect();
    renderMap();
    bindEvents();
    updatePlanUI();
    setDifficulty("easy");
    setGameMode("find");
  }

  init();
})();
