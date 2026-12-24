import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Minus, Plus, Timer, Trophy, X } from 'lucide-react';
import { Awards, GameRound, POINTS, hasAward, resultLine, teamScores, toggleAward } from '../utils/mistakeGame';

const SECONDS = 60;
const light = 'inline-flex items-center justify-center gap-2 rounded-xl bg-white text-emerald-900 font-bold px-5 py-3 hover:bg-emerald-50 cursor-pointer disabled:opacity-40 disabled:cursor-default';
const ghost = 'inline-flex items-center justify-center gap-2 rounded-xl border border-white/40 text-white font-bold px-5 py-3 hover:bg-white/10 cursor-pointer disabled:opacity-40 disabled:cursor-default';

/** The projector screen for "Beat the Mistake". It never shows a student's name or paper. */
export const MistakeGame: React.FC<{ rounds: GameRound[]; onClose: () => void }> = ({ rounds, onClose }) => {
  const [names, setNames] = useState(['Team 1', 'Team 2']);
  const [round, setRound] = useState(-1); // -1 is the start, rounds.length is the final score
  const [awards, setAwards] = useState<Awards>(new Set());
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
  const [tried, setTried] = useState<ReadonlySet<number>>(new Set());
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [left, setLeft] = useState(SECONDS);
  const screen = useRef<HTMLDivElement>(null);

  // The page behind must not scroll, and the keyboard starts inside the game.
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    screen.current?.focus();
    return () => {
      document.body.style.overflow = before;
    };
  }, []);

  useEffect(() => {
    if (endsAt === null) return;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setLeft(seconds);
      if (seconds === 0) setEndsAt(null);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [endsAt]);

  const go = (to: number) => {
    setRound(to);
    setTried(new Set());
    setEndsAt(null);
    setLeft(SECONDS);
    screen.current?.scrollTo(0, 0);
  };
  const reveal = () => {
    setShown((prev) => new Set(prev).add(round));
    setEndsAt(null);
  };

  const teams = names.map((n, i) => n.trim() || `Team ${i + 1}`);
  const scores = teamScores(awards, teams.length);
  const current = rounds[round];
  const answerShown = shown.has(round);
  const pick = (line: number) => (current.wrongLine === line ? reveal() : setTried((prev) => new Set(prev).add(line)));

  return (
    <div ref={screen} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Beat the Mistake" className="fixed inset-0 z-50 overflow-y-auto bg-emerald-950 text-white outline-none no-print">
      <div className="min-h-full max-w-6xl mx-auto px-4 sm:px-8 py-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <p className="font-bold text-emerald-100">{current ? `Round ${round + 1} of ${rounds.length}` : 'Beat the Mistake'}</p>
          <div className="flex items-center gap-2">
            {current && !answerShown && (
              <button type="button" onClick={() => setEndsAt(endsAt ? null : Date.now() + (left || SECONDS) * 1000)} className={`${ghost} tabular-nums`} aria-label={endsAt ? 'Pause the timer' : 'Start the timer'}>
                <Timer className="w-5 h-5" aria-hidden /> {left === 0 ? 'Time’s up' : endsAt || left < SECONDS ? `${left} s` : 'Start 60 s'}
              </button>
            )}
            <button type="button" onClick={onClose} aria-label="Close the game" className="p-3 rounded-xl hover:bg-white/10 cursor-pointer">
              <X className="w-6 h-6" aria-hidden />
            </button>
          </div>
        </div>

        {round === -1 && (
          <div className="flex-1 flex flex-col justify-center gap-8 max-w-3xl">
            <div>
              <h1 className="text-5xl sm:text-7xl font-extrabold tracking-tight">Beat the Mistake</h1>
              <p className="mt-4 text-xl sm:text-2xl text-emerald-50">Each solution may have one wrong line. Find it, fix it, then explain it. Every step is worth 1 point.</p>
              <p className="mt-2 text-lg text-emerald-100">Careful: one of them could be completely right.</p>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              {names.map((name, i) => (
                <label key={i} className="block">
                  <span className="sr-only">Name of team {i + 1}</span>
                  <input
                    value={name}
                    maxLength={20}
                    onChange={(e) => setNames(names.map((n, j) => (j === i ? e.target.value : n)))}
                    className="w-full rounded-xl bg-white/10 border border-white/40 px-4 py-3 text-xl font-bold text-white"
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => go(0)} className={`${light} text-xl px-8 py-4`}>
                Start the game <ArrowRight className="w-5 h-5" aria-hidden />
              </button>
              <button type="button" onClick={() => setNames([...names, `Team ${names.length + 1}`])} disabled={names.length >= 4} className={ghost}>
                <Plus className="w-5 h-5" aria-hidden /> Add a team
              </button>
              <button type="button" onClick={() => setNames(names.slice(0, -1))} disabled={names.length <= 2} className={ghost}>
                <Minus className="w-5 h-5" aria-hidden /> Remove a team
              </button>
            </div>
          </div>
        )}

        {current && (
          <>
            <div className="flex-1 space-y-4">
              <h1 className="text-2xl sm:text-3xl font-bold leading-snug">{current.problem}</h1>
              <ol className="space-y-2">
                {current.lines.map((line, i) => {
                  const wrong = answerShown && current.wrongLine === i + 1;
                  const right = tried.has(i + 1) && !answerShown;
                  return (
                    <li key={i}>
                      <button
                        type="button"
                        onClick={() => pick(i + 1)}
                        disabled={answerShown || right}
                        className={`w-full text-left rounded-xl px-4 py-2 text-2xl sm:text-3xl font-semibold flex items-baseline gap-4 border-2 ${
                          wrong ? 'bg-rose-100 text-rose-950 border-rose-300' : 'border-transparent bg-white/10 enabled:hover:border-white/60 enabled:cursor-pointer'
                        }`}
                      >
                        <span className="text-lg opacity-70 tabular-nums">{i + 1}</span>
                        <span className="flex-1 min-w-0 break-words">{line}</span>
                        {right && <span className="text-base sm:text-lg text-amber-200 shrink-0">Not this line</span>}
                        {wrong && <span className="text-base sm:text-lg font-bold shrink-0">Wrong line</span>}
                      </button>
                    </li>
                  );
                })}
              </ol>

              <div aria-live="polite">
                {answerShown ? (
                  <div className="rounded-2xl bg-white text-slate-900 px-5 py-4">
                    <p className="flex items-center gap-2 font-bold text-emerald-700">
                      <Check className="w-5 h-5" aria-hidden /> {current.wrongLine ? `Line ${current.wrongLine} should be` : 'No mistake here'}
                    </p>
                    {current.correctLine && <p className="mt-1 text-2xl sm:text-3xl font-extrabold">{current.correctLine}</p>}
                    <p className="mt-1 text-lg sm:text-xl">{current.why}</p>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" className={ghost} disabled={tried.has(0)} onClick={() => pick(0)}>
                      {tried.has(0) ? 'There is a mistake' : 'Every line is right'}
                    </button>
                    <button type="button" className={ghost} onClick={reveal}>
                      Show the answer
                    </button>
                    <span className="text-emerald-100">Tap the line a team chooses.</span>
                  </div>
                )}
              </div>
            </div>

            {/* Scores stay in view while the answer is shown. */}
            <div className="sm:sticky sm:bottom-0 -mb-5 bg-emerald-950 py-4 flex flex-col lg:flex-row gap-3">
            <div className={`flex-1 grid gap-3 grid-cols-1 sm:grid-cols-2 ${['', '', '', 'lg:grid-cols-3', 'lg:grid-cols-4'][teams.length] || ''}`}>
              {teams.map((team, t) => (
                <div key={t} role="group" aria-label={`${team}, ${scores[t]} points`} className="rounded-2xl bg-white/10 px-4 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <b className="text-lg truncate">{team}</b>
                    <span className="text-3xl font-extrabold tabular-nums">{scores[t]}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {POINTS.map((point, p) => {
                      const on = hasAward(awards, round, t, p);
                      return (
                        <button
                          key={point}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setAwards((prev) => toggleAward(prev, round, t, p))}
                          className={`rounded-lg px-1 py-2.5 text-xs font-bold cursor-pointer ${on ? 'bg-amber-300 text-amber-950' : 'bg-white/10 hover:bg-white/20'}`}
                        >
                          {point}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex lg:flex-col-reverse justify-between lg:justify-center gap-3 shrink-0">
              <button type="button" className={ghost} disabled={round === 0} onClick={() => go(round - 1)}>
                <ArrowLeft className="w-5 h-5" aria-hidden /> Back
              </button>
              <button type="button" className={light} onClick={() => go(round + 1)}>
                {round + 1 < rounds.length ? 'Next round' : 'Final score'} <ArrowRight className="w-5 h-5" aria-hidden />
              </button>
            </div>
            </div>
          </>
        )}

        {round >= rounds.length && (
          <div className="flex-1 flex flex-col justify-center gap-8">
            <div>
              <Trophy className="w-14 h-14 text-amber-300" aria-hidden />
              <h1 className="mt-4 text-4xl sm:text-6xl font-extrabold tracking-tight">{resultLine(teams, scores)}</h1>
            </div>
            <ul className="space-y-3 max-w-3xl">
              {teams.map((team, t) => (
                <li key={t} className="flex items-baseline justify-between gap-4 text-2xl sm:text-3xl border-b border-white/20 pb-3">
                  <span className="truncate">{team}</span>
                  <b className="tabular-nums">{scores[t]}</b>
                </li>
              ))}
            </ul>
            <p className="text-xl text-emerald-50">Now try it on your own: 3 questions on paper.</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" className={light} onClick={onClose}>
                Finish
              </button>
              <button type="button" className={ghost} onClick={() => go(rounds.length - 1)}>
                <ArrowLeft className="w-5 h-5" aria-hidden /> Back
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
