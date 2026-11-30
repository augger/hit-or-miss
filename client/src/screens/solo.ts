/** Solo mode: setup → questions → results. All rules come from shared/scoring. */
import { TIMING } from '../../../shared/config';
import { scoreAnswer, tierFor } from '../../../shared/scoring';
import type { AnswerOutcome, GameSettings, Question } from '../../../shared/types';
import { CharacterCard } from '../character/card';
import { loadSoloQuestions } from '../questions';
import { show, type Screen } from '../router';
import { store } from '../storage';
import { $, floatText } from '../ui';
import { GameView } from './gameView';
import { hooks } from './hooks';
import { sfx } from '../audio';
import { track } from '../track';
import { countHit } from '../hits';
import { openShare } from '../share';
import { DEFAULT_SETTINGS, settingsForm } from './settingsForm';

let lastSettings: GameSettings = { ...DEFAULT_SETTINGS };

export function soloSetupScreen(app: HTMLElement) {
  app.className = 'setup';
  app.innerHTML = `
    <h2 class="screen-title">SOLO SESSION</h2>
    <p class="sub">Beat your high score. Get as high as you can.</p>
    <div class="panel form-slot"></div>
    <div class="menu">
      <button class="btn big green start-btn">SPARK IT UP</button>
      <button class="btn back-btn">BACK</button>
    </div>`;
  const form = settingsForm(lastSettings, (s) => (lastSettings = s));
  $('.form-slot', app).appendChild(form.el);
  $('.start-btn', app).addEventListener('click', () => show(soloGameScreen(lastSettings)));
  $('.back-btn', app).addEventListener('click', () => hooks.home());
}

interface SoloState {
  index: number;
  score: number;
  streak: number;
  bestStreak: number;
  meter: number;
  peakMeter: number;
  correct: number;
}

export function soloGameScreen(settings: GameSettings): Screen {
  return (app) => {
    const look = store.look();
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(fn, ms));
    let questions: Question[] = [];
    let answered = false;
    const st: SoloState = { index: 0, score: 0, streak: 0, bestStreak: 0, meter: 0, peakMeter: 0, correct: 0 };

    const view = new GameView(app, {
      look,
      meter: 0,
      onAnswer: (choice) => resolve(choice),
      onTimeout: () => resolve(null),
      onTick: () => sfx.play('tick'),
      onExit: () => hooks.home(),
    });
    view.setHud({ index: 0, total: settings.count, score: 0, streak: 0 });
    view.clearQuestion('<span class="loading">Rolling up questions…</span>');

    loadSoloQuestions(settings).then(({ questions: qs }) => {
      questions = qs;
      track('solo_start', { category: settings.category, difficulty: settings.difficulty });
      // Dev-only hook so automated tests can find the right answers.
      if (import.meta.env.DEV) (window as unknown as { __solo: unknown }).__solo = { questions, st };
      getReady(3);
    });

    function getReady(n: number) {
      if (n === 0) {
        sfx.play('go');
        return ask();
      }
      view.clearQuestion(`<span class="countdown">${n}</span>`);
      later(() => getReady(n - 1), TIMING.GET_READY_MS / 3);
    }

    function ask() {
      const q = questions[st.index];
      answered = false;
      view.setHud({ index: st.index, total: questions.length, score: st.score, streak: st.streak });
      const ms = TIMING.QUESTION_SECONDS * 1000;
      view.showQuestion(q, ms, ms);
    }

    function resolve(choice: number | null) {
      if (answered) return;
      answered = true;
      const q = questions[st.index];
      const msLeft = view.msLeft();
      view.stopTimer();
      const outcome: AnswerOutcome = choice === null ? 'timeout' : choice === q.correctIndex ? 'correct' : 'wrong';
      const res = scoreAnswer(outcome, msLeft, st.streak, st.meter);

      st.score += res.points;
      st.streak = res.streak;
      st.bestStreak = Math.max(st.bestStreak, st.streak);
      st.meter = res.meterAfter;
      st.peakMeter = Math.max(st.peakMeter, st.meter);
      if (outcome === 'correct') st.correct++;

      view.revealAnswer(q.correctIndex, choice);
      view.setHud({ index: st.index, total: questions.length, score: st.score, streak: st.streak });

      sfx.play(outcome === 'correct' ? 'correct' : 'wrong');
      const ch = view.card.character;
      const stage = $('.stage', view.el);
      if (outcome === 'correct') {
        countHit(res.streakHit ? 2 : 1);
        if (res.streakHit) {
          ch.doubleHit(res.meterAfter);
          view.banner(`DOUBLE HIT! x${res.multiplier}`, 'var(--yellow)');
        } else {
          ch.hit(res.meterAfter);
          view.banner('NICE HIT!', 'var(--green)');
        }
        floatText(stage, `+${res.points}`);
      } else {
        ch.cough(res.meterAfter);
        view.banner(outcome === 'timeout' ? "TIME'S UP *COUGH*" : '*COUGH COUGH*', 'var(--red)');
      }

      later(() => {
        st.index++;
        if (st.index >= questions.length) show(soloFinalScreen(st, questions.length));
        else ask();
      }, TIMING.SOLO_REVEAL_MS);
    }

    return () => {
      timers.forEach(clearTimeout);
      view.destroy();
    };
  };
}

function soloFinalScreen(st: SoloState, total: number): Screen {
  return (app) => {
    track('solo_finish', { answers: total, correct: st.correct });
    const isBest = store.submitScore({ score: st.score, peakMeter: st.peakMeter, correct: st.correct, total, date: new Date().toISOString() });
    const best = store.best();
    const peak = tierFor(st.peakMeter);
    app.className = 'final';
    app.innerHTML = `
      <h2 class="screen-title">SESSION OVER</h2>
      ${isBest ? '<div class="badge pop">NEW HIGH SCORE!</div>' : ''}
      <div class="final-char"></div>
      <div class="panel stats">
        <div><span>Score</span><b>${st.score}</b></div>
        <div><span>Correct</span><b>${st.correct}/${total}</b></div>
        <div><span>Best streak</span><b>${st.bestStreak}</b></div>
        <div><span>Peak</span><b style="color:${peak.color}">${peak.name}</b></div>
        <div><span>High score</span><b>${best?.score ?? st.score}</b></div>
      </div>
      <div class="menu">
        <button class="btn big pink share-btn">SHARE MY RESULT</button>
        <button class="btn big green again-btn">ANOTHER ROUND</button>
        <button class="btn home-btn">HOME</button>
      </div>`;
    const card = new CharacterCard(store.look(), { size: 'big', meter: st.meter });
    $('.final-char', app).appendChild(card.el);
    $('.share-btn', app).addEventListener('click', () =>
      void openShare({ look: store.look(), peakMeter: st.peakMeter, score: st.score, correct: st.correct, total }),
    );
    $('.again-btn', app).addEventListener('click', () => show(soloSetupScreen));
    $('.home-btn', app).addEventListener('click', () => hooks.home());
    return () => card.destroy();
  };
}
