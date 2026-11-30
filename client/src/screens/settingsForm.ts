/** Category / difficulty / question-count picker (solo setup + host lobby). */
import { CATEGORIES, DIFFICULTIES, DIFFICULTY_INFO, SCORING } from '../../../shared/config';
import type { GameSettings } from '../../../shared/types';
import { $, $$ } from '../ui';

export function settingsForm(initial: GameSettings, onChange: (s: GameSettings) => void, editable = true) {
  const s = { ...initial };
  const el = document.createElement('div');
  el.className = 'settings';
  el.innerHTML = `
    <label class="field"><span>Category</span>
      <select class="sel-cat" ${editable ? '' : 'disabled'}>
        ${CATEGORIES.map((c) => `<option value="${c.id}">${c.name}</option>`).join('')}
      </select>
    </label>
    <div class="field"><span>Difficulty</span>
      <div class="seg seg-diff">${DIFFICULTIES.map((d) => `<button type="button" data-v="${d}" ${editable ? '' : 'disabled'}>${DIFFICULTY_INFO[d].label}</button>`).join('')}</div>
    </div>
    <div class="field"><span>Questions</span>
      <div class="seg seg-count">${SCORING.QUESTION_COUNTS.map((n) => `<button type="button" data-v="${n}" ${editable ? '' : 'disabled'}>${n}</button>`).join('')}</div>
    </div>`;

  const sel = $<HTMLSelectElement>('.sel-cat', el);
  const sync = () => {
    sel.value = String(s.category);
    $$('.seg-diff button', el).forEach((b) => b.classList.toggle('on', b.dataset.v === s.difficulty));
    $$('.seg-count button', el).forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === s.count));
  };
  sel.addEventListener('change', () => {
    s.category = Number(sel.value);
    onChange({ ...s });
  });
  $('.seg-diff', el).addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).closest<HTMLButtonElement>('button')?.dataset.v;
    if (!v) return;
    s.difficulty = v as GameSettings['difficulty'];
    sync();
    onChange({ ...s });
  });
  $('.seg-count', el).addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).closest<HTMLButtonElement>('button')?.dataset.v;
    if (!v) return;
    s.count = Number(v);
    sync();
    onChange({ ...s });
  });
  sync();

  return {
    el,
    /** Update from outside (e.g. host changed settings in multiplayer). */
    set(next: GameSettings) {
      Object.assign(s, next);
      sync();
    },
  };
}

export const DEFAULT_SETTINGS: GameSettings = { category: 0, difficulty: 'chill', count: 10 };
