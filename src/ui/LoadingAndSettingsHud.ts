import type { GraphicsTierPreference } from '../config/GraphicsTier';

export interface HudSettingsCallbacks {
  onEnterStreet: () => void;
  onTierPreferenceChange: (pref: GraphicsTierPreference) => void;
  onVolumeChange: (volume01: number) => void;
  onSensitivityChange: (sensMultiplier: number) => void;
}

export type CrosshairState = 'idle' | 'active' | 'cooking';

/**
 * Manages the loading progress bar, the "Enter Street" / ESC Pause overlay,
 * borderless context prompts, crosshair feedback, the top-right midnight clock,
 * and the F3 resource budget monitor.
 */
export class LoadingAndSettingsHud {
  private modalOverlay: HTMLElement;
  private loadingSection: HTMLElement;
  private loadingBar: HTMLElement;
  private loadingStatus: HTMLElement;
  private enterSection: HTMLElement;
  private btnEnter: HTMLButtonElement;

  private crosshairEl: HTMLElement;
  private hudCornerEl: HTMLElement;
  private hudClockWrapEl: HTMLElement;
  private contextPromptEl: HTMLElement;
  private perfHudEl: HTMLElement;
  private clockEl: HTMLElement;

  public showPerfHud = false;
  private isReady = false;
  private elapsedSalubongSeconds = 0;

  constructor(callbacks: HudSettingsCallbacks) {
    this.modalOverlay = document.getElementById('modal-overlay')!;
    this.loadingSection = document.getElementById('loading-section')!;
    this.loadingBar = document.getElementById('loading-bar')!;
    this.loadingStatus = document.getElementById('loading-status')!;
    this.enterSection = document.getElementById('enter-section')!;
    this.btnEnter = document.getElementById('btn-enter') as HTMLButtonElement;

    this.crosshairEl = document.getElementById('crosshair')!;
    this.hudCornerEl = document.getElementById('hud-corner')!;
    this.hudClockWrapEl = document.getElementById('hud-clock')!;
    this.contextPromptEl = document.getElementById('context-prompt')!;
    this.perfHudEl = document.getElementById('perf-hud')!;
    this.clockEl = document.getElementById('hud-time')!;

    this.btnEnter.addEventListener('click', () => {
      callbacks.onEnterStreet();
    });

    const selectTier = document.getElementById('select-tier') as HTMLSelectElement;
    selectTier.addEventListener('change', () => {
      callbacks.onTierPreferenceChange(selectTier.value as GraphicsTierPreference);
    });

    const rangeVolume = document.getElementById('range-volume') as HTMLInputElement;
    rangeVolume.addEventListener('input', () => {
      callbacks.onVolumeChange(Number(rangeVolume.value) / 100);
    });

    const rangeSens = document.getElementById('range-sens') as HTMLInputElement;
    rangeSens.addEventListener('input', () => {
      callbacks.onSensitivityChange(Number(rangeSens.value) / 100);
    });

    document.addEventListener('pointerlockchange', () => {
      if (!this.isReady) return;
      const locked = Boolean(document.pointerLockElement);
      this.setPlayingOverlayVisible(locked);
      if (!locked) {
        this.btnEnter.textContent = 'Resume';
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        this.showPerfHud = !this.showPerfHud;
        this.perfHudEl.classList.toggle('hidden', !this.showPerfHud);
      }
    });
  }

  public setLoadingProgress(percent: number, message: string): void {
    this.loadingBar.style.width = `${Math.max(4, Math.min(100, percent)).toFixed(0)}%`;
    this.loadingStatus.textContent = message;
  }

  public markReadyToEnter(): void {
    this.isReady = true;
    this.setLoadingProgress(100, 'Ready');
    this.loadingSection.classList.add('hidden');
    this.enterSection.classList.remove('hidden');
  }

  public setPlayingOverlayVisible(playing: boolean): void {
    this.modalOverlay.classList.toggle('hidden', playing);
    this.crosshairEl.classList.toggle('hidden', !playing);
    this.hudCornerEl.classList.toggle('hidden', !playing);
    this.hudClockWrapEl.classList.toggle('hidden', !playing);
  }

  public setCrosshairState(state: CrosshairState): void {
    this.crosshairEl.classList.toggle('active', state === 'active');
    this.crosshairEl.classList.toggle('cooking', state === 'cooking');
  }

  public setContextPrompt(text: string | null): void {
    if (!text) {
      this.contextPromptEl.classList.add('hidden');
    } else {
      this.contextPromptEl.textContent = text;
      this.contextPromptEl.classList.remove('hidden');
    }
  }

  public updateClockAndPerf(
    dt: number,
    statsText?: string,
  ): { hitMidnightJustNow: boolean } {
    const prevMin = Math.floor((300 - Math.min(300, this.elapsedSalubongSeconds)) / 60);
    const wasBeforeMidnight = this.elapsedSalubongSeconds < 300;
    this.elapsedSalubongSeconds += dt;
    const hitMidnightJustNow = wasBeforeMidnight && this.elapsedSalubongSeconds >= 300;

    // Advance from 11:55 PM toward 12:00 AM Salubong 2027
    if (this.elapsedSalubongSeconds < 300) {
      const minsPast55 = Math.floor(this.elapsedSalubongSeconds / 60);
      const minute = 55 + minsPast55;
      if (prevMin !== Math.floor((300 - this.elapsedSalubongSeconds) / 60)) {
        this.clockEl.textContent = `11:${minute.toString().padStart(2, '0')} PM`;
      }
    } else {
      const postMidnightMins = Math.floor((this.elapsedSalubongSeconds - 300) / 60) % 60;
      this.clockEl.textContent = `12:${postMidnightMins.toString().padStart(2, '0')} AM · 2027`;
      this.hudClockWrapEl.classList.add('midnight');
    }

    if (this.showPerfHud && statsText) {
      this.perfHudEl.textContent = statsText;
    }

    return { hitMidnightJustNow };
  }
}
