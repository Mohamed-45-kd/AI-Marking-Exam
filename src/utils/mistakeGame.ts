/** One round of "Beat the Mistake", as /api/plan-game returns it. */
export interface GameRound {
  problem: string;
  lines: string[];
  /** The line with the mistake, counted from 1, or 0 when every line is right. */
  wrongLine: number;
  correctLine: string;
  why: string;
}

/** What a team can earn in each round, one point each. */
export const POINTS = ['Found', 'Fixed', 'Explained'] as const;

/** Points given so far, as "round-team-point" keys, so a tap can always be undone. */
export type Awards = ReadonlySet<string>;

export const toggleAward = (awards: Awards, round: number, team: number, point: number): Awards => {
  const next = new Set(awards);
  const key = `${round}-${team}-${point}`;
  if (!next.delete(key)) next.add(key);
  return next;
};
export const hasAward = (awards: Awards, round: number, team: number, point: number) => awards.has(`${round}-${team}-${point}`);

export const teamScores = (awards: Awards, teams: number): number[] =>
  Array.from({ length: teams }, (_, team) => [...awards].filter((key) => key.split('-')[1] === String(team)).length);

/** "Team 1 wins", or a shared win when teams are level. */
export function resultLine(names: string[], scores: number[]): string {
  const best = Math.max(...scores);
  if (best <= 0) return 'Good game, everyone';
  const winners = names.filter((_, i) => scores[i] === best);
  if (winners.length === 1) return `${winners[0]} wins`;
  if (winners.length === names.length) return 'Everyone wins: it’s a draw';
  return `${winners.slice(0, -1).join(', ')} and ${winners[winners.length - 1]} win together`;
}
