/** First-load age confirmation. Stored in localStorage once accepted. */
import { store } from '../storage';
import { $ } from '../ui';

export function ageGateScreen(onOk: () => void) {
  return (app: HTMLElement) => {
    app.className = 'age-gate';
    app.innerHTML = `
      <h1 class="logo"><span class="l1">HIT</span><span class="l2">or</span><span class="l3">MISS</span></h1>
      <div class="panel gate">
        <p class="gate-big">HOLD UP.</p>
        <p>This game is a cartoon about getting high. You must be <b>21+</b> (or of legal age where you live) to play.</p>
        <div class="menu">
          <button class="btn big green yes-btn">I'M OF LEGAL AGE</button>
          <button class="btn no-btn">NOPE</button>
        </div>
        <p class="gate-no" hidden>No worries. Come back when you're older. ✌</p>
      </div>`;
    $('.yes-btn', app).addEventListener('click', () => {
      store.setAgeOk();
      onOk();
    });
    $('.no-btn', app).addEventListener('click', () => {
      $('.gate-no', app).hidden = false;
      $('.menu', app).hidden = true;
    });
  };
}
