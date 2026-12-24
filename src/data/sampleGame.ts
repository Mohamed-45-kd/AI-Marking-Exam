import type { GameRound } from '../utils/mistakeGame';

/** A ready game about missing units, written and checked by hand, so anyone can try it before marking a paper. */
export const SAMPLE_GAME: GameRound[] = [
  {
    problem: 'Find the area of a triangle with base 10 m and height 4 m',
    lines: ['Area = 1/2 x base x height', 'Area = 1/2 x 10 x 4', 'Area = 20'],
    wrongLine: 3,
    correctLine: 'Area = 20 m²',
    why: 'An area needs square units. 20 on its own could mean anything.',
  },
  {
    problem: 'A room is 6 m long and 3 m wide. Tiles cost $5 for each square metre. Find the total cost.',
    lines: ['Area = 6 x 3 = 18 m', 'Cost = 18 x 5', 'Cost = $90'],
    wrongLine: 1,
    correctLine: 'Area = 6 x 3 = 18 m²',
    why: 'Metres measure length. Metres times metres gives square metres.',
  },
  {
    problem: 'Find the perimeter of a square with sides of 7 cm',
    lines: ['Perimeter = 4 x side', 'Perimeter = 4 x 7', 'Perimeter = 28 cm'],
    wrongLine: 0,
    correctLine: '',
    why: 'A perimeter is a length, so cm is right. Only areas need cm².',
  },
  {
    problem: 'A box is 5 cm long, 4 cm wide and 2 cm high. Find its volume.',
    lines: ['Volume = length x width x height', 'Volume = 5 x 4 x 2', 'Volume = 40 cm²'],
    wrongLine: 3,
    correctLine: 'Volume = 40 cm³',
    why: 'We multiplied three lengths, so the units are cubic centimetres.',
  },
];
