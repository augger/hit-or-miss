/**
 * Daily Sesh: same 7 questions for everyone today, one shot, then see how
 * you stacked up. The server grades each answer as you lock it in.
 */
import { DAILY, dailyDay, dailyNumber, type DailyAnswerResult, type DailyQuestion, type DailySummary } from '../../../shared/daily';
import { TIMING } from '../../../shared/config';
import { tierFor } from '../../../shared/scoring';
import { CharacterCard } from '../character/card';
import { show, type Screen } from '../router';
import { store } from '../storage';
import { $, esc, floatText, toast } from '../ui';
import { GameView } from './gameView';
import { hooks } from './hooks';
import { sfx } from '../audio';
import { uid } from '../track';

interface DailyPayload {
  day: string;
  number: number;
  questions: DailyQuestion[];
  progress: { i: number; marks: boolean[]; score: number; streak: number; meter: number; peak: number } | null;
  summary: DailySummary;
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(data.error ?? `HTTP ${res.status}`), { status: res.status });
  return data;
}

/** Label + subtitle for the home button. */
export function dailyButtonInfo() {
  const day = dailyDay();
  const mine = store.daily(day);
  const streak = store.dailyStreak(day);
  return {
    label: `DAILY SESH #${dailyNumber(day)}`,
    sub: mine ? `Done: ${mine.correct}/${DAILY.COUNT} · see how you stacked up` : `Same 7 questions for everyone today${streak ? ` · 🔥 ${streak} day streak` : ''}`,
    done: !!mine,
  };
}

/** Entry point: loads today's sesh and routes to intro / resume / results. */
export function dailyScreen(app: HTMLElement) {
  app.className = 'setup daily';
  app.innerHTML = `<h2 class="screen-title">DAILY SESH</h2><p class="sub loading">Packing today's bowl…</p>`;
  let cancelled = false;
  getJson<DailyPayload>(`/api/daily?uid=${uid()}`)
    .then((d) => {
      if (cancelled) return;
      if (d.summary.me) return show(dailyResultsScreen(d.summary));
      if (d.progress && d.progress.i > 0) return show(dailyGameScreen(d, d.progress));
      show(dailyIntroScreen(d));
    })
    .catch(() => {
      if (cancelled) return;
      app.innerHTML = `<h2 class="screen-title">DAILY SESH</h2><p class="sub">Couldn't reach the server. Try again in a sec.</p>
        <div class="menu"><button class="btn big green retry-btn">TRY AGAIN</button><button class="btn back-btn">BACK</button></div>`;
      $('.retry-btn', app).addEventListener('click', () => show(dailyScreen));
      $('.back-btn', app).addEventListener('click', () => hooks.home());
    });
  return () => {
    cancelled = true;
  };
}

function dailyIntroScreen(d: DailyPayload): Screen {
  return (app) => {
    const streak = store.dailyStreak(d.day);
    const others = d.summary.players;
    app.className = 'setup daily';
    app.innerHTML = `
      <h2 class="screen-title">DAILY SESH <span class="num">#${d.number}</span></h2>
      <div class="panel daily-rules">
        <p>🌿 <b>7 questions</b>, same for everyone today</p>
        <p>📈 Starts easy, ends hard</p>
        <p>🎯 <b>One shot.</b> No do-overs</p>
        <p>🏆 Then see how you stacked up</p>
      </div>
      <p class="sub">${others ? `${others.toLocaleString()} ${others === 1 ? 'person has' : 'people have'} played today` : 'Be the first to play today'}${streak ? ` · 🔥 ${streak} day streak` : ''}</p>
      <div class="menu">
        <button class="btn big green start-btn">START THE SESH</button>
        <button class="btn back-btn">BACK</button>
      </div>`;
    $('.start-btn', app).addEventListener('click', () => show(dailyGameScreen(d, null)));
    $('.back-btn', app).addEventListener('click', () => hooks.home());
  };
}

function dailyGameScreen(d: DailyPayload, resume: DailyPayload['progress']): Screen {
  return (app) => {
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(fn, ms));
    const st = { i: resume?.i ?? 0, score: resume?.score ?? 0, streak: resume?.streak ?? 0, meter: resume?.meter ?? 0, peak: resume?.peak ?? 0, marks: [...(resume?.marks ?? [])] };
    let busy = false;
    const total = d.questions.length;

    const view = new GameView(app, {
      look: store.look(),
      meter: st.meter,
      onAnswer: (choice) => resolve(choice),
      onTimeout: () => resolve(null),
      onTick: () => sfx.play('tick'),
      onExit: () => hooks.home(),
      exitNote: "Your answers so far are locked in. Come back any time today to finish.",
    });
    app.classList.add('daily-game');
    view.setHud({ index: st.i, total, score: st.score, streak: st.streak });
    countdown(3);

    function countdown(n: number) {
      if (n === 0) {
        sfx.play('go');
        return ask();
      }
      view.clearQuestion(`<span class="countdown">${n}</span>`);
      later(() => countdown(n - 1), TIMING.GET_READY_MS / 3);
    }

    function ask() {
      busy = false;
      const q = d.questions[st.i];
      view.setHud({ index: st.i, total, score: st.score, streak: st.streak });
      const ms = TIMING.QUESTION_SECONDS * 1000;
      view.showQuestion({ category: `Daily #${d.number} · ${q.category}`, difficulty: q.difficulty, question: q.question, answers: q.answers }, ms, ms);
    }

    async function resolve(choice: number | null) {
      if (busy) return;
      busy = true;
      const msLeft = view.msLeft();
      view.stopTimer();
      view.lock(choice);
      let r: DailyAnswerResult & { summary?: DailySummary };
      try {
        r = await getJson(`/api/daily/answer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uid: uid(), day: d.day, i: st.i, choice: choice ?? -1, msLeft }),
        });
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 409 || status === 410) {
          toast((err as Error).message);
          return show(dailyScreen);
        }
        toast("Connection hiccup. Retrying…");
        busy = false;
        later(() => resolve(choice), 1500);
        return;
      }
      st.score = r.score;
      st.streak = r.outcome === 'correct' ? st.streak + 1 : 0;
      st.meter = r.meterAfter;
      st.peak = Math.max(st.peak, st.meter);
      st.marks.push(r.outcome === 'correct');
      view.revealAnswer(r.correctIndex, choice);
      view.setHud({ index: st.i, total, score: st.score, streak: st.streak });
      sfx.play(r.outcome === 'correct' ? 'correct' : 'wrong');
      const ch = view.card.character;
      const stage = $('.stage', view.el);
      if (r.outcome === 'correct') {
        if (r.streakHit) {
          ch.doubleHit(r.meterAfter);
          view.banner(`DOUBLE HIT! x${r.multiplier}`, 'var(--yellow)');
        } else {
          ch.hit(r.meterAfter);
          view.banner('NICE HIT!', 'var(--green)');
        }
        floatText(stage, `+${r.points}`);
      } else {
        ch.cough(r.meterAfter);
        view.banner(r.outcome === 'timeout' ? "TIME'S UP *COUGH*" : '*COUGH COUGH*', 'var(--red)');
      }
      later(() => {
        st.i++;
        if (r.done && r.summary) {
          const correct = st.marks.filter(Boolean).length;
          store.setDaily({ day: d.day, number: d.number, correct, score: st.score, peakMeter: st.peak, marks: st.marks });
          show(dailyResultsScreen(r.summary, true));
        } else ask();
      }, TIMING.SOLO_REVEAL_MS);
    }

    return () => {
      timers.forEach(clearTimeout);
      view.destroy();
    };
  };
}

/** Wordle-style share text. */
function shareText(s: DailySummary) {
  const me = s.me!;
  const grid = me.marks.map((ok) => (ok ? '🟩' : '🟥')).join('');
  const tier = tierFor(me.peakMeter).name;
  const beat = s.players > 1 || s.estimated ? `\nBeat ${me.beatPct}% of players` : '';
  return `Hit or Miss · Daily Sesh #${s.number} 🌿 ${me.correct}/${me.marks.length}\n${grid}\nPeaked: ${tier}${beat}`;
}

function dailyResultsScreen(initial: DailySummary, fresh = false): Screen {
  return (app) => {
    let s = initial;
    const me = s.me!;
    const day = dailyDay();
    const streak = store.dailyStreak(day);
    const peak = tierFor(me.peakMeter);
    const qs: DailyQuestion[] = [];
    app.className = 'final daily-results';

    const render = () => {
      const maxDist = Math.max(...s.dist, 1);
      const est = s.estimated ? `<span class="est" title="Not many people have played yet, so these numbers include an estimate based on question difficulty">EST.</span>` : '';
      app.innerHTML = `
        <h2 class="screen-title">DAILY SESH <span class="num">#${s.number}</span></h2>
        ${fresh ? '<div class="badge pop">SESH COMPLETE</div>' : ''}
        <div class="daily-top">
          <div class="final-char"></div>
          <div class="panel daily-score">
            <div class="marks">${me.marks.map((ok) => `<i class="${ok ? 'ok' : 'no'}"></i>`).join('')}</div>
            <div class="big-num">${me.correct}<small>/${me.marks.length}</small></div>
            <div class="row"><span>Score</span><b>${me.score.toLocaleString()}</b></div>
            <div class="row"><span>Peaked</span><b style="color:${peak.color}">${peak.name}</b></div>
            ${streak ? `<div class="row"><span>Streak</span><b>🔥 ${streak} day${streak === 1 ? '' : 's'}</b></div>` : ''}
          </div>
        </div>
        <div class="panel beat">
          <div class="beat-num">${me.beatPct}%</div>
          <div>of players you beat today ${est}</div>
          <p class="sub">${s.players ? `${s.players.toLocaleString()} ${s.players === 1 ? 'player' : 'players'} so far · avg ${s.avgCorrect}/7` : 'avg ' + s.avgCorrect + '/7'}${s.estimated ? ' · not many players yet, so this includes an estimate' : ''}</p>
        </div>
        <div class="panel dist">
          <h3>HOW EVERYONE DID ${est}</h3>
          ${s.dist.map((p, k) => `<div class="drow ${k === me.correct ? 'me' : ''}"><span>${k}</span><div class="dbar"><div style="width:${(p / maxDist) * 100}%"></div></div><b>${Math.round(p)}%</b></div>`).join('')}
        </div>
        <div class="panel qlist">
          <h3>EACH QUESTION ${est}</h3>
          ${s.questionPct.map((p, i) => `<div class="qrow"><i class="${me.marks[i] ? 'ok' : 'no'}"></i><span>${qs[i] ? esc(qs[i].question) : `Question ${i + 1}`}</span><b>${p}% got it</b></div>`).join('')}
        </div>
        <p class="next">Next Daily Sesh in <b class="clock">--:--:--</b></p>
        <div class="menu">
          <button class="btn big pink share-btn">SHARE MY SESH</button>
          <button class="btn big green solo-btn">KEEP PLAYING (SOLO)</button>
          <button class="btn home-btn">HOME</button>
        </div>`;
      const card = new CharacterCard(store.look(), { size: 'big', meter: me.peakMeter });
      $('.final-char', app).appendChild(card.el);
      cards.push(card);
      $('.share-btn', app).addEventListener('click', share);
      $('.solo-btn', app).addEventListener('click', () => hooks.solo());
      $('.home-btn', app).addEventListener('click', () => hooks.home());
      tickClock();
    };

    const cards: CharacterCard[] = [];
    const tickClock = () => {
      const el = app.querySelector('.clock');
      if (!el) return;
      const left = Math.max(0, s.nextResetAt - Date.now());
      const h = Math.floor(left / 3600_000);
      const m = Math.floor((left % 3600_000) / 60_000);
      const sec = Math.floor((left % 60_000) / 1000);
      el.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    };
    const share = async () => {
      sfx.play('tap');
      const text = shareText(s);
      const url = `${location.origin}/?ref=daily`;
      const native = typeof navigator.share === 'function';
      try {
        if (native) await navigator.share({ text: `${text}\n${url}` });
        else {
          await navigator.clipboard.writeText(`${text}\n${url}`);
          toast('Copied! Paste it in the group chat');
        }
        void fetch('/api/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'share', uid: uid(), method: native ? 'native_link' : 'copy' }), keepalive: true });
      } catch {
        /* cancelled */
      }
    };

    render();
    // Question text for the list (cheap: same endpoint), then keep numbers fresh.
    getJson<DailyPayload>(`/api/daily?uid=${uid()}`)
      .then((d) => {
        if (d.day !== s.day) return;
        qs.push(...d.questions);
        cards.splice(0).forEach((c) => c.destroy());
        render();
      })
      .catch(() => {});
    const clock = window.setInterval(tickClock, 1000);
    const refresh = window.setInterval(async () => {
      try {
        const next = await getJson<DailySummary>(`/api/daily/summary?day=${s.day}&uid=${uid()}`);
        if (next.me && (next.players !== s.players || next.me.beatPct !== s.me?.beatPct)) {
          s = next;
          cards.splice(0).forEach((c) => c.destroy());
          render();
        }
      } catch {
        /* keep what we have */
      }
    }, 30_000);
    return () => {
      clearInterval(clock);
      clearInterval(refresh);
      cards.forEach((c) => c.destroy());
    };
  };
}
