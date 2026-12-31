import { getFirecrackerIconMarkup, renderFirecrackerIconSvg } from './FirecrackerIcons';

export type FirecrackerSlotId =
  | 'kwitis'
  | 'small_rockets'
  | 'triangles'
  | 'sinturon'
  | 'fountain'
  | 'luces';

export type SpecificFirecrackerId =
  | 'kwitis'
  | 'baby_rocket'
  | 'el_diablo'
  | 'bawang'
  | 'small_triangulo'
  | 'sinturon'
  | 'fountain'
  | 'luces_gold'
  | 'luces_red'
  | 'luces_green';

export interface FirecrackerVariantDef {
  id: SpecificFirecrackerId;
  name: string;
  shortName: string;
  tagalogTag: 'PAPUTOK' | 'PAILAW';
  shortDesc: string;
  hintLmb: string;
  hintRmb: string;
}

export interface WheelWedgeDef {
  slotIndex: number; // 0..5 (12 o'clock clockwise)
  slotId: FirecrackerSlotId;
  hotkey: string;
  wedgeTitle: string;
  variants: FirecrackerVariantDef[];
}

export const WHEEL_WEDGES: WheelWedgeDef[] = [
  {
    slotIndex: 0,
    slotId: 'kwitis',
    hotkey: '1',
    wedgeTitle: 'Kwitis',
    variants: [
      {
        id: 'kwitis',
        name: 'Kwitis',
        shortName: 'Kwitis',
        tagalogTag: 'PAPUTOK',
        shortDesc: 'Sky rocket',
        hintLmb: 'Launch',
        hintRmb: 'Place Bote',
      },
    ],
  },
  {
    slotIndex: 1,
    slotId: 'small_rockets',
    hotkey: '2',
    wedgeTitle: 'Baby Rocket',
    variants: [
      {
        id: 'baby_rocket',
        name: 'Baby Rocket',
        shortName: 'Baby Rocket',
        tagalogTag: 'PAPUTOK',
        shortDesc: 'Whistler rocket',
        hintLmb: 'Launch',
        hintRmb: 'Angle Bote',
      },
      {
        id: 'el_diablo',
        name: 'El Diablo',
        shortName: 'El Diablo',
        tagalogTag: 'PAPUTOK',
        shortDesc: 'Quick-toss cracker',
        hintLmb: 'Toss',
        hintRmb: 'Place',
      },
    ],
  },
  {
    slotIndex: 2,
    slotId: 'triangles',
    hotkey: '3',
    wedgeTitle: 'Bawang',
    variants: [
      {
        id: 'bawang',
        name: 'Bawang',
        shortName: 'Bawang',
        tagalogTag: 'PAPUTOK',
        shortDesc: 'Heavy garlic cracker',
        hintLmb: 'Cook & Throw',
        hintRmb: 'Place',
      },
      {
        id: 'small_triangulo',
        name: 'Triangulo',
        shortName: 'Triangulo',
        tagalogTag: 'PAPUTOK',
        shortDesc: 'Newspaper triangle',
        hintLmb: 'Cook & Throw',
        hintRmb: 'Place',
      },
    ],
  },
  {
    slotIndex: 3,
    slotId: 'sinturon',
    hotkey: '4',
    wedgeTitle: 'Sinturon',
    variants: [
      {
        id: 'sinturon',
        name: 'Sinturon ni Hudas',
        shortName: 'Sinturon',
        tagalogTag: 'PAPUTOK',
        shortDesc: 'Rapid-fire belt',
        hintLmb: 'Unroll & Light',
        hintRmb: 'Hang',
      },
    ],
  },
  {
    slotIndex: 4,
    slotId: 'fountain',
    hotkey: '5',
    wedgeTitle: 'Fountain',
    variants: [
      {
        id: 'fountain',
        name: 'Fountain',
        shortName: 'Fountain',
        tagalogTag: 'PAILAW',
        shortDesc: 'Conical spark shower',
        hintLmb: 'Place & Light',
        hintRmb: 'Place Unlit',
      },
    ],
  },
  {
    slotIndex: 5,
    slotId: 'luces',
    hotkey: '6',
    wedgeTitle: 'Luces',
    variants: [
      {
        id: 'luces_gold',
        name: 'Luces · Gold',
        shortName: 'Luces',
        tagalogTag: 'PAILAW',
        shortDesc: 'Gold wire sparkler',
        hintLmb: 'Light',
        hintRmb: 'Spin',
      },
      {
        id: 'luces_red',
        name: 'Luces · Red',
        shortName: 'Luces',
        tagalogTag: 'PAILAW',
        shortDesc: 'Crimson sparkler',
        hintLmb: 'Light',
        hintRmb: 'Spin',
      },
      {
        id: 'luces_green',
        name: 'Luces · Green',
        shortName: 'Luces',
        tagalogTag: 'PAILAW',
        shortDesc: 'Emerald sparkler',
        hintLmb: 'Light',
        hintRmb: 'Spin',
      },
    ],
  },
];

/**
 * Pure math helper for virtual pointer-lock radial wheel selection (unit-tested in Vitest).
 * Wedge 0 is centered at 12 o'clock (top: vx=0, vy=-1), advancing clockwise in 60° steps.
 */
export function computeRadialWedgeSelection(
  vx: number,
  vy: number,
  currentSlot: number,
  deadzonePx = 22,
  maxRadiusPx = 90,
  hysteresisDeg = 4,
): { clampedVx: number; clampedVy: number; selectedSlot: number } {
  const len = Math.hypot(vx, vy);
  let clampedVx = vx;
  let clampedVy = vy;
  if (len > maxRadiusPx && len > 1e-5) {
    clampedVx = (vx / len) * maxRadiusPx;
    clampedVy = (vy / len) * maxRadiusPx;
  }

  if (len < deadzonePx) {
    return { clampedVx, clampedVy, selectedSlot: currentSlot };
  }

  // Convert screen vector (right = +x, down = +y) to clockwise degrees from 12 o'clock (0..360)
  let degFromTop = (Math.atan2(clampedVx, -clampedVy) * 180) / Math.PI;
  if (degFromTop < 0) degFromTop += 360;

  const candidateSlot = Math.floor(((degFromTop + 30) % 360) / 60);

  if (candidateSlot !== currentSlot && currentSlot >= 0 && currentSlot < 6) {
    // Apply boundary hysteresis around currentSlot's ±(30 + hysteresisDeg) center
    const currentCenter = currentSlot * 60;
    let diff = Math.abs(degFromTop - currentCenter);
    if (diff > 180) diff = 360 - diff;
    if (diff <= 30 + hysteresisDeg) {
      return { clampedVx, clampedVy, selectedSlot: currentSlot };
    }
  }

  return { clampedVx, clampedVy, selectedSlot: candidateSlot };
}

/**
 * Manages the open translucent 6-wedge SVG Radial Wheel HUD while keeping browser Pointer Lock active.
 */
export class RadialWheelHud {
  public isOpen = false;
  private activeSlot = 0;
  private slotBeforeWheel = 0;
  private variantIndices = [0, 0, 0, 0, 0, 0];
  private vx = 0;
  private vy = 0;

  private overlayEl: HTMLElement;
  private svgEl: SVGSVGElement;
  private centerTitleEl: HTMLElement;
  private centerCatEl: HTMLElement;
  private centerVariantEl: HTMLElement;
  private centerPipsEl: HTMLElement;

  private hudCornerEl: HTMLElement;
  private hudClockEl: HTMLElement | null;
  private hudCornerCatEl: HTMLElement;
  private hudCornerNameEl: HTMLElement;
  private trayEl: HTMLElement;
  private trayIcons: HTMLElement[] = [];
  private trayNames: HTMLElement[] = [];
  /** How many more switches before the tray stops explaining itself. */
  private switchesToLearn = 2;
  private hudCornerPipsEl: HTMLElement;
  private hudHintsEl: HTMLElement;

  private wedgeGroups: SVGGElement[] = [];
  private wedgeIcons: SVGGElement[] = [];
  private wedgeTitleLabels: SVGTextElement[] = [];
  private rimIndicatorEl: SVGPathElement | null = null;

  private hintFadeTimer: number | null = null;
  private cinemaIdleTimer: number | null = null;

  private onEquipChange: (variant: FirecrackerVariantDef, slotIndex: number) => void;
  private onTickSound?: () => void;

  constructor(
    onEquipChange: (variant: FirecrackerVariantDef, slotIndex: number) => void,
    onTickSound?: () => void,
  ) {
    this.onEquipChange = onEquipChange;
    this.onTickSound = onTickSound;

    this.overlayEl = document.getElementById('radial-wheel-overlay')!;
    this.svgEl = document.getElementById('wheel-svg') as unknown as SVGSVGElement;
    this.centerTitleEl = document.getElementById('wheel-center-title')!;
    this.centerCatEl = document.getElementById('wheel-center-cat')!;
    this.centerVariantEl = document.getElementById('wheel-center-variant')!;
    this.centerPipsEl = document.getElementById('wheel-center-pips')!;

    this.hudCornerEl = document.getElementById('hud-corner')!;
    this.hudClockEl = document.getElementById('hud-clock');
    this.hudCornerCatEl = document.getElementById('hud-category')!;
    this.hudCornerNameEl = document.getElementById('hud-item-name')!;
    this.trayEl = document.getElementById('hud-tray')!;
    this.hudCornerPipsEl = document.getElementById('hud-variant-pips')!;
    this.hudHintsEl = document.getElementById('hud-hints')!;

    this.buildSvgWedges();
    this.buildTray();
    this.refreshCornerHud(true);

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onMouseWheel, { passive: true });
  }

  public getCurrentVariant(): FirecrackerVariantDef {
    const wedge = WHEEL_WEDGES[this.activeSlot];
    const vIdx = this.variantIndices[this.activeSlot] % wedge.variants.length;
    return wedge.variants[vIdx];
  }

  public selectSlot(slotIndex: number, toggleIfSame = false): void {
    const clamped = ((slotIndex % 6) + 6) % 6;
    const wedge = WHEEL_WEDGES[clamped];
    if (clamped === this.activeSlot && toggleIfSame && wedge.variants.length > 1) {
      this.variantIndices[clamped] = (this.variantIndices[clamped] + 1) % wedge.variants.length;
    }
    this.activeSlot = clamped;
    this.refreshWheelVisuals();
    this.refreshCornerHud(true);
    this.onEquipChange(this.getCurrentVariant(), this.activeSlot);
  }

  public cycleCurrentSubVariant(): void {
    const wedge = WHEEL_WEDGES[this.activeSlot];
    if (wedge.variants.length <= 1) return;
    this.variantIndices[this.activeSlot] =
      (this.variantIndices[this.activeSlot] + 1) % wedge.variants.length;
    this.onTickSound?.();
    this.refreshWheelVisuals();
    this.refreshCornerHud(true);
    this.onEquipChange(this.getCurrentVariant(), this.activeSlot);
  }

  private openWheel(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.slotBeforeWheel = this.activeSlot;
    this.vx = 0;
    this.vy = 0;
    this.overlayEl.classList.remove('hidden');
    this.refreshWheelVisuals();
  }

  private closeWheel(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    if (this.activeSlot !== this.slotBeforeWheel) this.noteSwitch();
    this.overlayEl.classList.add('hidden');
    this.refreshCornerHud(true);
    this.onEquipChange(this.getCurrentVariant(), this.activeSlot);
  }

  private buildTray(): void {
    const add = (parent: HTMLElement, className: string, text = ''): HTMLElement => {
      const el = document.createElement('span');
      el.className = className;
      el.textContent = text;
      parent.appendChild(el);
      return el;
    };
    for (const wedge of WHEEL_WEDGES) {
      const slot = add(this.trayEl, 'tray-slot');
      this.trayIcons.push(add(slot, 'tray-icon'));
      add(slot, 'tray-key', wedge.hotkey);
      this.trayNames.push(add(slot, 'tray-name'));
    }
  }

  /** Once the player has switched by themselves a couple of times, drop the names and how-to line. */
  private noteSwitch(): void {
    if (this.switchesToLearn > 0 && --this.switchesToLearn === 0) {
      window.setTimeout(() => this.hudCornerEl.classList.remove('learning'), 1800);
    }
  }

  private buildSvgWedges(): void {
    const ns = 'http://www.w3.org/2000/svg';
    const rInner = 84;
    const rOuter = 176;
    const gapDeg = 2.6;

    this.svgEl.innerHTML = '';
    this.wedgeGroups = [];
    this.wedgeIcons = [];
    this.wedgeTitleLabels = [];

    for (let i = 0; i < 6; i++) {
      const wedge = WHEEL_WEDGES[i];
      const startDeg = i * 60 - 30 + gapDeg - 90;
      const endDeg = i * 60 + 30 - gapDeg - 90;
      const a0 = (startDeg * Math.PI) / 180;
      const a1 = (endDeg * Math.PI) / 180;

      const x0i = Math.cos(a0) * rInner;
      const y0i = Math.sin(a0) * rInner;
      const x1i = Math.cos(a1) * rInner;
      const y1i = Math.sin(a1) * rInner;

      const x0o = Math.cos(a0) * rOuter;
      const y0o = Math.sin(a0) * rOuter;
      const x1o = Math.cos(a1) * rOuter;
      const y1o = Math.sin(a1) * rOuter;

      const d = [
        `M ${x0i.toFixed(2)} ${y0i.toFixed(2)}`,
        `L ${x0o.toFixed(2)} ${y0o.toFixed(2)}`,
        `A ${rOuter} ${rOuter} 0 0 1 ${x1o.toFixed(2)} ${y1o.toFixed(2)}`,
        `L ${x1i.toFixed(2)} ${y1i.toFixed(2)}`,
        `A ${rInner} ${rInner} 0 0 0 ${x0i.toFixed(2)} ${y0i.toFixed(2)}`,
        'Z',
      ].join(' ');

      const g = document.createElementNS(ns, 'g');
      g.setAttribute('class', 'wheel-wedge-group');

      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', 'wheel-wedge');
      g.appendChild(path);

      const midAngle = ((i * 60 - 90) * Math.PI) / 180;

      // Center of content inside wedge
      const contentR = 130;
      const cx = Math.cos(midAngle) * contentR;
      const cy = Math.sin(midAngle) * contentR;

      // Subtle slot number cleanly stacked above icon in every wedge
      const numTxt = document.createElementNS(ns, 'text');
      numTxt.setAttribute('x', cx.toFixed(1));
      numTxt.setAttribute('y', (cy - 25).toFixed(1));
      numTxt.setAttribute('class', 'wheel-slot-num');
      numTxt.textContent = wedge.hotkey;
      g.appendChild(numTxt);

      // Custom minimalist 24x24 line-art icon centered at (cx, cy - 6)
      const iconG = document.createElementNS(ns, 'g');
      iconG.setAttribute('class', 'wheel-icon-group');
      iconG.setAttribute('transform', `translate(${(cx - 12).toFixed(1)}, ${(cy - 18).toFixed(1)})`);
      iconG.setAttribute('fill', 'none');
      iconG.setAttribute('stroke', 'currentColor');
      iconG.setAttribute('stroke-width', '1.6');
      iconG.setAttribute('stroke-linecap', 'round');
      iconG.setAttribute('stroke-linejoin', 'round');
      g.appendChild(iconG);

      // Short 1-2 word active label below icon
      const titleTxt = document.createElementNS(ns, 'text');
      titleTxt.setAttribute('x', cx.toFixed(1));
      titleTxt.setAttribute('y', (cy + 19).toFixed(1));
      titleTxt.setAttribute('class', 'wheel-label-title');
      titleTxt.textContent = wedge.wedgeTitle;
      g.appendChild(titleTxt);

      this.svgEl.appendChild(g);
      this.wedgeGroups.push(g);
      this.wedgeIcons.push(iconG);
      this.wedgeTitleLabels.push(titleTxt);
    }

    // Glowing directional arc indicator riding just inside the inner ring (r = 79)
    const rimR = 79;
    const halfArcRad = (20 * Math.PI) / 180;
    const rx0 = Math.sin(-halfArcRad) * rimR;
    const ry0 = -Math.cos(-halfArcRad) * rimR;
    const rx1 = Math.sin(halfArcRad) * rimR;
    const ry1 = -Math.cos(halfArcRad) * rimR;

    const rimArc = document.createElementNS(ns, 'path');
    rimArc.setAttribute(
      'd',
      `M ${rx0.toFixed(2)} ${ry0.toFixed(2)} A ${rimR} ${rimR} 0 0 1 ${rx1.toFixed(2)} ${ry1.toFixed(2)}`,
    );
    rimArc.setAttribute('class', 'wheel-rim-indicator');
    this.svgEl.appendChild(rimArc);
    this.rimIndicatorEl = rimArc;
  }

  private renderVariantPipsHtml(count: number, activeIndex: number): string {
    let html = '';
    for (let i = 0; i < count; i++) {
      html += `<span class="variant-pip${i === activeIndex ? ' active' : ''}"></span>`;
    }
    return html;
  }

  private refreshWheelVisuals(): void {
    for (let i = 0; i < 6; i++) {
      const wedge = WHEEL_WEDGES[i];
      const activeVar = wedge.variants[this.variantIndices[i] % wedge.variants.length];
      const isActive = i === this.activeSlot;

      const group = this.wedgeGroups[i];
      group.classList.toggle('active', isActive);
      const midAngle = ((i * 60 - 90) * Math.PI) / 180;
      const push = isActive ? 5 : 0;
      group.style.transform = `translate(${(Math.cos(midAngle) * push).toFixed(1)}px, ${(Math.sin(midAngle) * push).toFixed(1)}px)`;

      this.wedgeIcons[i].innerHTML = getFirecrackerIconMarkup(activeVar.id);
      this.wedgeTitleLabels[i].textContent = activeVar.shortName;
    }

    const cur = this.getCurrentVariant();
    const curWedge = WHEEL_WEDGES[this.activeSlot];
    const vIdx = this.variantIndices[this.activeSlot] % curWedge.variants.length;

    this.centerTitleEl.textContent = cur.name;
    this.centerCatEl.textContent = cur.tagalogTag;
    this.centerCatEl.classList.toggle('pailaw', cur.tagalogTag === 'PAILAW');

    if (curWedge.variants.length > 1) {
      this.centerPipsEl.innerHTML = this.renderVariantPipsHtml(curWedge.variants.length, vIdx);
      this.centerVariantEl.classList.remove('hidden');
    } else {
      this.centerVariantEl.classList.add('hidden');
    }

    // Rotate glowing inner-rim arc toward virtual pointer angle (or snap to active slot center)
    if (this.rimIndicatorEl) {
      const len = Math.hypot(this.vx, this.vy);
      let angleDeg = this.activeSlot * 60;
      if (len >= 6) {
        angleDeg = (Math.atan2(this.vx, -this.vy) * 180) / Math.PI;
      }
      this.rimIndicatorEl.setAttribute('transform', `rotate(${angleDeg.toFixed(1)})`);
    }
  }

  private refreshCornerHud(showHintsBriefly = false): void {
    const cur = this.getCurrentVariant();
    const curWedge = WHEEL_WEDGES[this.activeSlot];
    const vIdx = this.variantIndices[this.activeSlot] % curWedge.variants.length;

    this.hudCornerCatEl.classList.toggle('pailaw', cur.tagalogTag === 'PAILAW');
    this.hudCornerNameEl.textContent = cur.name;
    WHEEL_WEDGES.forEach((wedge, i) => {
      const shown = wedge.variants[this.variantIndices[i] % wedge.variants.length];
      this.trayIcons[i].innerHTML = renderFirecrackerIconSvg(shown.id, 24);
      this.trayNames[i].textContent = shown.shortName;
      this.trayIcons[i].parentElement!.classList.toggle('active', i === this.activeSlot);
    });

    if (curWedge.variants.length > 1) {
      this.hudCornerPipsEl.innerHTML = this.renderVariantPipsHtml(curWedge.variants.length, vIdx);
      this.hudCornerPipsEl.classList.remove('hidden');
    } else {
      this.hudCornerPipsEl.classList.add('hidden');
    }

    const parts = [`LMB ${cur.hintLmb}`, `RMB ${cur.hintRmb}`];
    if (curWedge.variants.length > 1) {
      const next = curWedge.variants[(vIdx + 1) % curWedge.variants.length];
      parts.push(`R ${next.name.split(' · ').pop()}`);
    }
    this.hudHintsEl.textContent = parts.join('  ·  ');

    if (showHintsBriefly) {
      this.hudHintsEl.classList.add('visible');
      this.hudCornerEl.classList.add('awake');
      if (this.hintFadeTimer !== null) window.clearTimeout(this.hintFadeTimer);
      this.hintFadeTimer = window.setTimeout(() => {
        this.hudHintsEl.classList.remove('visible');
        this.hudCornerEl.classList.remove('awake');
        this.hintFadeTimer = null;
      }, 3500);

      // Cinema fallback mode auto-hide support
      this.hudCornerEl.classList.remove('idle-hidden');
      this.hudClockEl?.classList.remove('idle-hidden');
      if (this.cinemaIdleTimer !== null) window.clearTimeout(this.cinemaIdleTimer);
      this.cinemaIdleTimer = window.setTimeout(() => {
        this.hudCornerEl.classList.add('idle-hidden');
        this.hudClockEl?.classList.add('idle-hidden');
        this.cinemaIdleTimer = null;
      }, 4200);
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'KeyQ' || e.code === 'Tab') {
      e.preventDefault();
      if (!e.repeat) this.openWheel();
      return;
    }

    if (e.code === 'KeyR' && !e.repeat) {
      this.cycleCurrentSubVariant();
      return;
    }

    if (!e.repeat && e.code.startsWith('Digit')) {
      const num = Number(e.code.slice(5));
      if (num >= 1 && num <= 6) {
        if (num - 1 !== this.activeSlot) this.noteSwitch();
        this.selectSlot(num - 1, true);
        this.onTickSound?.();
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'KeyQ' || e.code === 'Tab') {
      e.preventDefault();
      this.closeWheel();
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.isOpen) return;
    const prev = this.activeSlot;
    const res = computeRadialWedgeSelection(
      this.vx + e.movementX * 0.72,
      this.vy + e.movementY * 0.72,
      this.activeSlot,
    );
    this.vx = res.clampedVx;
    this.vy = res.clampedVy;

    if (res.selectedSlot !== prev) {
      this.activeSlot = res.selectedSlot;
      this.onTickSound?.();
    }
    this.refreshWheelVisuals();
  };

  private onMouseWheel = (e: WheelEvent): void => {
    if (Math.abs(e.deltaY) < 4) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    this.noteSwitch();
    this.selectSlot(this.activeSlot + dir, false);
    this.onTickSound?.();
  };

  public dispose(): void {
    if (this.hintFadeTimer !== null) window.clearTimeout(this.hintFadeTimer);
    if (this.cinemaIdleTimer !== null) window.clearTimeout(this.cinemaIdleTimer);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('wheel', this.onMouseWheel);
  }
}
