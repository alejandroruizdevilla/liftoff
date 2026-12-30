window.Arcade = (function () {
  const tt = (k, v) => (window.I18n ? window.I18n.t(k, v) : k);

  const BEST_LANDER = "liftoff_arcade_lander_best";
  const BEST_SLING = "liftoff_arcade_sling_best";
  const BEST_METEORS = "liftoff_arcade_meteors_best";
  const BEST_DEBRIS = "liftoff_arcade_debris_best";

  const NAME_KEY = {
    lander: "arcade.lander.name",
    slingshot: "arcade.sling.name",
    meteors: "arcade.meteors.name",
    debris: "arcade.debris.name"
  };
  const HINT_KEY = {
    lander: "game.hint.lander",
    slingshot: "game.hint.sling",
    meteors: "game.hint.meteors",
    debris: "game.hint.debris"
  };
  // On-screen hold buttons per game (keyboard works everywhere)
  const CTLS = {
    lander: ["left", "up", "right"],
    meteors: ["left", "right"],
    debris: ["left", "up", "right", "fire"]
  };
  const CTL_KEY = { left: "game.ctl.left", up: "game.ctl.up", right: "game.ctl.right", fire: "game.ctl.fire" };
  const CTL_GLYPH = { left: "◀", up: "▲", right: "▶", fire: "●" };

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.body).getPropertyValue(name).trim();
    return v || fallback;
  }

  let openId = null;
  let game = null; // { stop() } of the running game
  let restoreFocus = null;
  let untrap = null;

  function best(key) {
    const v = parseInt(localStorage.getItem(key) || "", 10);
    return Number.isFinite(v) ? v : null;
  }
  function saveBest(key, value, lowerIsBetter) {
    const b = best(key);
    if (b === null || (lowerIsBetter ? value < b : value > b)) {
      localStorage.setItem(key, String(value));
      renderCardBests();
      return true;
    }
    return false;
  }

  function renderCardBests() {
    const bl = document.getElementById("bestLander");
    const bs = document.getElementById("bestSling");
    const bm = document.getElementById("bestMeteors");
    const bd = document.getElementById("bestDebris");
    const l = best(BEST_LANDER), s = best(BEST_SLING), m = best(BEST_METEORS), d = best(BEST_DEBRIS);
    if (bl) { bl.hidden = l === null; bl.textContent = l === null ? "" : tt("arcade.best") + " · " + l; }
    if (bs) { bs.hidden = s === null; bs.textContent = s === null ? "" : tt("arcade.best") + " · " + s + " 🚀"; }
    if (bm) { bm.hidden = m === null; bm.textContent = m === null ? "" : tt("arcade.best") + " · " + m; }
    if (bd) { bd.hidden = d === null; bd.textContent = d === null ? "" : tt("arcade.best") + " · " + d; }
  }

  // ---------- modal shell ----------
  function open(id) {
    if (openId === id) return;
    if (game) { game.stop(); game = null; }
    openId = id;
    const gameName = tt(NAME_KEY[id]);
    const ctls = CTLS[id] || [];
    const modal = document.getElementById("arcadeModal");
    restoreFocus = window.A11y ? window.A11y.remember() : null;
    modal.innerHTML = `
      <div class="quiz-backdrop" data-close></div>
      <div class="quiz-panel arcade-panel" role="dialog" aria-modal="true" aria-label="${gameName}">
        <button class="quiz-close" data-close>${tt("game.close")} ✕</button>
        <div class="quiz-head">
          <div class="quiz-eyebrow">${gameName}</div>
        </div>
        <canvas class="arcade-canvas" id="arcadeCanvas" width="820" height="520" role="img" aria-label="${gameName}" aria-describedby="arcadeHint"></canvas>
        <div class="arcade-bar">
          <span class="arcade-hint" id="arcadeHint" data-hint>${tt(HINT_KEY[id])}</span>
          <div class="arcade-actions">
            <button class="btn" data-retry hidden><span data-retry-label>${tt("game.retry")}</span> <span class="arrow" aria-hidden="true">↻</span></button>
            <button class="btn primary" data-next hidden><span data-next-label>${tt("game.next")}</span> <span class="arrow" aria-hidden="true">→</span></button>
          </div>
        </div>
        ${ctls.length ? `
        <div class="lander-controls">
          ${ctls.map(c => `<button class="lander-btn${c === "up" || c === "fire" ? " thrust" : ""}" data-ctl="${c}" aria-label="${tt(CTL_KEY[c])}">${CTL_GLYPH[c]}</button>`).join("")}
        </div>` : ""}
      </div>
    `;
    modal.classList.add("active");
    document.body.style.overflow = "hidden";
    if (window.A11y) {
      untrap = window.A11y.trap(modal);
      window.A11y.focusPanel(modal, ".quiz-panel");
    }

    modal.querySelectorAll("[data-close]").forEach(el => el.addEventListener("click", () => {
      if (window.LFAudio) window.LFAudio.click();
      if (location.hash.startsWith("#/arcade")) history.pushState(null, "", "#");
      close();
    }));

    const canvas = modal.querySelector("#arcadeCanvas");
    const starters = { lander: startLander, slingshot: startSling, meteors: startMeteors, debris: startDebris };
    game = starters[id](canvas, modal);
    if (window.LFAudio) { window.LFAudio.resume(); window.LFAudio.click(); }
  }

  function close() {
    if (!openId) return;
    openId = null;
    if (game) { game.stop(); game = null; }
    const modal = document.getElementById("arcadeModal");
    modal.classList.remove("active");
    modal.innerHTML = "";
    document.body.style.overflow = "";
    if (untrap) { untrap(); untrap = null; }
    if (restoreFocus) { restoreFocus(); restoreFocus = null; }
  }

  // ==================================================================
  // LUNAR LANDER
  // ==================================================================
  function startLander(canvas, modal) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    const CYAN = cssVar("--cyan", "#5ae0ff"), ORANGE = cssVar("--orange", "#ff6a1f");
    const GREEN = cssVar("--green", "#6effa8"), RED = cssVar("--red", "#ff5570");
    const INK = cssVar("--ink", "#eef2ff"), DIM = cssVar("--ink-dim", "#8a93c2");

    const G = 24, THRUST = 64, ROT = 2.8, FUEL_BURN = 13;
    const backdrop = window.Render.sky(W, H, { hue: 232 });
    const earth = window.Render.earth(46);
    let ground;

    let terrain, padX0, padX1, padY, ship, over, raf = 0, last = 0;
    const keys = { left: false, right: false, up: false };

    function reset() {
      // random-walk terrain with one flat, highlighted pad
      terrain = [];
      const seg = 41, step = W / (seg - 1);
      let y = H * (0.72 + Math.random() * 0.1);
      const padStart = 8 + Math.floor(Math.random() * (seg - 16));
      for (let i = 0; i < seg; i++) {
        if (i > padStart && i <= padStart + 3) { terrain.push({ x: i * step, y: terrain[i - 1].y }); continue; }
        y += (Math.random() - 0.5) * 66;
        y = Math.max(H * 0.55, Math.min(H * 0.93, y));
        terrain.push({ x: i * step, y });
      }
      padX0 = terrain[padStart].x; padX1 = terrain[padStart + 3].x; padY = terrain[padStart].y;
      ground = paintGround();
      ship = { x: W * 0.3, y: 64, vx: 26, vy: 0, a: 0, fuel: 100 };
      over = null;
      setButtons();
    }

    function heightAt(x) {
      const step = W / (terrain.length - 1);
      const i = Math.max(0, Math.min(terrain.length - 2, Math.floor(x / step)));
      const t = (x - terrain[i].x) / step;
      return terrain[i].y + (terrain[i + 1].y - terrain[i].y) * t;
    }

    // Ridge of distant mountains, then the cratered surface itself
    function paintGround() {
      const c = document.createElement("canvas");
      c.width = W; c.height = H;
      const g = c.getContext("2d");
      g.fillStyle = "#171c34";
      g.beginPath(); g.moveTo(0, H);
      for (let x = 0, y = H * 0.66; x <= W + 40; x += 40) {
        y = Math.max(H * 0.56, Math.min(H * 0.74, y + (Math.random() - 0.5) * 44));
        g.lineTo(x, y);
      }
      g.lineTo(W, H); g.closePath(); g.fill();

      g.beginPath(); g.moveTo(0, H);
      terrain.forEach(p => g.lineTo(p.x, p.y));
      g.lineTo(W, H); g.closePath();
      const rock = g.createLinearGradient(0, H * 0.55, 0, H);
      rock.addColorStop(0, "#9a9db0");
      rock.addColorStop(0.45, "#50546c");
      rock.addColorStop(1, "#1c1f32");
      g.fillStyle = rock;
      g.fill();
      g.save();
      g.clip();
      for (let i = 0; i < 900; i++) {
        g.fillStyle = Math.random() < 0.5 ? "rgba(0,0,0,0.22)" : "rgba(255,255,255,0.14)";
        g.fillRect(Math.random() * W, H * 0.55 + Math.random() * H * 0.45, 2, 1.5);
      }
      for (let i = 0; i < 26; i++) {
        const x = Math.random() * W, y = heightAt(x) + 10 + Math.random() * 70, r = 4 + Math.random() * 15;
        g.fillStyle = "rgba(8,10,24,0.4)";
        g.beginPath(); g.ellipse(x, y, r, r * 0.36, 0, 0, 7); g.fill();
        g.strokeStyle = "rgba(225,230,255,0.3)"; g.lineWidth = 1.2;
        g.beginPath(); g.ellipse(x, y, r, r * 0.36, 0, 0, Math.PI); g.stroke();
      }
      g.restore();

      g.strokeStyle = "rgba(225,232,255,0.75)";
      g.lineWidth = 1.5;
      g.beginPath();
      terrain.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.stroke();

      // landing deck with hazard stripes
      g.fillStyle = "#2b3154";
      g.fillRect(padX0, padY - 1, padX1 - padX0, 8);
      g.fillStyle = "#ffd966";
      for (let x = padX0 + 3; x < padX1 - 6; x += 12) g.fillRect(x, padY + 2, 6, 3);
      g.fillStyle = GREEN;
      g.fillRect(padX0, padY - 2, padX1 - padX0, 3);
      return c;
    }

    function setButtons() {
      const retry = modal.querySelector("[data-retry]");
      retry.hidden = !over;
      modal.querySelector("[data-next]").hidden = true;
    }

    function finish() {
      const onPad = ship.x >= padX0 + 6 && ship.x <= padX1 - 6;
      const soft = Math.abs(ship.vx) < 16 && ship.vy < 26 && Math.abs(ship.a) < 0.3;
      if (onPad && soft) {
        const score = Math.round(ship.fuel * 8 + 200 + Math.max(0, 26 - ship.vy) * 6);
        const isBest = saveBest(BEST_LANDER, score, false);
        over = { key: "game.landed", good: true, score, isBest };
        if (window.LFAudio) window.LFAudio.beep && window.LFAudio.beep({ freq: 880, dur: 0.15, vol: 0.2 });
      } else {
        over = { key: onPad ? "game.hard" : "game.crash", good: false };
      }
      setButtons();
    }

    function tick(ts) {
      const dt = Math.min(0.04, (ts - last) / 1000 || 0.016);
      last = ts;
      if (!over) {
        if (keys.left) ship.a -= ROT * dt;
        if (keys.right) ship.a += ROT * dt;
        ship.a = Math.max(-1.4, Math.min(1.4, ship.a));
        const thrusting = keys.up && ship.fuel > 0;
        if (thrusting) {
          ship.vx += Math.sin(ship.a) * THRUST * dt;
          ship.vy -= Math.cos(ship.a) * THRUST * dt;
          ship.fuel = Math.max(0, ship.fuel - FUEL_BURN * dt);
        }
        ship.vy += G * dt;
        ship.x += ship.vx * dt;
        ship.y += ship.vy * dt;
        if (ship.x < 8) { ship.x = 8; ship.vx = Math.abs(ship.vx) * 0.4; }
        if (ship.x > W - 8) { ship.x = W - 8; ship.vx = -Math.abs(ship.vx) * 0.4; }
        if (ship.y < 12) { ship.y = 12; ship.vy = Math.max(0, ship.vy); }
        if (ship.y + 13 >= heightAt(ship.x)) { ship.y = heightAt(ship.x) - 13; finish(); }
      }
      draw(keys.up && ship.fuel > 0 && !over);
      raf = requestAnimationFrame(tick);
    }

    function draw(thrusting) {
      ctx.drawImage(backdrop, 0, 0);
      ctx.drawImage(earth, W - 160, 36);

      ctx.drawImage(ground, 0, 0);

      // pad beacons
      const lit = Math.floor(Date.now() / 450) % 2 === 0;
      for (const x of [padX0, padX1]) {
        window.Render.glow(ctx, x, padY - 8, lit ? 13 : 7, "rgba(110,255,168,0.7)");
        ctx.fillStyle = GREEN;
        ctx.beginPath(); ctx.arc(x, padY - 8, 2.2, 0, 7); ctx.fill();
      }
      ctx.font = "10px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText("▼", (padX0 + padX1) / 2, padY - 26 + Math.sin(Date.now() / 300) * 4);

      // exhaust kicks up dust close to the ground
      const floor = heightAt(ship.x);
      if (thrusting && floor - ship.y < 90) {
        ctx.fillStyle = "rgba(190,195,215,0.45)";
        for (let i = 0; i < 16; i++) {
          const dx = (Math.random() - 0.5) * 70;
          ctx.beginPath(); ctx.arc(ship.x + dx, heightAt(ship.x + dx) - Math.random() * 9, Math.random() * 2.2 + 0.5, 0, 7); ctx.fill();
        }
      }

      ctx.save();
      ctx.translate(ship.x, ship.y);
      ctx.rotate(ship.a);
      window.Render.rocket(ctx, { accent: ORANGE, thrust: thrusting, legs: true });
      ctx.restore();

      // HUD (drawn in-canvas so it re-translates automatically)
      ctx.textAlign = "left";
      ctx.font = "12px 'JetBrains Mono', monospace";
      const vs = ship.vy * 0.5, hs = ship.vx * 0.5, alt = Math.max(0, (heightAt(ship.x) - ship.y - 13) * 0.5);
      ctx.fillStyle = DIM;
      ctx.fillText(tt("game.fuel"), 16, 24);
      ctx.fillText(tt("game.vspeed"), 16, 44);
      ctx.fillText(tt("game.hspeed"), 16, 64);
      ctx.fillText(tt("game.alt"), 16, 84);
      ctx.fillStyle = ship.fuel < 25 ? RED : INK;
      ctx.fillRect(90, 16, ship.fuel * 1.1, 8);
      ctx.strokeStyle = DIM; ctx.lineWidth = 1; ctx.strokeRect(90, 16, 110, 8);
      ctx.fillStyle = Math.abs(vs) > 13 ? RED : GREEN;
      ctx.fillText(vs.toFixed(1) + " m/s", 90, 44);
      ctx.fillStyle = Math.abs(hs) > 8 ? RED : GREEN;
      ctx.fillText(hs.toFixed(1) + " m/s", 90, 64);
      ctx.fillStyle = INK;
      ctx.fillText(Math.round(alt) + " m", 90, 84);

      if (over) {
        ctx.fillStyle = "rgba(4,6,15,0.72)";
        ctx.fillRect(0, 0, W, H);
        ctx.textAlign = "center";
        ctx.font = "700 26px 'JetBrains Mono', monospace";
        ctx.fillStyle = over.good ? GREEN : RED;
        ctx.fillText(tt(over.key), W / 2, H / 2 - 14);
        if (over.good) {
          ctx.font = "16px 'JetBrains Mono', monospace";
          ctx.fillStyle = INK;
          ctx.fillText(tt("game.score") + " · " + over.score + (over.isBest ? " ★" : ""), W / 2, H / 2 + 22);
        }
      }
    }

    // input
    const onKeyDown = e => {
      if (["ArrowLeft", "ArrowRight", "ArrowUp", " ", "Spacebar"].includes(e.key)) e.preventDefault();
      if (e.key === "ArrowLeft") keys.left = true;
      if (e.key === "ArrowRight") keys.right = true;
      if (e.key === "ArrowUp" || e.key === " " || e.key === "Spacebar") keys.up = true;
    };
    const onKeyUp = e => {
      if (e.key === "ArrowLeft") keys.left = false;
      if (e.key === "ArrowRight") keys.right = false;
      if (e.key === "ArrowUp" || e.key === " " || e.key === "Spacebar") keys.up = false;
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    modal.querySelectorAll(".lander-btn").forEach(b => {
      const k = b.dataset.ctl;
      const down = e => { e.preventDefault(); keys[k] = true; };
      const up = () => { keys[k] = false; };
      b.addEventListener("pointerdown", down);
      b.addEventListener("pointerup", up);
      b.addEventListener("pointerleave", up);
      b.addEventListener("pointercancel", up);
    });
    modal.querySelector("[data-retry]").addEventListener("click", () => {
      if (window.LFAudio) window.LFAudio.click();
      reset();
    });

    reset();
    raf = requestAnimationFrame(tick);
    return { stop() { cancelAnimationFrame(raf); document.removeEventListener("keydown", onKeyDown); document.removeEventListener("keyup", onKeyUp); } };
  }

  // ==================================================================
  // GRAVITY SLINGSHOT
  // ==================================================================
  function startSling(canvas, modal) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    const CYAN = cssVar("--cyan", "#5ae0ff"), ORANGE = cssVar("--orange", "#ff6a1f");
    const GREEN = cssVar("--green", "#6effa8"), RED = cssVar("--red", "#ff5570");
    const INK = cssVar("--ink", "#eef2ff"), DIM = cssVar("--ink-dim", "#8a93c2");

    const LEVELS = [
      { planets: [{ x: 0.50, y: 0.55, r: 24, m: 360000 }], target: { x: 0.85, y: 0.28, r: 26 }, start: { x: 0.12, y: 0.72 } },
      { planets: [{ x: 0.40, y: 0.30, r: 20, m: 280000 }, { x: 0.62, y: 0.72, r: 24, m: 360000 }], target: { x: 0.88, y: 0.46, r: 24 }, start: { x: 0.10, y: 0.50 } },
      { planets: [{ x: 0.50, y: 0.50, r: 34, m: 680000 }], target: { x: 0.50, y: 0.13, r: 22 }, start: { x: 0.10, y: 0.82 } },
      { planets: [{ x: 0.55, y: 0.26, r: 18, m: 260000 }, { x: 0.55, y: 0.74, r: 18, m: 260000 }], target: { x: 0.90, y: 0.50, r: 22 }, start: { x: 0.08, y: 0.50 } },
      { planets: [{ x: 0.35, y: 0.60, r: 22, m: 340000 }, { x: 0.60, y: 0.28, r: 22, m: 340000 }, { x: 0.78, y: 0.68, r: 18, m: 240000 }], target: { x: 0.92, y: 0.16, r: 20 }, start: { x: 0.08, y: 0.85 } }
    ];
    const backdrop = window.Render.sky(W, H, { hue: 250 });
    const art = LEVELS.map((l, n) => l.planets.map((p, i) => window.Render.planet(p.r, n + i)));

    let level = 0, launches = 0, probe = null, dragging = null, over = null, won = false, raf = 0, last = 0;

    function L() {
      const l = LEVELS[level];
      return {
        planets: l.planets.map(p => ({ x: p.x * W, y: p.y * H, r: p.r, m: p.m })),
        target: { x: l.target.x * W, y: l.target.y * H, r: l.target.r },
        start: { x: l.start.x * W, y: l.start.y * H }
      };
    }

    function setButtons() {
      modal.querySelector("[data-retry]").hidden = !(over && !won);
      modal.querySelector("[data-next]").hidden = !(won && level < LEVELS.length - 1);
    }

    function accel(p, planets) {
      let ax = 0, ay = 0;
      for (const pl of planets) {
        const dx = pl.x - p.x, dy = pl.y - p.y;
        const r2 = Math.max(180, dx * dx + dy * dy);
        const a = pl.m / r2, r = Math.sqrt(r2);
        ax += a * dx / r; ay += a * dy / r;
      }
      return [ax, ay];
    }

    function step(p, planets, dt) {
      const sub = 3, h = dt / sub;
      for (let i = 0; i < sub; i++) {
        const [ax, ay] = accel(p, planets);
        p.vx += ax * h; p.vy += ay * h;
        p.x += p.vx * h; p.y += p.vy * h;
      }
    }

    function advance(lv) {
      // one fixed 1/60 s physics step with its own collision checks
      step(probe, lv.planets, 1 / 60);
      probe.trail.push({ x: probe.x, y: probe.y });
      if (probe.trail.length > 240) probe.trail.shift();
      probe.t += 1 / 60;
      const near = (x, y, r) => (probe.x - x) ** 2 + (probe.y - y) ** 2 < r * r;
      if (near(lv.target.x, lv.target.y, lv.target.r)) {
        won = true;
        over = { key: level === LEVELS.length - 1 ? "game.complete" : "game.hit", good: true };
        if (level === LEVELS.length - 1) { over.total = launches; over.isBest = saveBest(BEST_SLING, launches, true); }
        setButtons();
      } else if (lv.planets.some(pl => near(pl.x, pl.y, pl.r + 4)) ||
                 probe.x < -70 || probe.x > W + 70 || probe.y < -70 || probe.y > H + 70 || probe.t > 22) {
        over = { key: "game.lost", good: false };
        setButtons();
      }
    }

    function tick(ts) {
      // fixed-timestep accumulator: physics stays wall-clock even when
      // rAF is throttled, and collisions are checked every substep
      const dt = Math.min(0.5, (ts - last) / 1000 || 1 / 60);
      last = ts;
      const lv = L();
      if (probe && !over) {
        const steps = Math.max(1, Math.round(dt * 60));
        for (let i = 0; i < steps && probe && !over; i++) advance(lv);
      }
      draw(lv);
      raf = requestAnimationFrame(tick);
    }

    function draw(lv) {
      ctx.drawImage(backdrop, 0, 0);

      // target ring
      const pulse = 1 + Math.sin(Date.now() / 260) * 0.08;
      window.Render.glow(ctx, lv.target.x, lv.target.y, lv.target.r * 1.9, "rgba(110,255,168,0.3)");
      ctx.strokeStyle = GREEN; ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(lv.target.x, lv.target.y, lv.target.r * pulse, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = GREEN;
      ctx.beginPath(); ctx.arc(lv.target.x, lv.target.y, 3, 0, 7); ctx.fill();

      // planets
      lv.planets.forEach((pl, i) => window.Render.blit(ctx, art[level][i], pl.x, pl.y));

      // launcher
      ctx.strokeStyle = ORANGE; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(lv.start.x, lv.start.y, 14, 0, 7); ctx.stroke();
      if (!probe) {
        const aim = dragging || lv.target;
        const dir = dragging ? -1 : 1;
        ctx.save();
        ctx.translate(lv.start.x, lv.start.y);
        ctx.rotate(Math.atan2((aim.y - lv.start.y) * dir, (aim.x - lv.start.x) * dir));
        window.Render.probe(ctx);
        ctx.restore();
      }

      // drag preview: short physics-simulated dotted path
      if (dragging) {
        const vx = (lv.start.x - dragging.x) * 3.1, vy = (lv.start.y - dragging.y) * 3.1;
        const sim = { x: lv.start.x, y: lv.start.y, vx, vy };
        ctx.fillStyle = CYAN;
        for (let i = 0; i < 64; i++) {
          step(sim, lv.planets, 1 / 50);
          if (i % 4 === 0) { ctx.beginPath(); ctx.arc(sim.x, sim.y, 1.6, 0, 7); ctx.fill(); }
        }
        ctx.strokeStyle = "rgba(255,106,31,0.7)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(lv.start.x, lv.start.y); ctx.lineTo(dragging.x, dragging.y); ctx.stroke();
      }

      // probe + trail
      if (probe) {
        ctx.fillStyle = "rgba(90,224,255,0.5)";
        probe.trail.forEach((p, i) => {
          if (i % 3 === 0) { ctx.globalAlpha = i / probe.trail.length; ctx.beginPath(); ctx.arc(p.x, p.y, 1.4, 0, 7); ctx.fill(); }
        });
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.translate(probe.x, probe.y);
        ctx.rotate(Math.atan2(probe.vy, probe.vx));
        window.Render.probe(ctx);
        ctx.restore();
      }

      // HUD
      ctx.textAlign = "left";
      ctx.font = "12px 'JetBrains Mono', monospace";
      ctx.fillStyle = DIM;
      ctx.fillText(tt("game.level"), 16, 24);
      ctx.fillText(tt("game.launches"), 16, 44);
      ctx.fillStyle = INK;
      ctx.fillText((level + 1) + " / " + LEVELS.length, 120, 24);
      ctx.fillText(String(launches), 120, 44);

      if (over) {
        ctx.fillStyle = "rgba(4,6,15,0.6)";
        ctx.fillRect(0, 0, W, H);
        ctx.textAlign = "center";
        ctx.font = "700 26px 'JetBrains Mono', monospace";
        ctx.fillStyle = over.good ? GREEN : RED;
        ctx.fillText(tt(over.key), W / 2, H / 2 - 14);
        if (over.total !== undefined) {
          ctx.font = "16px 'JetBrains Mono', monospace";
          ctx.fillStyle = INK;
          ctx.fillText(tt("game.launches") + " · " + over.total + (over.isBest ? " ★" : ""), W / 2, H / 2 + 22);
        }
      }
    }

    function canvasPoint(e) {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
    }
    const onDown = e => {
      if (won) return;
      const p = canvasPoint(e);
      const s = L().start;
      if ((p.x - s.x) ** 2 + (p.y - s.y) ** 2 < 65 * 65) {
        dragging = p;
        if (over && !won) over = null; // re-aim after a lost probe
        setButtons();
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        e.preventDefault();
      }
    };
    const onMove = e => { if (dragging) dragging = canvasPoint(e); };
    const onUp = e => {
      if (!dragging) return;
      if (e && e.clientX !== undefined) dragging = canvasPoint(e);
      const s = L().start;
      const vx = (s.x - dragging.x) * 3.1, vy = (s.y - dragging.y) * 3.1;
      dragging = null;
      if (Math.hypot(vx, vy) < 24) return; // too weak — treat as cancel
      probe = { x: s.x, y: s.y, vx, vy, trail: [], t: 0 };
      launches++;
      over = null;
      setButtons();
      if (window.LFAudio) window.LFAudio.click();
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.style.touchAction = "none";

    modal.querySelector("[data-retry]").addEventListener("click", () => {
      if (window.LFAudio) window.LFAudio.click();
      probe = null; over = null; setButtons();
    });
    modal.querySelector("[data-next]").addEventListener("click", () => {
      if (window.LFAudio) window.LFAudio.click();
      level++; probe = null; over = null; won = false; setButtons();
    });

    raf = requestAnimationFrame(tick);
    return { stop() { cancelAnimationFrame(raf); } };
  }

  // ==================================================================
  // METEOR RUN — dodge a thickening meteor storm; score = survival time
  // ==================================================================
  function startMeteors(canvas, modal) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    const CYAN = cssVar("--cyan", "#5ae0ff"), ORANGE = cssVar("--orange", "#ff6a1f");
    const GREEN = cssVar("--green", "#6effa8"), RED = cssVar("--red", "#ff5570");
    const INK = cssVar("--ink", "#eef2ff"), DIM = cssVar("--ink-dim", "#8a93c2");

    const SHIP_Y = H - 64, SHIP_R = 11;
    const backdrop = window.Render.sky(W, H, { hue: 262, tile: true });
    const stars = Array.from({ length: 40 }, () => ({ x: Math.random() * W, y: Math.random() * H, z: Math.random() * 0.7 + 0.3 }));
    let scroll = 0;

    let ship, meteors, sparks, t, spawnIn, over, raf = 0, last = 0;
    const keys = { left: false, right: false };
    let pointerX = null;

    function rock(r) {
      // irregular silhouette, precomputed so it doesn't wobble frame to frame
      const pts = [];
      const n = 9;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const rr = r * (0.75 + Math.random() * 0.4);
        pts.push({ x: Math.cos(a) * rr, y: Math.sin(a) * rr });
      }
      return pts;
    }

    function reset() {
      ship = { x: W / 2, vx: 0 };
      meteors = [];
      sparks = [];
      t = 0;
      spawnIn = 0.5;
      over = null;
      pointerX = null;
      setButtons();
    }

    function setButtons() {
      modal.querySelector("[data-retry]").hidden = !over;
      modal.querySelector("[data-next]").hidden = true;
    }

    function fallSpeed() { return Math.min(430, 130 + t * 9); }

    function boom(x, y, color, n) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 180;
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.4, color });
      }
    }

    function tick(ts) {
      const dt = Math.min(0.04, (ts - last) / 1000 || 0.016);
      last = ts;
      if (!over) {
        t += dt;
        // steering: keys accelerate, pointer steers directly toward the finger
        if (keys.left) ship.vx -= 900 * dt;
        if (keys.right) ship.vx += 900 * dt;
        if (pointerX !== null) ship.vx += (pointerX - ship.x) * 14 * dt * 4;
        ship.vx *= Math.pow(0.0007, dt); // strong friction, frame-rate safe
        ship.vx = Math.max(-420, Math.min(420, ship.vx));
        ship.x = Math.max(16, Math.min(W - 16, ship.x + ship.vx * dt));

        spawnIn -= dt;
        if (spawnIn <= 0) {
          spawnIn = Math.max(0.16, 0.62 - t * 0.012);
          const r = 11 + Math.random() * 21;
          meteors.push({
            x: Math.random() * W, y: -r - 10, r,
            vy: fallSpeed() * (0.75 + Math.random() * 0.5),
            vx: (Math.random() - 0.5) * 60,
            a: Math.random() * Math.PI * 2,
            spin: (Math.random() - 0.5) * 2.4,
            art: window.Render.rock(rock(r), r)
          });
        }
        for (const m of meteors) { m.x += m.vx * dt; m.y += m.vy * dt; m.a += m.spin * dt; }
        meteors = meteors.filter(m => m.y < H + 60);

        for (const m of meteors) {
          const dx = m.x - ship.x, dy = m.y - SHIP_Y;
          if (dx * dx + dy * dy < Math.pow(m.r * 0.82 + SHIP_R, 2)) {
            const score = Math.floor(t * 10);
            const isBest = saveBest(BEST_METEORS, score, false);
            over = { key: "game.crash", good: false, score, isBest };
            boom(ship.x, SHIP_Y, ORANGE, 42);
            if (window.LFAudio && window.LFAudio.beep) window.LFAudio.beep({ freq: 110, dur: 0.25, vol: 0.2 });
            setButtons();
            break;
          }
        }
      }
      for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt; }
      sparks = sparks.filter(s => s.life > 0);
      draw();
      raf = requestAnimationFrame(tick);
    }

    function draw() {
      // nebula and speed streaks stream downward with the flight speed
      if (!over) scroll = (scroll + fallSpeed() * 0.0012) % H;
      ctx.drawImage(backdrop, 0, scroll);
      ctx.drawImage(backdrop, 0, scroll - H);
      ctx.strokeStyle = "rgba(200,220,255,0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const s of stars) {
        if (!over) s.y += (fallSpeed() * 0.6 * s.z) / 60;
        if (s.y > H) { s.y -= H; s.x = Math.random() * W; }
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x, s.y - fallSpeed() * s.z * 0.06);
      }
      ctx.stroke();

      // meteors, each dragging a burning tail
      for (const m of meteors) {
        const tx = m.x - m.vx * 0.22, ty = m.y - m.vy * 0.22;
        const tail = ctx.createLinearGradient(m.x, m.y, tx, ty);
        tail.addColorStop(0, "rgba(255,140,50,0.55)");
        tail.addColorStop(1, "rgba(255,60,40,0)");
        ctx.fillStyle = tail;
        ctx.beginPath(); ctx.moveTo(m.x - m.r * 0.75, m.y); ctx.lineTo(tx, ty); ctx.lineTo(m.x + m.r * 0.75, m.y); ctx.closePath(); ctx.fill();
        window.Render.blit(ctx, m.art, m.x, m.y, m.a);
      }

      // ship (hidden once destroyed; sparks carry the moment)
      if (!over) {
        ctx.save();
        ctx.translate(ship.x, SHIP_Y);
        ctx.rotate(Math.max(-0.35, Math.min(0.35, ship.vx / 900)));
        ctx.scale(1.35, 1.35);
        window.Render.rocket(ctx, { accent: ORANGE, thrust: true });
        ctx.restore();
      }

      for (const s of sparks) {
        ctx.globalAlpha = Math.max(0, s.life);
        ctx.fillStyle = s.color;
        ctx.beginPath(); ctx.arc(s.x, s.y, 2, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;

      // HUD
      ctx.textAlign = "left";
      ctx.font = "12px 'JetBrains Mono', monospace";
      ctx.fillStyle = DIM;
      ctx.fillText(tt("game.score"), 16, 24);
      ctx.fillText(tt("game.speed"), 16, 44);
      ctx.fillStyle = INK;
      ctx.fillText(String(Math.floor(t * 10)), 120, 24);
      ctx.fillText(Math.round(fallSpeed() * 0.5) + " m/s", 120, 44);

      if (over) {
        ctx.fillStyle = "rgba(4,6,15,0.72)";
        ctx.fillRect(0, 0, W, H);
        ctx.textAlign = "center";
        ctx.font = "700 26px 'JetBrains Mono', monospace";
        ctx.fillStyle = RED;
        ctx.fillText(tt(over.key), W / 2, H / 2 - 14);
        ctx.font = "16px 'JetBrains Mono', monospace";
        ctx.fillStyle = INK;
        ctx.fillText(tt("game.score") + " · " + over.score + (over.isBest ? " ★" : ""), W / 2, H / 2 + 22);
      }
    }

    // input
    const onKeyDown = e => {
      if (["ArrowLeft", "ArrowRight"].includes(e.key)) e.preventDefault();
      if (e.key === "ArrowLeft") keys.left = true;
      if (e.key === "ArrowRight") keys.right = true;
    };
    const onKeyUp = e => {
      if (e.key === "ArrowLeft") keys.left = false;
      if (e.key === "ArrowRight") keys.right = false;
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);

    function canvasX(e) {
      const r = canvas.getBoundingClientRect();
      return (e.clientX - r.left) * (W / r.width);
    }
    const onDown = e => { pointerX = canvasX(e); try { canvas.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); };
    const onMove = e => { if (pointerX !== null) pointerX = canvasX(e); };
    const onUp = () => { pointerX = null; };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.style.touchAction = "none";

    modal.querySelectorAll(".lander-btn").forEach(b => {
      const k = b.dataset.ctl;
      const down = e => { e.preventDefault(); keys[k] = true; };
      const up = () => { keys[k] = false; };
      b.addEventListener("pointerdown", down);
      b.addEventListener("pointerup", up);
      b.addEventListener("pointerleave", up);
      b.addEventListener("pointercancel", up);
    });
    modal.querySelector("[data-retry]").addEventListener("click", () => {
      if (window.LFAudio) window.LFAudio.click();
      reset();
    });

    reset();
    raf = requestAnimationFrame(tick);
    return { stop() { cancelAnimationFrame(raf); document.removeEventListener("keydown", onKeyDown); document.removeEventListener("keyup", onKeyUp); } };
  }

  // ==================================================================
  // DEBRIS PATROL — asteroids-style: blast space junk into smaller junk
  // ==================================================================
  function startDebris(canvas, modal) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    const CYAN = cssVar("--cyan", "#5ae0ff"), ORANGE = cssVar("--orange", "#ff6a1f");
    const GREEN = cssVar("--green", "#6effa8"), RED = cssVar("--red", "#ff5570");
    const INK = cssVar("--ink", "#eef2ff"), DIM = cssVar("--ink-dim", "#8a93c2");

    const ROT = 3.6, THRUST = 180, BULLET_V = 430, FIRE_CD = 0.22;
    const backdrop = window.Render.sky(W, H, { hue: 215 });
    const planet = window.Render.earth(330);
    backdrop.getContext("2d").drawImage(planet, W / 2 - planet.width / 2, H - 120);

    let ship, bullets, chunks, sparks, wave, score, lives, over, banner, cooldown, raf = 0, last = 0;
    const keys = { left: false, right: false, up: false, fire: false };

    function chunk(x, y, r, speedScale) {
      const a = Math.random() * Math.PI * 2;
      const v = (26 + Math.random() * 44) * speedScale;
      return { x, y, r, vx: Math.cos(a) * v, vy: Math.sin(a) * v, a: Math.random() * 7, spin: (Math.random() - 0.5) * 1.6, art: window.Render.junk(r) };
    }

    function spawnWave() {
      const speedScale = 1 + (wave - 1) * 0.12;
      for (let i = 0; i < 2 + wave; i++) {
        // spawn on an edge, never on top of the ship
        let x, y;
        do {
          if (Math.random() < 0.5) { x = Math.random() * W; y = Math.random() < 0.5 ? -30 : H + 30; }
          else { x = Math.random() < 0.5 ? -30 : W + 30; y = Math.random() * H; }
        } while (Math.hypot(x - ship.x, y - ship.y) < 160);
        chunks.push(chunk(x, y, 32, speedScale));
      }
    }

    function respawnShip() {
      ship = { x: W / 2, y: H / 2, vx: 0, vy: 0, a: -Math.PI / 2, safe: 2.4 };
    }

    function reset() {
      bullets = []; chunks = []; sparks = [];
      wave = 1; score = 0; lives = 3; over = null; banner = 0; cooldown = 0;
      respawnShip();
      spawnWave();
      setButtons();
    }

    function setButtons() {
      modal.querySelector("[data-retry]").hidden = !over;
      modal.querySelector("[data-next]").hidden = true;
    }

    function boom(x, y, color, n) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * 160;
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.4 + Math.random() * 0.5, color });
      }
    }

    function wrap(p, pad) {
      if (p.x < -pad) p.x += W + pad * 2;
      if (p.x > W + pad) p.x -= W + pad * 2;
      if (p.y < -pad) p.y += H + pad * 2;
      if (p.y > H + pad) p.y -= H + pad * 2;
    }

    function hit(c) {
      // split or vaporize, score by size
      boom(c.x, c.y, "#8caaff", 14);
      if (c.r >= 28) { score += 20; chunks.push(chunk(c.x, c.y, 18, 1 + wave * 0.1), chunk(c.x, c.y, 18, 1 + wave * 0.1)); }
      else if (c.r >= 14) { score += 50; chunks.push(chunk(c.x, c.y, 9, 1.2 + wave * 0.1), chunk(c.x, c.y, 9, 1.2 + wave * 0.1)); }
      else score += 100;
      chunks.splice(chunks.indexOf(c), 1);
      if (window.LFAudio && window.LFAudio.beep) window.LFAudio.beep({ freq: 220, dur: 0.08, vol: 0.1 });
      if (!chunks.length) {
        wave++;
        banner = 1.4;
      }
    }

    function shipHit() {
      boom(ship.x, ship.y, ORANGE, 36);
      if (window.LFAudio && window.LFAudio.beep) window.LFAudio.beep({ freq: 110, dur: 0.25, vol: 0.2 });
      lives--;
      if (lives <= 0) {
        const isBest = saveBest(BEST_DEBRIS, score, false);
        over = { key: "game.crash", good: false, score, isBest };
        setButtons();
      } else {
        respawnShip();
      }
    }

    function tick(ts) {
      const dt = Math.min(0.04, (ts - last) / 1000 || 0.016);
      last = ts;
      if (!over) {
        if (banner > 0) {
          banner -= dt;
          if (banner <= 0) spawnWave();
        }
        if (keys.left) ship.a -= ROT * dt;
        if (keys.right) ship.a += ROT * dt;
        if (keys.up) {
          ship.vx += Math.cos(ship.a) * THRUST * dt;
          ship.vy += Math.sin(ship.a) * THRUST * dt;
        }
        const sp = Math.hypot(ship.vx, ship.vy);
        if (sp > 280) { ship.vx *= 280 / sp; ship.vy *= 280 / sp; }
        ship.x += ship.vx * dt;
        ship.y += ship.vy * dt;
        wrap(ship, 14);
        if (ship.safe > 0) ship.safe -= dt;

        cooldown -= dt;
        if (keys.fire && cooldown <= 0) {
          cooldown = FIRE_CD;
          bullets.push({
            x: ship.x + Math.cos(ship.a) * 14, y: ship.y + Math.sin(ship.a) * 14,
            vx: ship.vx + Math.cos(ship.a) * BULLET_V, vy: ship.vy + Math.sin(ship.a) * BULLET_V,
            life: 1.0
          });
          if (window.LFAudio && window.LFAudio.beep) window.LFAudio.beep({ freq: 660, dur: 0.05, vol: 0.07 });
        }

        for (const b of bullets) { b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt; wrap(b, 4); }
        bullets = bullets.filter(b => b.life > 0);
        for (const c of chunks) { c.x += c.vx * dt; c.y += c.vy * dt; c.a += c.spin * dt; wrap(c, c.r); }

        outer:
        for (const b of bullets) {
          for (const c of chunks) {
            const dx = b.x - c.x, dy = b.y - c.y;
            if (dx * dx + dy * dy < c.r * c.r) {
              bullets.splice(bullets.indexOf(b), 1);
              hit(c);
              break outer; // one hit per frame keeps splice bookkeeping simple
            }
          }
        }

        if (ship.safe <= 0) {
          for (const c of chunks) {
            const dx = c.x - ship.x, dy = c.y - ship.y;
            if (dx * dx + dy * dy < Math.pow(c.r * 0.85 + 10, 2)) { shipHit(); break; }
          }
        }
      }
      for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt; }
      sparks = sparks.filter(s => s.life > 0);
      draw();
      raf = requestAnimationFrame(tick);
    }

    function draw() {
      ctx.drawImage(backdrop, 0, 0);
      for (const c of chunks) window.Render.blit(ctx, c.art, c.x, c.y, c.a);

      ctx.fillStyle = CYAN;
      for (const b of bullets) {
        window.Render.glow(ctx, b.x, b.y, 9, "rgba(90,224,255,0.7)");
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.arc(b.x, b.y, 2, 0, 7); ctx.fill();
      }

      if (!over && (ship.safe <= 0 || Math.floor(ship.safe * 8) % 2 === 0)) {
        ctx.save();
        ctx.translate(ship.x, ship.y);
        ctx.rotate(ship.a + Math.PI / 2);
        ctx.scale(1.25, 1.25);
        window.Render.rocket(ctx, { accent: ORANGE, thrust: keys.up });
        ctx.restore();
      }

      for (const s of sparks) {
        ctx.globalAlpha = Math.max(0, s.life);
        ctx.fillStyle = s.color;
        ctx.beginPath(); ctx.arc(s.x, s.y, 2, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;

      // HUD
      ctx.textAlign = "left";
      ctx.font = "12px 'JetBrains Mono', monospace";
      ctx.fillStyle = DIM;
      ctx.fillText(tt("game.score"), 16, 24);
      ctx.fillText(tt("game.wave"), 16, 44);
      ctx.fillStyle = INK;
      ctx.fillText(String(score), 120, 24);
      ctx.fillText(String(wave), 120, 44);
      // remaining ships as little triangles, top right
      for (let i = 0; i < lives; i++) {
        ctx.save();
        ctx.translate(W - 24 - i * 22, 24);
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 6); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill();
        ctx.restore();
      }

      if (banner > 0 && !over) {
        ctx.textAlign = "center";
        ctx.font = "700 22px 'JetBrains Mono', monospace";
        ctx.fillStyle = GREEN;
        ctx.fillText(tt("game.wave.clear"), W / 2, H / 2 - 8);
      }

      if (over) {
        ctx.fillStyle = "rgba(4,6,15,0.72)";
        ctx.fillRect(0, 0, W, H);
        ctx.textAlign = "center";
        ctx.font = "700 26px 'JetBrains Mono', monospace";
        ctx.fillStyle = RED;
        ctx.fillText(tt(over.key), W / 2, H / 2 - 14);
        ctx.font = "16px 'JetBrains Mono', monospace";
        ctx.fillStyle = INK;
        ctx.fillText(tt("game.score") + " · " + over.score + (over.isBest ? " ★" : ""), W / 2, H / 2 + 22);
      }
    }

    // input
    const onKeyDown = e => {
      if (["ArrowLeft", "ArrowRight", "ArrowUp", " ", "Spacebar"].includes(e.key)) e.preventDefault();
      if (e.key === "ArrowLeft") keys.left = true;
      if (e.key === "ArrowRight") keys.right = true;
      if (e.key === "ArrowUp") keys.up = true;
      if (e.key === " " || e.key === "Spacebar") keys.fire = true;
    };
    const onKeyUp = e => {
      if (e.key === "ArrowLeft") keys.left = false;
      if (e.key === "ArrowRight") keys.right = false;
      if (e.key === "ArrowUp") keys.up = false;
      if (e.key === " " || e.key === "Spacebar") keys.fire = false;
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    modal.querySelectorAll(".lander-btn").forEach(b => {
      const k = b.dataset.ctl;
      const down = e => { e.preventDefault(); keys[k] = true; };
      const up = () => { keys[k] = false; };
      b.addEventListener("pointerdown", down);
      b.addEventListener("pointerup", up);
      b.addEventListener("pointerleave", up);
      b.addEventListener("pointercancel", up);
    });
    modal.querySelector("[data-retry]").addEventListener("click", () => {
      if (window.LFAudio) window.LFAudio.click();
      reset();
    });

    reset();
    raf = requestAnimationFrame(tick);
    return { stop() { cancelAnimationFrame(raf); document.removeEventListener("keydown", onKeyDown); document.removeEventListener("keyup", onKeyUp); } };
  }

  // ---------- wiring ----------
  document.addEventListener("keydown", e => {
    if (openId && e.key === "Escape") {
      if (location.hash.startsWith("#/arcade")) history.pushState(null, "", "#");
      close();
    }
  });

  document.addEventListener("i18n:change", () => {
    renderCardBests();
    const modal = document.getElementById("arcadeModal");
    if (!openId || !modal) return;
    // canvas text re-translates itself each frame; refresh the DOM bits
    const hint = modal.querySelector("[data-hint]");
    if (hint) hint.textContent = tt(HINT_KEY[openId]);
    const r = modal.querySelector("[data-retry-label]"); if (r) r.textContent = tt("game.retry");
    const n = modal.querySelector("[data-next-label]"); if (n) n.textContent = tt("game.next");
    const c = modal.querySelector(".quiz-close"); if (c) c.textContent = tt("game.close") + " ✕";
    const gameName = tt(NAME_KEY[openId]);
    const eye = modal.querySelector(".quiz-eyebrow");
    if (eye) eye.textContent = gameName;
    const panel = modal.querySelector(".quiz-panel"); if (panel) panel.setAttribute("aria-label", gameName);
    const canvas = modal.querySelector("#arcadeCanvas"); if (canvas) canvas.setAttribute("aria-label", gameName);
    modal.querySelectorAll(".lander-btn").forEach(b => b.setAttribute("aria-label", tt(CTL_KEY[b.dataset.ctl])));
  });

  renderCardBests();

  return { open, close, isOpen: () => !!openId };
})();
