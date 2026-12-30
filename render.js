// Procedural art for the arcade canvases. Expensive things (skies, rocks,
// planets) are painted once into offscreen canvases and blitted each frame.
window.Render = (function () {
  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);

  function buffer(w, h) {
    const c = document.createElement("canvas");
    c.width = Math.ceil(w);
    c.height = Math.ceil(h);
    return [c, c.getContext("2d")];
  }

  function glow(g, x, y, r, color) {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Deep-space backdrop: gradient, nebula clouds, stars. With `tile`, it wraps
  // vertically so it can scroll.
  function sky(W, H, { hue = 228, tile = false } = {}) {
    const [c, g] = buffer(W, H);
    g.fillStyle = `hsl(${hue}, 55%, 4%)`;
    g.fillRect(0, 0, W, H);
    const clouds = [[hue + 30, 0.16], [hue - 35, 0.13], [hue + 75, 0.09], [hue, 0.14]];
    for (const [h, a] of clouds) {
      const x = rnd(0, W), y = rnd(0, H), r = rnd(W * 0.2, W * 0.42);
      for (const dy of tile ? [-H, 0, H] : [0]) glow(g, x, y + dy, r, `hsla(${h}, 75%, 42%, ${a})`);
    }
    for (let i = 0; i < 320; i++) {
      const bright = Math.random() < 0.04;
      const x = rnd(0, W), y = rnd(0, H), r = bright ? rnd(1.1, 1.7) : rnd(0.25, 0.9);
      if (bright) glow(g, x, y, r * 5, "rgba(160,190,255,0.35)");
      g.fillStyle = `hsla(${rnd(200, 260)}, 80%, ${rnd(75, 98)}%, ${bright ? 1 : rnd(0.35, 0.8)})`;
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
    return c;
  }

  // Earth with continents, clouds, night side and atmosphere rim
  function earth(r) {
    const pad = r * 0.25, size = (r + pad) * 2, m = size / 2;
    const [c, g] = buffer(size, size);
    const halo = g.createRadialGradient(m, m, r * 0.96, m, m, r + pad);
    halo.addColorStop(0, "rgba(90,200,255,0.55)");
    halo.addColorStop(1, "rgba(90,200,255,0)");
    g.fillStyle = halo;
    g.beginPath(); g.arc(m, m, r + pad, 0, TAU); g.fill();

    g.save();
    g.beginPath(); g.arc(m, m, r, 0, TAU); g.clip();
    g.fillStyle = "#1b5fa8";
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 9; i++) {
      let x = m + rnd(-r, r), y = m + rnd(-r, r);
      g.fillStyle = Math.random() < 0.3 ? "#a08a55" : "#2f7d4f";
      for (let j = 0; j < 9; j++) {
        g.beginPath(); g.ellipse(x, y, rnd(r * 0.05, r * 0.2), rnd(r * 0.04, r * 0.12), rnd(0, 3), 0, TAU); g.fill();
        x += rnd(-r * 0.14, r * 0.14); y += rnd(-r * 0.1, r * 0.1);
      }
    }
    g.fillStyle = "rgba(255,255,255,0.28)";
    for (let i = 0; i < 26; i++) {
      g.beginPath(); g.ellipse(m + rnd(-r, r), m + rnd(-r, r), rnd(r * 0.08, r * 0.28), rnd(r * 0.015, r * 0.05), rnd(-0.35, 0.35), 0, TAU); g.fill();
    }
    shade(g, m, m, r, 0.85);
    g.restore();
    return c;
  }

  // Lit from the upper left, dark on the far side. Call inside a clip.
  function shade(g, x, y, r, strength) {
    const s = g.createRadialGradient(x - r * 0.45, y - r * 0.45, r * 0.1, x, y, r * 1.15);
    s.addColorStop(0, "rgba(255,255,255,0.22)");
    s.addColorStop(0.5, "rgba(0,0,0,0)");
    s.addColorStop(1, `rgba(0,0,10,${strength})`);
    g.fillStyle = s;
    g.fillRect(x - r * 1.5, y - r * 1.5, r * 3, r * 3);
  }

  const PLANETS = [
    { bands: ["#c9824a", "#e8b77a", "#9c5a36", "#f0d2a0"], atmo: "255,170,100", ring: false },
    { bands: ["#3d7bd0", "#62a8e8", "#2b56a0", "#8fd0f0"], atmo: "110,190,255", ring: true },
    { bands: ["#8a4fb0", "#b57ad0", "#5d3384", "#d0a8e8"], atmo: "200,130,255", ring: false },
    { bands: ["#4a9c78", "#7cc8a0", "#2f6e58", "#b0e0c0"], atmo: "120,255,190", ring: false }
  ];

  // Banded planet. Returns { image, half }: draw at (x - half, y - half).
  function planet(r, kind) {
    const p = PLANETS[kind % PLANETS.length];
    const half = r * (p.ring ? 2.1 : 1.6);
    const [c, g] = buffer(half * 2, half * 2);
    glow(g, half, half, r * 1.55, `rgba(${p.atmo},0.42)`);

    const ring = (from, to) => {
      g.save();
      g.translate(half, half);
      g.rotate(-0.38);
      g.lineWidth = r * 0.16;
      for (const [k, a] of [[1.55, 0.75], [1.8, 0.4]]) {
        g.strokeStyle = `rgba(225,215,190,${a})`;
        g.beginPath(); g.ellipse(0, 0, r * k, r * k * 0.32, 0, from, to); g.stroke();
      }
      g.restore();
    };
    if (p.ring) ring(Math.PI, TAU);

    g.save();
    g.beginPath(); g.arc(half, half, r, 0, TAU); g.clip();
    g.translate(half, half);
    g.rotate(-0.2);
    let y = -r;
    for (let i = 0; y < r; i++) {
      const h = rnd(r * 0.1, r * 0.34);
      g.fillStyle = p.bands[(i + (Math.random() < 0.3 ? 2 : 0)) % p.bands.length];
      g.fillRect(-r * 1.2, y, r * 2.4, h + 1);
      y += h;
    }
    g.fillStyle = "rgba(255,255,255,0.3)";
    g.beginPath(); g.ellipse(rnd(-r * 0.4, r * 0.4), rnd(-r * 0.4, r * 0.4), r * 0.22, r * 0.11, 0, 0, TAU); g.fill();
    g.setTransform(1, 0, 0, 1, 0, 0);
    shade(g, half, half, r, 0.82);
    g.restore();

    if (p.ring) ring(0, Math.PI);
    return { image: c, half };
  }

  // Cratered asteroid following the outline `pts` (centred on 0,0)
  function rock(pts, r) {
    const half = r * 1.35;
    const [c, g] = buffer(half * 2, half * 2);
    g.translate(half, half);
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    g.save();
    g.clip();
    g.fillStyle = `hsl(${rnd(18, 32)}, ${rnd(14, 26)}%, ${rnd(36, 46)}%)`;
    g.fillRect(-half, -half, half * 2, half * 2);
    for (let i = 0; i < r * 2.5; i++) {
      g.fillStyle = Math.random() < 0.5 ? "rgba(0,0,0,0.16)" : "rgba(255,230,200,0.12)";
      g.fillRect(rnd(-r, r), rnd(-r, r), rnd(1, 3), rnd(1, 3));
    }
    for (let i = 0; i < 2 + r / 7; i++) {
      const x = rnd(-r * 0.7, r * 0.7), y = rnd(-r * 0.7, r * 0.7), cr = rnd(r * 0.08, r * 0.24);
      g.fillStyle = "rgba(0,0,0,0.42)";
      g.beginPath(); g.arc(x, y, cr, 0, TAU); g.fill();
      g.strokeStyle = "rgba(255,225,190,0.4)";
      g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, cr, 0, Math.PI * 0.9); g.stroke();
    }
    shade(g, 0, 0, r, 0.8);
    g.restore();
    g.strokeStyle = "rgba(255,200,160,0.35)";
    g.lineWidth = 1;
    g.stroke();
    return { image: c, half };
  }

  function panel(g, x, y, w, h) {
    g.fillStyle = "#1d4c8f";
    g.fillRect(x, y, w, h);
    g.strokeStyle = "rgba(150,210,255,0.6)";
    g.lineWidth = 0.7;
    g.beginPath();
    for (let i = 0; i <= 4; i++) { g.moveTo(x + (w * i) / 4, y); g.lineTo(x + (w * i) / 4, y + h); }
    g.moveTo(x, y + h / 2); g.lineTo(x + w, y + h / 2);
    g.stroke();
  }

  // Space junk of radius r: dead satellite, spent stage, or loose solar panel
  function junk(r) {
    const half = r * 1.35;
    const [c, g] = buffer(half * 2, half * 2);
    g.translate(half, half);
    const metal = g.createLinearGradient(0, -r * 0.5, 0, r * 0.5);
    metal.addColorStop(0, "#f2f4ff");
    metal.addColorStop(1, "#59628c");
    if (r >= 28) {
      g.fillStyle = "#8a93c2";
      g.fillRect(-r, -1.5, r * 2, 3);
      panel(g, -r * 1.15, -r * 0.34, r * 0.68, r * 0.68);
      panel(g, r * 0.47, -r * 0.34, r * 0.68, r * 0.68);
      g.fillStyle = "#c99a3e";
      g.fillRect(-r * 0.42, -r * 0.55, r * 0.84, r * 1.1);
      g.strokeStyle = "rgba(255,230,150,0.6)";
      g.beginPath(); g.moveTo(-r * 0.42, -r * 0.2); g.lineTo(r * 0.42, r * 0.3); g.moveTo(-r * 0.1, -r * 0.55); g.lineTo(r * 0.3, r * 0.55); g.stroke();
      g.fillStyle = metal;
      g.beginPath(); g.ellipse(0, -r * 0.72, r * 0.34, r * 0.16, 0, 0, TAU); g.fill();
    } else if (r >= 14) {
      g.fillStyle = metal;
      g.fillRect(-r * 0.85, -r * 0.45, r * 1.6, r * 0.9);
      g.fillStyle = "#c33c00";
      g.fillRect(-r * 0.25, -r * 0.45, r * 0.18, r * 0.9);
      g.fillStyle = "#2b3154";
      g.beginPath(); g.moveTo(r * 0.75, -r * 0.2); g.lineTo(r * 1.1, -r * 0.45); g.lineTo(r * 1.1, r * 0.45); g.lineTo(r * 0.75, r * 0.2); g.closePath(); g.fill();
      g.fillStyle = "#11152c";
      g.beginPath(); g.moveTo(-r * 0.85, -r * 0.45); g.lineTo(-r * 0.5, -r * 0.1); g.lineTo(-r * 0.95, r * 0.05); g.lineTo(-r * 0.55, r * 0.45); g.lineTo(-r * 0.85, r * 0.45); g.closePath(); g.fill();
    } else {
      panel(g, -r, -r * 0.6, r * 1.8, r * 1.2);
      g.strokeStyle = "#c9d0f5";
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(r * 0.8, 0); g.lineTo(r * 1.25, -r * 0.5); g.stroke();
    }
    return { image: c, half };
  }

  function blit(ctx, sprite, x, y, angle) {
    ctx.save();
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle);
    ctx.drawImage(sprite.image, -sprite.half, -sprite.half);
    ctx.restore();
  }

  function flame(ctx, y, width, length) {
    const len = length * rnd(0.8, 1.2);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    glow(ctx, 0, y + len * 0.3, len * 0.9, "rgba(255,110,30,0.45)");
    for (const [w, l, color] of [[1, 1, "#ff6a1f"], [0.65, 0.72, "#ffd966"], [0.3, 0.45, "#ffffff"]]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-width * w, y);
      ctx.quadraticCurveTo(-width * w * 0.8, y + len * l * 0.55, 0, y + len * l);
      ctx.quadraticCurveTo(width * w * 0.8, y + len * l * 0.55, width * w, y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // The house rocket, nose up, centred on 0,0; the base of the fins is y = +13
  function rocket(ctx, { accent = "#ff6a1f", thrust = false, legs = false } = {}) {
    if (thrust) flame(ctx, 11, 4.5, 20);

    if (legs) {
      ctx.strokeStyle = "#c9d0f5";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-5, 4); ctx.lineTo(-12, 13); ctx.moveTo(-14, 13); ctx.lineTo(-10, 13);
      ctx.moveTo(5, 4); ctx.lineTo(12, 13); ctx.moveTo(10, 13); ctx.lineTo(14, 13);
      ctx.stroke();
    }

    ctx.fillStyle = accent;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 5, -1); ctx.lineTo(s * 11.5, 12); ctx.lineTo(s * 5, 9); ctx.closePath(); ctx.fill();
    }

    ctx.fillStyle = "#3a4470";
    ctx.beginPath(); ctx.moveTo(-3.5, 9); ctx.lineTo(3.5, 9); ctx.lineTo(4.8, 13); ctx.lineTo(-4.8, 13); ctx.closePath(); ctx.fill();

    const hull = ctx.createLinearGradient(-6, 0, 6, 0);
    hull.addColorStop(0, "#cfd6ee");
    hull.addColorStop(0.4, "#ffffff");
    hull.addColorStop(1, "#6b749f");
    ctx.fillStyle = hull;
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.bezierCurveTo(5, -13, 6.2, -8, 6, -2);
    ctx.lineTo(5.4, 10); ctx.lineTo(-5.4, 10); ctx.lineTo(-6, -2);
    ctx.bezierCurveTo(-6.2, -8, -5, -13, 0, -18);
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = accent;
    ctx.fillRect(-7, -19, 14, 7.5);
    ctx.fillRect(-7, 4.5, 14, 2);
    ctx.restore();

    ctx.fillStyle = "#3a4470";
    ctx.beginPath(); ctx.arc(0, -4, 3.8, 0, TAU); ctx.fill();
    ctx.fillStyle = "#5ae0ff";
    ctx.beginPath(); ctx.arc(0, -4, 2.6, 0, TAU); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath(); ctx.arc(-0.9, -5, 0.9, 0, TAU); ctx.fill();
  }

  // Slingshot probe, heading towards +x
  function probe(ctx) {
    glow(ctx, 0, 0, 16, "rgba(90,224,255,0.45)");
    panel(ctx, -3, -13, 6, 8);
    panel(ctx, -3, 5, 6, 8);
    ctx.strokeStyle = "#c9d0f5";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(0, 5); ctx.moveTo(4, 0); ctx.lineTo(9, 0); ctx.stroke();
    ctx.fillStyle = "#e0b45a";
    ctx.fillRect(-4.5, -4, 9, 8);
    ctx.fillStyle = "#eef2ff";
    ctx.beginPath(); ctx.ellipse(-6, 0, 2.2, 5, 0, 0, TAU); ctx.fill();
  }

  return { sky, earth, planet, rock, junk, blit, flame, rocket, probe, glow, shade };
})();
