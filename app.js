(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const MAX_ATTEMPTS = 3;
  const RECORDS_KEY = "cz_okresy_records_v1";

  const state = {
    allOkresy: [],
    byId: new Map(),
    krajeList: [], // [{ nuts3, name, count }]
    gameMode: "find", // "find" | "reverse" | "atlas"
    difficulty: "easy", // "easy" | "hard"
    krajFilter: "ALL", // "ALL" | nuts3
    krajColors: false,
    showCities: true,
    satelit: false,
    mercator: null,
    lastSatZoom: null,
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
    mapStage: document.getElementById("mapStage"),
    mapZoomLayer: document.getElementById("mapZoomLayer"),
    satTilesLayer: document.getElementById("satTilesLayer"),
    okresyLayer: document.getElementById("okresyLayer"),
    czBorderPath: document.getElementById("czBorderPath"),
    citiesLayer: document.getElementById("citiesLayer"),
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
    gmCity: document.getElementById("gmCity"),
    gmReverse: document.getElementById("gmReverse"),
    gmAtlas: document.getElementById("gmAtlas"),
    difficultyGroup: document.getElementById("difficultyGroup"),
    btnEasy: document.getElementById("btnEasy"),
    btnHard: document.getElementById("btnHard"),
    krajSelect: document.getElementById("krajSelect"),
    btnKrajColors: document.getElementById("btnKrajColors"),
    btnShowCities: document.getElementById("btnShowCities"),
    btnSatelit: document.getElementById("btnSatelit"),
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
    // Menu
    mainMenuScreen: document.getElementById("mainMenuScreen"),
    btnStartPractice: document.getElementById("btnStartPractice"),
    btnMainMenu: document.getElementById("btnMainMenu"),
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
    els.citiesLayer.innerHTML = "";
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

      if (ok.city) {
        const cg = document.createElementNS(SVG_NS, "g");
        cg.setAttribute("class", "city-group");

        const hit = document.createElementNS(SVG_NS, "circle");
        hit.setAttribute("cx", ok.city.x);
        hit.setAttribute("cy", ok.city.y);
        hit.setAttribute("r", "8.5");
        hit.setAttribute("class", "city-hit");
        hit.addEventListener("click", (e) => {
          e.stopPropagation();
          if (state.dragMoved > 5) return;
          handleCityClick(ok.id);
        });
        cg.appendChild(hit);

        const dot = document.createElementNS(SVG_NS, "circle");
        dot.setAttribute("cx", ok.city.x);
        dot.setAttribute("cy", ok.city.y);
        dot.setAttribute("r", "3.4");
        dot.setAttribute("class", "city-dot");
        cg.appendChild(dot);

        const cityText = document.createElementNS(SVG_NS, "text");
        cityText.setAttribute("x", ok.city.x);
        cityText.setAttribute("y", ok.city.y + 8.8);
        cityText.setAttribute("class", "city-label");
        cityText.textContent =
          ok.city.name === "Brandýs nad Labem-Stará Boleslav"
            ? "Brandýs n. L."
            : ok.city.name;
        cg.appendChild(cityText);

        ok.cityGroupEl = cg;
        els.citiesLayer.appendChild(cg);
      }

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

  const satTileCache = new Map();
  let commitTimer = null;
  const committedView = { scale: 1, tx: 0, ty: 0 };

  function layoutMapBox() {
    const rect = els.mapStage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const s = Math.min(rect.width / 1200, rect.height / 700);
    const w = 1200 * s;
    const h = 700 * s;
    const left = (rect.width - w) / 2;
    const top = (rect.height - h) / 2;
    state.boxRect = {
      left,
      top,
      w,
      h,
      s,
      stageW: rect.width,
      stageH: rect.height,
    };
    commitView();
  }

  function getSatTileElement(z, tx, ty) {
    const key = `${z}/${tx}/${ty}`;
    if (satTileCache.has(key)) {
      return satTileCache.get(key);
    }
    const img = document.createElement("img");
    img.className = "sat-tile-img";
    img.alt = "";
    img.decoding = "async";
    img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
    satTileCache.set(key, img);
    return img;
  }

  function renderSatelliteTiles() {
    if (!state.satelit || !state.mercator || !state.boxRect) return;

    const z =
      committedView.scale >= 5.0
        ? 11
        : committedView.scale >= 2.8
          ? 10
          : committedView.scale >= 1.5
            ? 9
            : 8;
    const { minNx, minNy, scale, xOffset, yOffset } = state.mercator;
    const box = state.boxRect;

    const visLeft = Math.max(
      0,
      (-committedView.tx / committedView.scale - box.left) / box.s
    );
    const visTop = Math.max(
      0,
      (-committedView.ty / committedView.scale - box.top) / box.s
    );
    const visRight = Math.min(
      1200,
      ((box.stageW - committedView.tx) / committedView.scale - box.left) / box.s
    );
    const visBottom = Math.min(
      700,
      ((box.stageH - committedView.ty) / committedView.scale - box.top) / box.s
    );

    const n = Math.pow(2, z);
    const nx0 = (visLeft - xOffset) / scale + minNx;
    const nx1 = (visRight - xOffset) / scale + minNx;
    const ny0 = (visTop - yOffset) / scale + minNy;
    const ny1 = (visBottom - yOffset) / scale + minNy;

    const txMin = Math.max(0, Math.floor(nx0 * n) - 1);
    const txMax = Math.min(n - 1, Math.floor(nx1 * n) + 1);
    const tyMin = Math.max(0, Math.floor(ny0 * n) - 1);
    const tyMax = Math.min(n - 1, Math.floor(ny1 * n) + 1);

    const frag = document.createDocumentFragment();
    const pxPerSvg = box.s * committedView.scale;

    for (let tx = txMin; tx <= txMax; tx++) {
      for (let ty = tyMin; ty <= tyMax; ty++) {
        const svgX = (tx / n - minNx) * scale + xOffset;
        const svgY = (ty / n - minNy) * scale + yOffset;
        const svgW = (1 / n) * scale;
        const svgH = (1 / n) * scale;

        const img = getSatTileElement(z, tx, ty);
        img.style.left = `${(committedView.tx + (box.left + svgX * box.s) * committedView.scale).toFixed(1)}px`;
        img.style.top = `${(committedView.ty + (box.top + svgY * box.s) * committedView.scale).toFixed(1)}px`;
        img.style.width = `${(svgW * pxPerSvg + 1).toFixed(1)}px`;
        img.style.height = `${(svgH * pxPerSvg + 1).toFixed(1)}px`;
        frag.appendChild(img);
      }
    }
    els.satTilesLayer.replaceChildren(frag);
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
    const forceHardLabels =
      state.gameMode === "reverse" || state.difficulty === "hard";
    els.svg.classList.toggle("mode-hard", forceHardLabels);
    els.svg.classList.toggle("city-quiz-mode", state.gameMode === "city");
    els.svg.classList.toggle("kraj-colors", state.krajColors);
    els.svg.classList.toggle("sat-mode", state.satelit);
    els.satTilesLayer.classList.toggle("hidden", !state.satelit);
    els.czBorderPath.classList.toggle("hidden", !state.satelit);
    els.citiesLayer.classList.toggle("hidden", !state.showCities);

    if (state.satelit) {
      renderSatelliteTiles();
    }

    const activeIds = new Set(getFilteredOkresy().map((o) => o.id));
    for (const ok of state.allOkresy) {
      const isDimmed = !activeIds.has(ok.id);
      ok.pathEl.classList.toggle("dimmed", isDimmed);
      ok.labelEl.classList.toggle("dimmed", isDimmed);
      if (ok.cityGroupEl) {
        ok.cityGroupEl.classList.toggle("dimmed", isDimmed);
      }
    }
  }

  function startGame(customIds = null) {
    els.resultModal.classList.add("hidden");
    const basePool =
      state.gameMode === "city"
        ? getFilteredOkresy().filter((o) => o.city !== null)
        : getFilteredOkresy();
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
      if (ok.cityGroupEl) {
        ok.cityGroupEl.className.baseVal = "city-group";
      }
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
    } else if (state.gameMode === "city") {
      els.targetLabel.textContent = "Najdi město";
      els.targetName.textContent = target.city ? target.city.name : target.name;
      els.reverseOptions.classList.add("hidden");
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

  function handleCityClick(clickedId) {
    if (state.gameMode !== "city") return;
    if (state.currentIndex >= state.queue.length) return;

    const target = state.queue[state.currentIndex];
    const clicked = state.byId.get(clickedId);
    if (!clicked || !clicked.cityGroupEl) return;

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
      target.cityGroupEl.classList.add("city-found");
      const cname = target.city ? target.city.name : target.name;
      showFeedback(`Správně! ${cname} (${target.kraj})`, "is-ok");

      state.currentIndex += 1;
      updateStatsUI();
      showCurrentTarget();
      return;
    }

    state.attemptsLeft -= 1;
    state.mistakeIds.add(target.id);
    updateAttemptsDots();
    updateStatsUI();

    clicked.cityGroupEl.classList.add("city-wrong");
    setTimeout(() => {
      clicked.cityGroupEl.classList.remove("city-wrong");
    }, 550);

    const wrongName = clicked.city ? clicked.city.name : clicked.name;
    if (state.attemptsLeft > 0) {
      const pokusWord = state.attemptsLeft === 1 ? "pokus" : "pokusy";
      showFeedback(
        `To je ${wrongName}. Zbývají ${state.attemptsLeft} ${pokusWord}.`,
        "is-err"
      );
    } else {
      state.awaitingNextAfterReveal = true;
      state.revealedIds.add(target.id);
      if (target.cityGroupEl) {
        target.cityGroupEl.classList.add("city-hint");
      }
      els.targetCard.classList.add("revealed-state");
      els.nextAfterRevealBtn.classList.remove("hidden");
      const rightName = target.city ? target.city.name : target.name;
      showFeedback(
        `Nápověda: ${rightName} je zvýrazněné žlutě. Klikni na bod nebo na „Další okres“.`,
        "is-hint"
      );
    }
  }

  function advanceToNext() {
    const target = state.queue[state.currentIndex];
    if (target) {
      target.pathEl.classList.remove("hint-target");
      target.pathEl.classList.add("revealed");
      if (target.cityGroupEl) {
        target.cityGroupEl.classList.remove("city-hint");
        target.cityGroupEl.classList.add("city-revealed");
      }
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

  function setShowCities(show) {
    state.showCities = show;
    els.btnShowCities.classList.toggle("active", show);
    els.btnShowCities.setAttribute("aria-pressed", String(show));
    syncMapAppearance();
  }

  function setDifficulty(diff) {
    state.difficulty = diff;
    els.btnEasy.classList.toggle("active", diff === "easy");
    els.btnHard.classList.toggle("active", diff === "hard");
    if (state.gameMode === "city") {
      setShowCities(true);
    } else if (diff === "hard" && state.gameMode !== "atlas") {
      setShowCities(false);
    } else if (diff === "easy") {
      setShowCities(true);
    } else {
      syncMapAppearance();
    }
    updateRecordBadge();
  }

  function setGameMode(gm) {
    state.gameMode = gm;
    els.gmFind.classList.toggle("active", gm === "find");
    els.gmCity.classList.toggle("active", gm === "city");
    els.gmReverse.classList.toggle("active", gm === "reverse");
    els.gmAtlas.classList.toggle("active", gm === "atlas");
    els.difficultyGroup.classList.toggle("hidden", gm === "reverse");
    if (gm === "reverse") {
      setShowCities(false);
    } else if (gm === "atlas" || gm === "city") {
      setShowCities(true);
    }
    startGame();
  }

  // Pan & Zoom helpers: 60fps GPU translate3d during gesture, then razor-sharp viewBox commit
  function commitView() {
    if (!state.boxRect) return;
    committedView.scale = state.scale;
    committedView.tx = state.tx;
    committedView.ty = state.ty;

    els.mapZoomLayer.style.transform = "translate3d(0px, 0px, 0) scale(1)";

    const { left, top, s, stageW, stageH } = state.boxRect;
    const vbX = (-committedView.tx / committedView.scale - left) / s;
    const vbY = (-committedView.ty / committedView.scale - top) / s;
    const vbW = stageW / (committedView.scale * s);
    const vbH = stageH / (committedView.scale * s);
    els.svg.setAttribute(
      "viewBox",
      `${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`
    );

    if (state.satelit) {
      renderSatelliteTiles();
    }
  }

  function applyTransform(immediateCommit = false) {
    if (immediateCommit) {
      clearTimeout(commitTimer);
      commitView();
      return;
    }

    const relScale = state.scale / committedView.scale;
    const relTx = state.tx - committedView.tx * relScale;
    const relTy = state.ty - committedView.ty * relScale;
    els.mapZoomLayer.style.transform = `translate3d(${relTx.toFixed(1)}px, ${relTy.toFixed(1)}px, 0) scale(${relScale.toFixed(4)})`;

    clearTimeout(commitTimer);
    commitTimer = setTimeout(commitView, 95);
  }

  function clientToStage(clientX, clientY) {
    const rect = els.mapStage.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  }

  function zoomAt(factor, clientX, clientY, immediate = false) {
    const pt = clientToStage(clientX, clientY);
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
    applyTransform(immediate);
  }

  function resetZoom() {
    state.scale = 1;
    state.tx = 0;
    state.ty = 0;
    applyTransform(true);
  }

  function bindEvents() {
    els.btnStartPractice.addEventListener("click", () => {
      els.mainMenuScreen.classList.add("hidden");
      layoutMapBox();
      startGame();
    });
    els.btnMainMenu.addEventListener("click", () => {
      stopTimer();
      els.mainMenuScreen.classList.remove("hidden");
    });

    els.gmFind.addEventListener("click", () => setGameMode("find"));
    els.gmCity.addEventListener("click", () => setGameMode("city"));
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

    els.btnShowCities.addEventListener("click", () => {
      setShowCities(!state.showCities);
    });

    els.btnSatelit.addEventListener("click", () => {
      state.satelit = !state.satelit;
      els.btnSatelit.classList.toggle("active", state.satelit);
      els.btnSatelit.setAttribute("aria-pressed", String(state.satelit));
      if (state.satelit) state.lastSatZoom = null;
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
      const rect = els.mapStage.getBoundingClientRect();
      zoomAt(1.35, rect.left + rect.width / 2, rect.top + rect.height / 2, true);
    });
    els.zoomOut.addEventListener("click", () => {
      const rect = els.mapStage.getBoundingClientRect();
      zoomAt(1 / 1.35, rect.left + rect.width / 2, rect.top + rect.height / 2, true);
    });
    els.zoomReset.addEventListener("click", resetZoom);

    window.addEventListener("resize", layoutMapBox);

    els.mapStage.addEventListener(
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
      els.mapStage.classList.add("dragging");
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
        startMid: clientToStage(midClientX, midClientY),
        startScale: state.scale,
        startTx: state.tx,
        startTy: state.ty,
      };
      state.isDragging = false;
      state.dragMoved = 999;
      els.mapStage.classList.remove("dragging");
      els.svg.classList.remove("dragging");
    }

    els.mapStage.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".zoom-controls, .map-legend")) return;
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
        const mid = clientToStage(
          (p1.clientX + p2.clientX) / 2,
          (p1.clientY + p2.clientY) / 2
        );
        const newScale = Math.max(
          1,
          Math.min(8, pinchState.startScale * (dist / pinchState.startDist))
        );
        const ratio = newScale / pinchState.startScale;

        state.scale = newScale;
        state.tx = mid.x - (pinchState.startMid.x - pinchState.startTx) * ratio;
        state.ty = mid.y - (pinchState.startMid.y - pinchState.startTy) * ratio;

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
          state.tx = state.dragStartTx + dx;
          state.ty = state.dragStartTy + dy;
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
        els.mapStage.classList.remove("dragging");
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
    state.mercator = data.mercator || null;
    if (data.borderPath && els.czBorderPath) {
      els.czBorderPath.setAttribute("d", data.borderPath);
    }
    for (const ok of state.allOkresy) {
      state.byId.set(ok.id, ok);
    }

    populateKrajeSelect();
    layoutMapBox();
    renderMap();
    bindEvents();
    setDifficulty("easy");
    setGameMode("find");
  }

  init();
})();
