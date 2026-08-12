export type GlassesHudState = 'table' | 'carried' | 'worn';
export type SafetyHudLevel = 'clear' | 'warning' | 'injured' | 'severe';

export type HudState = {
  localClock: string;
  countdownLabel: string;
  countdownValue: string;
  phaseName: string;
  obscuration: number;
  eventProgress: number;
  glasses: GlassesHudState;
  interaction: string;
  safetyMessage: string;
  safetyLevel: SafetyHudLevel;
  started: boolean;
  pointerLocked: boolean;
  totality: boolean;
  muted: boolean;
};

export class Hud {
  private readonly localClock = this.getElement('#local-clock');
  private readonly countdownLabel = this.getElement('#countdown-label');
  private readonly countdownValue = this.getElement('#countdown-value');
  private readonly phaseName = this.getElement('#phase-name');
  private readonly coverageValue = this.getElement('#coverage-value');
  private readonly coverageFill = this.getElement('#coverage-fill');
  private readonly phaseProgress = this.getElement('#phase-progress');
  private readonly interactionPrompt = this.getElement('#interaction-prompt');
  private readonly interactionText = this.getElement('#interaction-text');
  private readonly safetyAlert = this.getElement('#safety-alert');
  private readonly safetyText = this.getElement('#safety-text');
  private readonly glassesStatus = this.getElement('#glasses-status');
  private readonly glassesState = this.getElement('#glasses-state');
  private readonly entryCard = this.getElement('#entry-card');
  private readonly pauseHint = this.getElement('#pause-hint');
  private readonly totalityCallout = this.getElement('#totality-callout');
  private readonly audioToggle = this.getButton('#audio-toggle');

  update(state: HudState): void {
    this.localClock.textContent = state.localClock;
    this.countdownLabel.textContent = state.countdownLabel;
    this.countdownValue.textContent = state.countdownValue;
    this.phaseName.textContent = state.phaseName;
    this.coverageValue.textContent = `${(state.obscuration * 100).toFixed(state.obscuration > 0.99 ? 3 : 1)}%`;
    this.coverageFill.style.transform = `scaleX(${state.obscuration.toFixed(5)})`;
    this.phaseProgress.style.transform = `scaleX(${Math.max(0, Math.min(1, state.eventProgress)).toFixed(5)})`;

    this.interactionText.textContent = state.interaction;
    this.interactionPrompt.classList.toggle('visible', state.interaction.length > 0);

    this.safetyText.textContent = state.safetyMessage;
    this.safetyAlert.classList.toggle('visible', state.safetyMessage.length > 0);
    this.safetyAlert.dataset.level = state.safetyLevel;

    const glassesLabels: Record<GlassesHudState, string> = {
      table: 'On picnic table',
      carried: 'Ready at your side',
      worn: 'Solar filter raised',
    };
    this.glassesState.textContent = glassesLabels[state.glasses];
    this.glassesStatus.dataset.state = state.glasses;

    this.entryCard.classList.toggle('hidden', state.started);
    this.pauseHint.classList.toggle('visible', state.started && !state.pointerLocked);
    this.totalityCallout.classList.toggle('visible', state.totality);
    this.audioToggle.classList.toggle('muted', state.muted);
    this.audioToggle.setAttribute('aria-pressed', String(state.muted));
    this.audioToggle.setAttribute('aria-label', state.muted ? 'Unmute ambience' : 'Mute ambience');
  }

  onAudioToggle(handler: () => void): void {
    this.audioToggle.addEventListener('click', handler);
  }

  flashPickup(): void {
    this.glassesStatus.animate(
      [
        { transform: 'translateY(0) scale(1)' },
        { transform: 'translateY(-4px) scale(1.035)', filter: 'brightness(1.35)' },
        { transform: 'translateY(0) scale(1)' },
      ],
      { duration: 430, easing: 'cubic-bezier(.2,.9,.2,1)' },
    );
  }

  flashContact(): void {
    this.countdownValue.animate(
      [
        { transform: 'scale(1)', textShadow: '0 0 0 rgba(255,205,108,0)' },
        { transform: 'scale(1.08)', textShadow: '0 0 24px rgba(255,205,108,.85)' },
        { transform: 'scale(1)', textShadow: '0 0 0 rgba(255,205,108,0)' },
      ],
      { duration: 780, easing: 'ease-out' },
    );
  }

  private getElement(selector: string): HTMLElement {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing HUD element: ${selector}`);
    return element;
  }

  private getButton(selector: string): HTMLButtonElement {
    const element = document.querySelector<HTMLButtonElement>(selector);
    if (!element) throw new Error(`Missing HUD button: ${selector}`);
    return element;
  }
}
