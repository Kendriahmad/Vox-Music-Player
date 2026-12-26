import React, { useEffect, useRef } from 'react';

export interface AxeTransitionTrigger {
  readonly id: number;
  readonly snapshotNode: HTMLElement | null;
}

/**
 * Captures a frozen, non-interactive visual clone of the current app viewport
 * (including current CSS custom properties & live canvas bitmaps) right before
 * switching into Crimson Bloom so the forged battle-axe can slice cleanly ON TOP
 * without CSS View Transition top-layer occlusion.
 */
export function captureViewportSnapshot(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const rootEl = document.getElementById('root');
  if (!rootEl) return null;

  const wrapper = document.createElement('div');
  const prevTheme = document.documentElement.dataset.theme ?? 'light';
  wrapper.dataset.theme = prevTheme;
  wrapper.dataset.frozenSnapshot = 'true';
  wrapper.style.position = 'fixed';
  wrapper.style.inset = '0';
  wrapper.style.width = '100vw';
  wrapper.style.height = '100vh';
  wrapper.style.overflow = 'hidden';
  wrapper.style.pointerEvents = 'none';
  wrapper.style.contain = 'strict';

  // Freeze root custom properties for non-base themes defined on html[data-theme=...]
  const rootStyle = window.getComputedStyle(document.documentElement);
  const tokenKeys: readonly string[] = [
    '--bg-page',
    '--bg-card',
    '--bg-subtle',
    '--bg-row-hover',
    '--hairline',
    '--hairline-strong',
    '--ink',
    '--ink-secondary',
    '--ink-muted',
    '--accent',
    '--btn-play-bg',
    '--btn-play-ink',
    '--card-shadow',
    '--popover-shadow',
    '--vox-focus',
    '--vox-slider-track',
    '--vox-slider-fill',
    '--vox-slider-thumb',
    '--lyrics-text',
    '--lyrics-muted',
    '--lyrics-accent',
    '--lyrics-hover',
  ];
  for (const key of tokenKeys) {
    const val = rootStyle.getPropertyValue(key);
    if (val) wrapper.style.setProperty(key, val);
  }

  const clone = rootEl.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));

  // Copy active <canvas> bitmaps (waveforms/visualizers) into the frozen clone
  const srcCanvases = rootEl.querySelectorAll('canvas');
  const dstCanvases = clone.querySelectorAll('canvas');
  srcCanvases.forEach((srcCanvas, idx) => {
    const dstCanvas = dstCanvases[idx];
    if (!dstCanvas || srcCanvas.width <= 0 || srcCanvas.height <= 0) return;
    dstCanvas.width = srcCanvas.width;
    dstCanvas.height = srcCanvas.height;
    const dstCtx = dstCanvas.getContext('2d');
    if (dstCtx) {
      try {
        dstCtx.drawImage(srcCanvas, 0, 0);
      } catch {
        // Ignore tainted canvas
      }
    }
  });

  wrapper.appendChild(clone);
  return wrapper;
}

interface AxeTransitionOverlayProps {
  readonly trigger: AxeTransitionTrigger | null;
  readonly onDone: (id: number) => void;
}

export interface AxeSwingGeometry {
  readonly pivotX: number;
  readonly pivotY: number;
  readonly angleTL: number;
  readonly angleBL: number;
  readonly axeScale: number;
  readonly bladeR: number;
  readonly edgeLead: number;
  readonly thetaStart: number;
  readonly thetaEnd: number;
  readonly farDist: number;
}

export const AXE_SWING_DURATION_MS = 840;

/**
 * 3-Stage weighty battle-axe swing curve:
 * 0.00..0.11 subtle anticipation pull-back ->
 * 0.11..0.64 blistering mid-arc cleave ->
 * 0.64..1.00 heavy momentum follow-through.
 */
export function axeSwingProgress(u: number): number {
  const clamped = Math.max(0, Math.min(1, u));
  if (clamped < 0.11) {
    return -0.028 * Math.sin((clamped / 0.11) * Math.PI);
  }
  const t = (clamped - 0.11) / 0.89;
  return t < 0.48
    ? 0.5 * Math.pow(t / 0.48, 2.75)
    : 1 - 0.5 * Math.pow((1 - t) / 0.52, 2.45);
}

/**
 * Shared swing geometry so the reveal polygon stays locked to the exact pixel
 * of the forged cutting edge across any aspect ratio.
 */
export function computeAxeSwingGeometry(w: number, h: number): AxeSwingGeometry {
  const axeScale = Math.max(0.76, Math.min(1.16, w / 1220));
  const pivotX = -w * 0.22;
  const pivotY = h * 0.46;
  const angleTL = Math.atan2(0 - pivotY, 0 - pivotX);
  const angleBL = Math.atan2(h - pivotY, 0 - pivotX);
  const bladeR = Math.max(w * 0.8, Math.min(w * 0.94, Math.hypot(w * 0.8, h * 0.34)));
  const edgeLead = Math.atan2(168 * axeScale, bladeR);
  const thetaStart = angleTL - edgeLead - 0.1;
  const thetaEnd = angleBL + 0.26;
  const farDist = Math.hypot(w, h) * 2.8;
  return {
    pivotX,
    pivotY,
    angleTL,
    angleBL,
    axeScale,
    bladeR,
    edgeLead,
    thetaStart,
    thetaEnd,
    farDist,
  };
}

interface DrawStaticAxeOptions {
  readonly bladeR: number;
  readonly isGhost: boolean;
  readonly scale: number;
}

/**
 * Renders the static high-detail Damascus battle-axe ONCE into an offscreen
 * sprite canvas so per-frame animation is just GPU-accelerated drawImage() blits.
 */
function drawStaticForgedAxeModel(
  ctx: CanvasRenderingContext2D,
  opts: DrawStaticAxeOptions
): void {
  const { bladeR, isGhost, scale } = opts;
  const sheenPhase = 0.54;
  const eyeX = bladeR;
  const s = scale;
  const shaftStart = Math.max(16, eyeX - 660 * s);
  const shaftEnd = eyeX + 66 * s;

  // 1. Tapered charred ironwood war-haft + oxblood leather grip + faceted pommel
  ctx.save();
  if (!isGhost) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 22 * s;
    ctx.shadowOffsetY = 9 * s;
  }
  const haftGrad = ctx.createLinearGradient(0, -14 * s, 0, 14 * s);
  haftGrad.addColorStop(0, '#5a5554');
  haftGrad.addColorStop(0.18, '#231f20');
  haftGrad.addColorStop(0.55, '#0a090b');
  haftGrad.addColorStop(0.84, '#2c0d11');
  haftGrad.addColorStop(1, '#61161c');

  ctx.beginPath();
  ctx.moveTo(shaftStart, -9.8 * s);
  ctx.bezierCurveTo(
    shaftStart + (eyeX - shaftStart) * 0.35,
    -7.2 * s,
    eyeX - 185 * s,
    -8.6 * s,
    eyeX - 96 * s,
    -11.8 * s
  );
  ctx.lineTo(shaftEnd, -11.2 * s);
  ctx.lineTo(shaftEnd, 11.2 * s);
  ctx.lineTo(eyeX - 96 * s, 11.8 * s);
  ctx.bezierCurveTo(
    eyeX - 185 * s,
    8.8 * s,
    shaftStart + (eyeX - shaftStart) * 0.35,
    7.6 * s,
    shaftStart,
    10.6 * s
  );
  ctx.closePath();
  ctx.fillStyle = haftGrad;
  ctx.fill();
  ctx.restore();

  if (!isGhost) {
    ctx.save();
    ctx.strokeStyle = 'rgba(243, 240, 234, 0.16)';
    ctx.lineWidth = 0.85 * s;
    ctx.beginPath();
    ctx.moveTo(shaftStart + 22 * s, -5.2 * s);
    ctx.lineTo(eyeX - 104 * s, -6.5 * s);
    ctx.stroke();

    const wrapStart = Math.max(shaftStart + 58 * s, eyeX - 500 * s);
    const wrapEnd = eyeX - 246 * s;
    if (wrapEnd > wrapStart + 42 * s) {
      const wrapCount = 12;
      const stepW = (wrapEnd - wrapStart) / wrapCount;
      for (let i = 0; i < wrapCount; i += 1) {
        const wx = wrapStart + i * stepW;
        const lg = ctx.createLinearGradient(wx, -9 * s, wx + stepW * 0.7, 9 * s);
        lg.addColorStop(0, '#630b12');
        lg.addColorStop(0.45, '#290508');
        lg.addColorStop(0.84, '#7d0e18');
        lg.addColorStop(1, '#190305');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.moveTo(wx, -8.8 * s);
        ctx.lineTo(wx + stepW * 0.84, -8.8 * s);
        ctx.lineTo(wx + stepW * 0.56, 9.2 * s);
        ctx.lineTo(wx - stepW * 0.28, 9.2 * s);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.78)';
        ctx.lineWidth = 0.9 * s;
        ctx.stroke();
      }
      for (const rx of [wrapStart - 6 * s, wrapEnd + 1 * s]) {
        const rg = ctx.createLinearGradient(0, -10.5 * s, 0, 10.5 * s);
        rg.addColorStop(0, '#dedbd5');
        rg.addColorStop(0.34, '#5a5960');
        rg.addColorStop(0.74, '#18171b');
        rg.addColorStop(1, '#7c2429');
        ctx.fillStyle = rg;
        ctx.fillRect(rx, -9.9 * s, 7 * s, 19.8 * s);
      }
    }

    const pomTop = ctx.createLinearGradient(shaftStart - 38 * s, -14 * s, shaftStart + 14 * s, 0);
    pomTop.addColorStop(0, '#f2f0ec');
    pomTop.addColorStop(0.55, '#686770');
    pomTop.addColorStop(1, '#26252b');
    ctx.fillStyle = pomTop;
    ctx.beginPath();
    ctx.moveTo(shaftStart + 14 * s, -11.5 * s);
    ctx.lineTo(shaftStart - 8 * s, -14 * s);
    ctx.lineTo(shaftStart - 38 * s, 0);
    ctx.lineTo(shaftStart + 14 * s, 0);
    ctx.closePath();
    ctx.fill();

    const pomBot = ctx.createLinearGradient(shaftStart - 38 * s, 0, shaftStart + 14 * s, 14 * s);
    pomBot.addColorStop(0, '#8d8f98');
    pomBot.addColorStop(0.6, '#212026');
    pomBot.addColorStop(1, '#58151a');
    ctx.fillStyle = pomBot;
    ctx.beginPath();
    ctx.moveTo(shaftStart + 14 * s, 0);
    ctx.lineTo(shaftStart - 38 * s, 0);
    ctx.lineTo(shaftStart - 8 * s, 14 * s);
    ctx.lineTo(shaftStart + 14 * s, 11.5 * s);
    ctx.closePath();
    ctx.fill();

    const langGrad = ctx.createLinearGradient(0, -13 * s, 0, 13 * s);
    langGrad.addColorStop(0, '#bcbab8');
    langGrad.addColorStop(0.32, '#4a4950');
    langGrad.addColorStop(0.7, '#1a191e');
    langGrad.addColorStop(1, '#611c21');
    ctx.fillStyle = langGrad;
    ctx.beginPath();
    ctx.moveTo(eyeX - 212 * s, -3.6 * s);
    ctx.lineTo(eyeX - 92 * s, -5.4 * s);
    ctx.lineTo(eyeX - 92 * s, 5.4 * s);
    ctx.lineTo(eyeX - 212 * s, 3.6 * s);
    ctx.lineTo(eyeX - 224 * s, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(243, 240, 234, 0.34)';
    ctx.lineWidth = 0.8 * s;
    ctx.stroke();

    for (const dx of [-194, -164, -134, -106]) {
      const rx = eyeX + dx * s;
      ctx.fillStyle = '#0c0b0e';
      ctx.beginPath();
      ctx.arc(rx, 0.9 * s, 3.1 * s, 0, Math.PI * 2);
      ctx.fill();
      const rv = ctx.createRadialGradient(rx - 0.8 * s, -0.9 * s, 0.35 * s, rx, 0, 2.7 * s);
      rv.addColorStop(0, '#ffffff');
      rv.addColorStop(0.55, '#8c8b92');
      rv.addColorStop(1, '#242328');
      ctx.fillStyle = rv;
      ctx.beginPath();
      ctx.arc(rx, 0, 2.6 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const dx of [-97, -86.5]) {
      const cg = ctx.createLinearGradient(0, -14 * s, 0, 14 * s);
      cg.addColorStop(0, '#f0eee9');
      cg.addColorStop(0.28, '#6a6972');
      cg.addColorStop(0.72, '#161519');
      cg.addColorStop(1, '#9a1b22');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.roundRect(eyeX + dx * s, -13.8 * s, 7.6 * s, 27.6 * s, 1.5 * s);
      ctx.fill();
    }
    ctx.restore();
  }

  // 2. Top spear-finial + dorsal armor-piercing beak + hero Damascus crescent blade
  ctx.save();
  ctx.translate(eyeX, 0);

  const topSpA = ctx.createLinearGradient(56 * s, -14 * s, 194 * s, 0);
  topSpA.addColorStop(0, '#3a3940');
  topSpA.addColorStop(0.45, '#b8bac2');
  topSpA.addColorStop(0.86, '#f6f5f1');
  topSpA.addColorStop(1, '#ffffff');
  ctx.beginPath();
  ctx.moveTo(54 * s, -11.5 * s);
  ctx.quadraticCurveTo(100 * s, -15.5 * s, 192 * s, 0);
  ctx.lineTo(54 * s, 0);
  ctx.closePath();
  ctx.fillStyle = topSpA;
  ctx.fill();

  const topSpB = ctx.createLinearGradient(56 * s, 0, 194 * s, 14 * s);
  topSpB.addColorStop(0, '#121115');
  topSpB.addColorStop(0.55, '#36353e');
  topSpB.addColorStop(0.9, '#8d8f98');
  topSpB.addColorStop(1, '#eae8e4');
  ctx.beginPath();
  ctx.moveTo(54 * s, 0);
  ctx.lineTo(192 * s, 0);
  ctx.quadraticCurveTo(100 * s, 15.5 * s, 54 * s, 11.5 * s);
  ctx.closePath();
  ctx.fillStyle = topSpB;
  ctx.fill();

  if (!isGhost) {
    ctx.strokeStyle = 'rgba(255,255,255,0.82)';
    ctx.lineWidth = 1.1 * s;
    ctx.beginPath();
    ctx.moveTo(62 * s, 0);
    ctx.lineTo(190 * s, 0);
    ctx.stroke();
    ctx.strokeStyle = '#e01b24';
    ctx.lineWidth = 1.4 * s;
    ctx.beginPath();
    ctx.moveTo(64 * s, 0);
    ctx.lineTo(114 * s, 0);
    ctx.stroke();
  }

  const beakDark = ctx.createLinearGradient(0, -10 * s, -82 * s, -94 * s);
  beakDark.addColorStop(0, '#100f13');
  beakDark.addColorStop(0.55, '#2b2a31');
  beakDark.addColorStop(1, '#898b95');
  ctx.beginPath();
  ctx.moveTo(-42 * s, -12 * s);
  ctx.quadraticCurveTo(-36 * s, -50 * s, -94 * s, -96 * s);
  ctx.quadraticCurveTo(-8 * s, -66 * s, 34 * s, -12 * s);
  ctx.closePath();
  ctx.fillStyle = beakDark;
  ctx.fill();

  const beakBright = ctx.createLinearGradient(32 * s, -12 * s, -94 * s, -96 * s);
  beakBright.addColorStop(0, '#5a5a64');
  beakBright.addColorStop(0.48, '#ccd0d8');
  beakBright.addColorStop(1, '#ffffff');
  ctx.beginPath();
  ctx.moveTo(34 * s, -12 * s);
  ctx.quadraticCurveTo(-8 * s, -66 * s, -94 * s, -96 * s);
  ctx.quadraticCurveTo(-20 * s, -48 * s, 8 * s, -12 * s);
  ctx.closePath();
  ctx.fillStyle = beakBright;
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.56)';
  ctx.lineWidth = 1.0 * s;
  ctx.beginPath();
  ctx.moveTo(34 * s, -12 * s);
  ctx.quadraticCurveTo(-8 * s, -66 * s, -94 * s, -96 * s);
  ctx.stroke();

  const traceBladeOuterPath = (c: CanvasRenderingContext2D): void => {
    c.beginPath();
    c.moveTo(-54 * s, 10 * s);
    c.bezierCurveTo(-48 * s, 50 * s, -112 * s, 68 * s, -192 * s, 106 * s);
    c.bezierCurveTo(-86 * s, 192 * s, 74 * s, 190 * s, 174 * s, 106 * s);
    c.bezierCurveTo(114 * s, 68 * s, 72 * s, 44 * s, 58 * s, 10 * s);
    c.closePath();
  };

  const traceFullerCutout = (c: CanvasRenderingContext2D): void => {
    c.moveTo(-66 * s, 84 * s);
    c.quadraticCurveTo(-2 * s, 59 * s, 64 * s, 82 * s);
    c.quadraticCurveTo(-2 * s, 102 * s, -66 * s, 84 * s);
    c.closePath();
    c.moveTo(86 * s, 75 * s);
    c.arc(80 * s, 75 * s, 6 * s, 0, Math.PI * 2, true);
  };

  ctx.save();
  if (!isGhost) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.94)';
    ctx.shadowBlur = 30 * s;
    ctx.shadowOffsetY = 12 * s;
  }
  const cheekGrad = ctx.createLinearGradient(-165 * s, 12 * s, 145 * s, 172 * s);
  cheekGrad.addColorStop(0, '#09080a');
  cheekGrad.addColorStop(0.28, '#17161b');
  cheekGrad.addColorStop(0.56, '#27262e');
  cheekGrad.addColorStop(0.82, '#141318');
  cheekGrad.addColorStop(1, '#311419');
  traceBladeOuterPath(ctx);
  if (!isGhost) traceFullerCutout(ctx);
  ctx.fillStyle = cheekGrad;
  ctx.fill('evenodd');
  ctx.restore();

  ctx.save();
  traceBladeOuterPath(ctx);
  if (!isGhost) traceFullerCutout(ctx);
  ctx.clip('evenodd');

  if (!isGhost) {
    const temperGrad = ctx.createRadialGradient(-6 * s, 56 * s, 8 * s, 0, 74 * s, 155 * s);
    temperGrad.addColorStop(0, 'rgba(185, 18, 28, 0.24)');
    temperGrad.addColorStop(0.55, 'rgba(92, 8, 15, 0.08)');
    temperGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = temperGrad;
    ctx.fillRect(-210 * s, 0, 420 * s, 210 * s);

    ctx.strokeStyle = 'rgba(232, 234, 240, 0.065)';
    ctx.lineWidth = 1.0 * s;
    for (let row = 18; row <= 156; row += 8.5) {
      ctx.beginPath();
      for (let x = -195; x <= 180; x += 22) {
        const yOff =
          Math.sin(x * 0.042 + row * 0.21) * 4.5 + Math.cos(x * 0.019 - row * 0.11) * 3.0;
        if (x === -195) ctx.moveTo(x * s, (row + yOff) * s);
        else ctx.lineTo(x * s, (row + yOff) * s);
      }
      ctx.stroke();
    }

    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.88)';
    ctx.lineWidth = 4.6 * s;
    ctx.beginPath();
    ctx.moveTo(-136 * s, 102 * s);
    ctx.bezierCurveTo(-52 * s, 134 * s, 52 * s, 132 * s, 126 * s, 96 * s);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(224, 27, 36, 0.85)';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.moveTo(-134 * s, 102.6 * s);
    ctx.bezierCurveTo(-52 * s, 134.6 * s, 52 * s, 132.6 * s, 124 * s, 96.6 * s);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(235, 236, 242, 0.26)';
    ctx.lineWidth = 0.8 * s;
    ctx.beginPath();
    ctx.moveTo(-132 * s, 104.5 * s);
    ctx.bezierCurveTo(-52 * s, 136.5 * s, 52 * s, 134.5 * s, 122 * s, 98.5 * s);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(243, 240, 234, 0.26)';
    ctx.lineWidth = 0.85 * s;
    ctx.beginPath();
    ctx.moveTo(-38 * s, 44 * s);
    ctx.lineTo(38 * s, 44 * s);
    ctx.moveTo(0, 31 * s);
    ctx.lineTo(0, 56 * s);
    ctx.stroke();
    ctx.fillStyle = '#e01b24';
    ctx.beginPath();
    ctx.arc(0, 44 * s, 2.2 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  const bevelGrad = ctx.createLinearGradient(-192 * s, 110 * s, 174 * s, 110 * s);
  bevelGrad.addColorStop(0, '#2c2d35');
  bevelGrad.addColorStop(sheenPhase - 0.34, '#626470');
  bevelGrad.addColorStop(sheenPhase - 0.14, '#bcc1cc');
  bevelGrad.addColorStop(sheenPhase, '#ffffff');
  bevelGrad.addColorStop(sheenPhase + 0.15, '#9094a0');
  bevelGrad.addColorStop(sheenPhase + 0.35, '#41434d');
  bevelGrad.addColorStop(1, '#262730');

  ctx.beginPath();
  ctx.moveTo(-192 * s, 106 * s);
  ctx.bezierCurveTo(-86 * s, 192 * s, 74 * s, 190 * s, 174 * s, 106 * s);
  ctx.bezierCurveTo(68 * s, 158 * s, -78 * s, 160 * s, -192 * s, 106 * s);
  ctx.closePath();
  ctx.fillStyle = bevelGrad;
  ctx.fill();

  const bevelDepthGrad = ctx.createLinearGradient(0, 106 * s, 0, 182 * s);
  bevelDepthGrad.addColorStop(0, 'rgba(10, 10, 13, 0.54)');
  bevelDepthGrad.addColorStop(0.26, 'rgba(255, 255, 255, 0.22)');
  bevelDepthGrad.addColorStop(0.66, 'rgba(16, 15, 20, 0.18)');
  bevelDepthGrad.addColorStop(0.91, 'rgba(255, 255, 255, 0.65)');
  bevelDepthGrad.addColorStop(1, 'rgba(224, 27, 36, 0.78)');
  ctx.fillStyle = bevelDepthGrad;
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.66)';
  ctx.lineWidth = 1.25 * s;
  ctx.beginPath();
  ctx.moveTo(-190 * s, 106 * s);
  ctx.bezierCurveTo(-78 * s, 160 * s, 68 * s, 158 * s, 172 * s, 106 * s);
  ctx.stroke();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.2 * s;
  ctx.beginPath();
  ctx.moveTo(-192 * s, 106 * s);
  ctx.bezierCurveTo(-86 * s, 192 * s, 74 * s, 190 * s, 174 * s, 106 * s);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(224, 27, 36, 0.92)';
  ctx.lineWidth = 1.45 * s;
  ctx.beginPath();
  ctx.moveTo(-188 * s, 104 * s);
  ctx.bezierCurveTo(-85 * s, 188 * s, 73 * s, 186 * s, 170 * s, 104 * s);
  ctx.stroke();

  ctx.restore();

  if (!isGhost) {
    ctx.save();
    ctx.strokeStyle = 'rgba(235, 234, 230, 0.44)';
    ctx.lineWidth = 0.95 * s;
    traceBladeOuterPath(ctx);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(224, 227, 235, 0.80)';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.moveTo(-66 * s, 84 * s);
    ctx.quadraticCurveTo(-2 * s, 59 * s, 64 * s, 82 * s);
    ctx.quadraticCurveTo(-2 * s, 102 * s, -66 * s, 84 * s);
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(224, 27, 36, 0.78)';
    ctx.lineWidth = 1.0 * s;
    ctx.beginPath();
    ctx.arc(80 * s, 75 * s, 6 * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Forged ribbed hexagonal eye socket clamp
  ctx.save();
  const sockGrad = ctx.createLinearGradient(0, -19 * s, 0, 19 * s);
  sockGrad.addColorStop(0, '#ceccc8');
  sockGrad.addColorStop(0.22, '#4a4952');
  sockGrad.addColorStop(0.52, '#141317');
  sockGrad.addColorStop(0.8, '#2d2b33');
  sockGrad.addColorStop(1, '#7a171e');
  ctx.beginPath();
  ctx.moveTo(-64 * s, -15 * s);
  ctx.lineTo(-42 * s, -18.8 * s);
  ctx.lineTo(44 * s, -18.8 * s);
  ctx.lineTo(62 * s, -14.8 * s);
  ctx.lineTo(62 * s, 14.8 * s);
  ctx.lineTo(44 * s, 18.8 * s);
  ctx.lineTo(-42 * s, 18.8 * s);
  ctx.lineTo(-64 * s, 15 * s);
  ctx.closePath();
  ctx.fillStyle = sockGrad;
  ctx.fill();

  if (!isGhost) {
    ctx.strokeStyle = 'rgba(243, 240, 234, 0.44)';
    ctx.lineWidth = 1.0 * s;
    ctx.stroke();
    for (const rx of [-38, 0, 38]) {
      ctx.strokeStyle = rx === 0 ? '#e01b24' : 'rgba(243, 240, 234, 0.30)';
      ctx.lineWidth = rx === 0 ? 2.1 * s : 1.1 * s;
      ctx.beginPath();
      ctx.moveTo(rx * s, -17.8 * s);
      ctx.lineTo(rx * s, 17.8 * s);
      ctx.stroke();
    }
    for (const bx of [-22, 22]) {
      ctx.fillStyle = '#09080a';
      ctx.beginPath();
      ctx.arc(bx * s, 0.8 * s, 4.4 * s, 0, Math.PI * 2);
      ctx.fill();
      const bg = ctx.createRadialGradient((bx - 1.2) * s, -1.2 * s, 0.45 * s, bx * s, 0, 3.9 * s);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.5, '#7e7d86');
      bg.addColorStop(1, '#1d1c22');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx * s, 0, 3.8 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  ctx.restore();
}

/**
 * Lightweight per-frame dynamic silk ribbon trailing behind the collar.
 */
function drawAxeRibbon(
  ctx: CanvasRenderingContext2D,
  bladeR: number,
  theta: number,
  vel: number,
  s: number
): void {
  const colX = bladeR - 96 * s;
  const lag = Math.min(1.6, 0.3 + vel * 0.28);
  const wave = Math.sin(theta * 6.5) * 14 * s;

  ctx.save();
  ctx.fillStyle = '#b9121c';
  ctx.globalAlpha = 0.88;
  ctx.beginPath();
  ctx.moveTo(colX + 4 * s, -10 * s);
  ctx.bezierCurveTo(
    colX - 52 * s,
    -36 * s * lag + wave,
    colX - 122 * s,
    -74 * s * lag - wave * 0.5,
    colX - 224 * s,
    -120 * s * lag + wave * 0.4
  );
  ctx.lineTo(colX - 208 * s, -105 * s * lag + wave * 0.4);
  ctx.bezierCurveTo(
    colX - 110 * s,
    -54 * s * lag - wave * 0.45,
    colX - 44 * s,
    -22 * s * lag + wave * 0.8,
    colX - 6 * s,
    -8 * s
  );
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 68, 76, 0.72)';
  ctx.lineWidth = 1.8 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(colX - 1 * s, -10 * s);
  ctx.bezierCurveTo(
    colX - 64 * s,
    -54 * s * lag - wave * 0.45,
    colX - 134 * s,
    -42 * s * lag + wave * 0.9,
    colX - 190 * s,
    -84 * s * lag - wave * 0.3
  );
  ctx.stroke();
  ctx.restore();
}

/**
 * Peak-velocity star glint flare sliding along the cutting edge (drawn on top of axe sprite).
 */
function drawAxeEdgeGlint(
  ctx: CanvasRenderingContext2D,
  bladeR: number,
  theta: number,
  vel: number,
  s: number
): void {
  if (vel <= 0.34) return;
  const sheenPhase = Math.max(0.14, Math.min(0.86, 0.5 + Math.sin(theta * 2.1) * 0.34));
  const localGx = (-115 + sheenPhase * 230) * s;
  const gx = bladeR + localGx;
  const gy = (170 - Math.pow(localGx / (172 * s), 2) * 52) * s;
  const flare = Math.min(1.12, vel * 0.42);
  ctx.save();
  ctx.translate(gx, gy);
  ctx.fillStyle = 'rgba(224, 27, 36, 0.34)';
  ctx.beginPath();
  ctx.arc(0, 0, 22 * s * flare, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 224, 226, 0.82)';
  ctx.beginPath();
  ctx.arc(0, 0, 9 * s * flare, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath();
  ctx.moveTo(-26 * s * flare, 0);
  ctx.lineTo(26 * s * flare, 0);
  ctx.moveTo(0, -15 * s * flare);
  ctx.lineTo(0, 15 * s * flare);
  ctx.stroke();
  ctx.restore();
}

interface AxeSpriteBundle {
  readonly key: string;
  readonly axeSprite: HTMLCanvasElement;
  readonly ghostSprite: HTMLCanvasElement;
  readonly axeMinX: number;
  readonly axeMinY: number;
  readonly axeW: number;
  readonly axeH: number;
  readonly wakeSprite: HTMLCanvasElement;
  readonly wakeMinX: number;
  readonly wakeMinY: number;
  readonly wakeW: number;
  readonly wakeH: number;
}

let cachedSprites: AxeSpriteBundle | null = null;

function getOrBuildAxeSprites(g: AxeSwingGeometry, dpr: number): AxeSpriteBundle | null {
  if (typeof document === 'undefined') return null;
  const spriteDpr = Math.min(dpr, 1.75);
  const key = `${Math.round(g.bladeR)}:${Math.round(g.axeScale * 100)}:${Math.round(spriteDpr * 100)}`;
  if (cachedSprites && cachedSprites.key === key) {
    return cachedSprites;
  }

  const s = g.axeScale;
  const shaftStart = Math.max(16, g.bladeR - 660 * s);
  const axeMinX = Math.floor(shaftStart - 72 * s);
  const axeMaxX = Math.ceil(g.bladeR + 216 * s);
  const axeMinY = Math.floor(-126 * s);
  const axeMaxY = Math.ceil(236 * s);
  const axeW = Math.max(64, axeMaxX - axeMinX);
  const axeH = Math.max(64, axeMaxY - axeMinY);

  const axeSprite = document.createElement('canvas');
  axeSprite.width = Math.round(axeW * spriteDpr);
  axeSprite.height = Math.round(axeH * spriteDpr);
  const aCtx = axeSprite.getContext('2d');
  if (!aCtx) return null;
  aCtx.setTransform(spriteDpr, 0, 0, spriteDpr, -axeMinX * spriteDpr, -axeMinY * spriteDpr);
  drawStaticForgedAxeModel(aCtx, { bladeR: g.bladeR, isGhost: false, scale: s });

  const ghostSprite = document.createElement('canvas');
  ghostSprite.width = Math.round(axeW * spriteDpr);
  ghostSprite.height = Math.round(axeH * spriteDpr);
  const gCtx = ghostSprite.getContext('2d');
  if (!gCtx) return null;
  gCtx.setTransform(spriteDpr, 0, 0, spriteDpr, -axeMinX * spriteDpr, -axeMinY * spriteDpr);
  drawStaticForgedAxeModel(gCtx, { bladeR: g.bladeR, isGhost: true, scale: s });

  // Pre-render the feathered crimson/white slash wake ONCE in tight local bounds
  const span = 0.44;
  const innerR = Math.max(85, g.bladeR - 235 * s);
  const outerR = g.bladeR + 185 * s;
  const startA = g.edgeLead - span;
  const endA = g.edgeLead + 0.01;

  let wMinX = Infinity;
  let wMaxX = -Infinity;
  let wMinY = Infinity;
  let wMaxY = -Infinity;
  for (let i = 0; i <= 12; i += 1) {
    const a = startA + (endA - startA) * (i / 12);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (const r of [innerR, outerR]) {
      const px = ca * r;
      const py = sa * r;
      if (px < wMinX) wMinX = px;
      if (px > wMaxX) wMaxX = px;
      if (py < wMinY) wMinY = py;
      if (py > wMaxY) wMaxY = py;
    }
  }
  const pad = Math.ceil(28 * s);
  const wakeMinX = Math.floor(wMinX - pad);
  const wakeMinY = Math.floor(wMinY - pad);
  const wakeW = Math.max(64, Math.ceil(wMaxX + pad) - wakeMinX);
  const wakeH = Math.max(64, Math.ceil(wMaxY + pad) - wakeMinY);

  const wakeSprite = document.createElement('canvas');
  wakeSprite.width = Math.round(wakeW * spriteDpr);
  wakeSprite.height = Math.round(wakeH * spriteDpr);
  const wCtx = wakeSprite.getContext('2d');
  if (!wCtx) return null;
  wCtx.setTransform(spriteDpr, 0, 0, spriteDpr, -wakeMinX * spriteDpr, -wakeMinY * spriteDpr);

  const sweepFrac = (endA - startA) / (Math.PI * 2);
  let wakeStroke: string | CanvasGradient = 'rgba(224, 27, 36, 0.5)';
  if (typeof wCtx.createConicGradient === 'function') {
    const cg = wCtx.createConicGradient(startA, 0, 0);
    cg.addColorStop(0, 'rgba(95, 4, 10, 0)');
    cg.addColorStop(sweepFrac * 0.34, 'rgba(155, 10, 18, 0.24)');
    cg.addColorStop(sweepFrac * 0.72, 'rgba(224, 27, 36, 0.62)');
    cg.addColorStop(sweepFrac * 0.93, 'rgba(255, 186, 190, 0.82)');
    cg.addColorStop(Math.min(1, sweepFrac), 'rgba(255, 255, 255, 0.94)');
    cg.addColorStop(Math.min(1, sweepFrac + 0.004), 'rgba(255, 255, 255, 0)');
    wakeStroke = cg;
  }

  const bands = 14;
  const bandW = ((outerR - innerR) / bands) * 1.35;
  wCtx.strokeStyle = wakeStroke;
  wCtx.lineCap = 'butt';
  for (let b = 0; b < bands; b += 1) {
    const t = (b + 0.5) / bands;
    const r = innerR + t * (outerR - innerR);
    const radialMask = Math.pow(Math.sin(t * Math.PI), 1.45);
    wCtx.globalAlpha = radialMask * 0.92;
    wCtx.lineWidth = bandW;
    wCtx.beginPath();
    wCtx.arc(0, 0, r, startA, endA, false);
    wCtx.stroke();
  }
  wCtx.globalAlpha = 1;

  wCtx.save();
  wCtx.rotate(g.edgeLead);
  const shearGrad = wCtx.createLinearGradient(innerR, 0, outerR, 0);
  shearGrad.addColorStop(0, 'rgba(224, 27, 36, 0)');
  shearGrad.addColorStop(0.24, 'rgba(224, 27, 36, 0.88)');
  shearGrad.addColorStop(0.68, 'rgba(255, 252, 248, 0.98)');
  shearGrad.addColorStop(0.94, 'rgba(255, 255, 255, 0.84)');
  shearGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  wCtx.strokeStyle = shearGrad;
  wCtx.lineWidth = 3.2 * s;
  wCtx.beginPath();
  wCtx.moveTo(innerR, 0);
  wCtx.lineTo(outerR, 0);
  wCtx.stroke();
  wCtx.restore();

  cachedSprites = {
    key,
    axeSprite,
    ghostSprite,
    axeMinX,
    axeMinY,
    axeW,
    axeH,
    wakeSprite,
    wakeMinX,
    wakeMinY,
    wakeW,
    wakeH,
  };
  return cachedSprites;
}

/**
 * Lazily pre-bakes the Damascus axe and slash wake sprites during browser idle
 * time so switching into Crimson Bloom has zero first-frame rasterization lag.
 */
export function prewarmAxeTransition(): void {
  if (typeof window === 'undefined') return;
  const run = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const g = computeAxeSwingGeometry(window.innerWidth, window.innerHeight);
    getOrBuildAxeSprites(g, dpr);
  };
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(run, { timeout: 1200 });
  } else {
    window.setTimeout(run, 180);
  }
}

interface CleaveSpark {
  readonly spawnAt: number;
  readonly rOff: number;
  readonly len: number;
  readonly thick: number;
  readonly white: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  alive: boolean;
  life: number;
}

/**
 * Renders the "Thorn Cleaver" Damascus battle-axe sweep exclusively when
 * transitioning into the Crimson Bloom theme. Uses cached offscreen GPU sprites
 * and dt-normalized motion for locked 60/120fps playback without stutter.
 */
export const AxeTransitionOverlay: React.FC<AxeTransitionOverlayProps> = ({ trigger, onDone }) => {
  const snapshotHostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!trigger) return;
    const triggerId = trigger.id;
    const snapshotHost = snapshotHostRef.current;
    let finished = false;

    const cleanupSnapshot = (): void => {
      if (snapshotHost) {
        snapshotHost.innerHTML = '';
        snapshotHost.style.clipPath = '';
      }
    };

    const finishOnce = (): void => {
      if (finished) return;
      finished = true;
      delete document.documentElement.dataset.axeRecoil;
      delete document.documentElement.dataset.axeCleave;
      cleanupSnapshot();
      onDoneRef.current(triggerId);
    };

    if (
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      finishOnce();
      return;
    }

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      finishOnce();
      return;
    }

    if (snapshotHost && trigger.snapshotNode) {
      snapshotHost.innerHTML = '';
      snapshotHost.appendChild(trigger.snapshotNode);
      snapshotHost.style.clipPath = 'none';
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const g = computeAxeSwingGeometry(w, h);
    const sprites = getOrBuildAxeSprites(g, dpr);
    if (!sprites) {
      finishOnce();
      return;
    }

    // Start clock on the first rAF paint so React flush latency never causes an initial jump
    let t0: number | null = null;
    let prevNow = 0;
    let prevTheta = g.thetaStart;
    let shook = false;
    let rafId = 0;
    let cancelled = false;
    let recoilTimer = 0;

    const sparks: readonly CleaveSpark[] = Array.from({ length: 36 }, (_, i) => ({
      spawnAt: 0.16 + (i / 36) * 0.56,
      rOff: (Math.random() - 0.48) * (340 * g.axeScale),
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      alive: false,
      life: 0,
      len: 8 + Math.random() * 17,
      thick: 1.3 + Math.random() * 2.1,
      white: i % 4 === 0,
    }));

    const safetyTimer = window.setTimeout(() => {
      if (cancelled) return;
      ctx.clearRect(0, 0, w, h);
      finishOnce();
    }, AXE_SWING_DURATION_MS + 360);

    const pivotStr = `${g.pivotX.toFixed(1)}px ${g.pivotY.toFixed(1)}px`;

    const frame = (now: number): void => {
      if (cancelled) return;
      if (t0 === null) {
        t0 = now;
        prevNow = now;
      }

      const dtMs = Math.min(33, Math.max(4, now - prevNow));
      const dtScale = dtMs / 16.667;
      prevNow = now;

      const u = Math.min(1, (now - t0) / AXE_SWING_DURATION_MS);
      const theta = g.thetaStart + (g.thetaEnd - g.thetaStart) * axeSwingProgress(u);
      const vel = Math.max(0, (theta - prevTheta) / (dtMs / 1000)) * 0.42;
      prevTheta = theta;

      if (!shook && u > 0.42) {
        shook = true;
        document.documentElement.dataset.axeRecoil = 'true';
        recoilTimer = window.setTimeout(() => {
          delete document.documentElement.dataset.axeRecoil;
        }, 250);
      }

      const edgeA = Math.max(g.angleTL - 0.04, theta + g.edgeLead);

      // Clip frozen old-theme snapshot strictly AHEAD of the forged cutting edge,
      // uncovering the live Crimson Bloom theme directly behind the blade!
      if (snapshotHost) {
        const endA = Math.max(edgeA + 0.01, g.thetaEnd + 0.42);
        const spanA = endA - edgeA;
        let poly = `polygon(${pivotStr}`;
        for (let st = 0; st <= 4; st += 1) {
          const a = edgeA + spanA * (st * 0.25);
          poly += `, ${(g.pivotX + Math.cos(a) * g.farDist).toFixed(1)}px ${(g.pivotY + Math.sin(a) * g.farDist).toFixed(1)}px`;
        }
        snapshotHost.style.clipPath = `${poly})`;
      }

      ctx.clearRect(0, 0, w, h);

      ctx.save();
      ctx.translate(g.pivotX, g.pivotY);
      ctx.rotate(theta);

      // 1. Pre-rendered feathered crimson slash wake (1 GPU blit)
      if (vel >= 0.08) {
        ctx.globalAlpha = Math.min(1, 0.36 + vel * 0.32);
        ctx.drawImage(
          sprites.wakeSprite,
          sprites.wakeMinX,
          sprites.wakeMinY,
          sprites.wakeW,
          sprites.wakeH
        );
        ctx.globalAlpha = 1;
      }

      // 2. Motion-blur ghost trails (2 GPU blits)
      if (vel > 0.5) {
        const gStrength = Math.min(1, (vel - 0.42) * 0.55);
        ctx.save();
        ctx.rotate(-0.078);
        ctx.globalAlpha = 0.14 * gStrength;
        ctx.drawImage(
          sprites.ghostSprite,
          sprites.axeMinX,
          sprites.axeMinY,
          sprites.axeW,
          sprites.axeH
        );
        ctx.rotate(0.042);
        ctx.globalAlpha = 0.28 * gStrength;
        ctx.drawImage(
          sprites.ghostSprite,
          sprites.axeMinX,
          sprites.axeMinY,
          sprites.axeW,
          sprites.axeH
        );
        ctx.restore();
      }

      // 3. Trailing silk ribbon -> forged battle-axe sprite (1 GPU blit) -> cutting-edge glint
      drawAxeRibbon(ctx, g.bladeR, theta, vel, g.axeScale);
      ctx.drawImage(
        sprites.axeSprite,
        sprites.axeMinX,
        sprites.axeMinY,
        sprites.axeW,
        sprites.axeH
      );
      drawAxeEdgeGlint(ctx, g.bladeR, theta, vel, g.axeScale);
      ctx.restore();

      // 4. Frame-rate independent cleave sparks
      const drag = Math.pow(0.96, dtScale);
      for (const sp of sparks) {
        if (!sp.alive && u >= sp.spawnAt) {
          sp.alive = true;
          const r = Math.max(160, g.bladeR + sp.rOff);
          sp.x = g.pivotX + Math.cos(edgeA) * r;
          sp.y = g.pivotY + Math.sin(edgeA) * r;
          const spd = 7.5 + Math.random() * 11.5;
          sp.vx = -Math.sin(edgeA) * spd + Math.cos(edgeA) * (1.2 + Math.random() * 3.5);
          sp.vy = Math.cos(edgeA) * spd + Math.sin(edgeA) * (1.2 + Math.random() * 3.5);
        }
        if (sp.alive) {
          sp.x += sp.vx * dtScale;
          sp.y += sp.vy * dtScale;
          sp.vx *= drag;
          sp.vy = sp.vy * drag + 0.26 * dtScale;
          sp.life += 0.044 * dtScale;
          const al = Math.max(0, 1 - sp.life);
          if (al > 0.02) {
            ctx.save();
            ctx.translate(sp.x, sp.y);
            ctx.rotate(Math.atan2(sp.vy, sp.vx));
            ctx.globalAlpha = al;
            ctx.fillStyle = sp.white ? '#fff8f5' : '#e61c26';
            ctx.beginPath();
            ctx.ellipse(
              0,
              0,
              sp.len * (0.5 + al * 0.5),
              sp.thick * (0.45 + al * 0.55),
              0,
              0,
              Math.PI * 2
            );
            ctx.fill();
            ctx.restore();
          }
        }
      }

      if (u < 1) {
        rafId = window.requestAnimationFrame(frame);
      } else {
        window.clearTimeout(safetyTimer);
        ctx.clearRect(0, 0, w, h);
        finishOnce();
      }
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(safetyTimer);
      window.clearTimeout(recoilTimer);
      delete document.documentElement.dataset.axeRecoil;
      delete document.documentElement.dataset.axeCleave;
      cleanupSnapshot();
      ctx.clearRect(0, 0, w, h);
    };
  }, [trigger]);

  if (!trigger) return null;

  return (
    <>
      <div
        ref={snapshotHostRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100vh',
          overflow: 'hidden',
          pointerEvents: 'none',
          contain: 'strict',
          willChange: 'clip-path',
          transform: 'translateZ(0)',
          zIndex: 9990,
        }}
      />
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100vh',
          pointerEvents: 'none',
          transform: 'translateZ(0)',
          zIndex: 9999,
        }}
      />
    </>
  );
};
