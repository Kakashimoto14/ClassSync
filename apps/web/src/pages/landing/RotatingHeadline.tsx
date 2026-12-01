import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useCycle, useSpringy, useStill } from './motion-kit';

// Each phrase names an overlap the timetable validator rejects. Do not add claims it cannot back.
// Two words each, so phones can give every phrase the same two lines.
const problems = [
  ['schedule', 'clashes'],
  ['double-booked', 'rooms'],
  ['double-booked', 'teachers'],
  ['overlapping', 'sections'],
] as const;
export const ROTATE_MS = 3200;

const phrase = ([first, second]: readonly [string, string]) => (
  <>
    <span>{first}</span> <span>{second}.</span>
  </>
);

export function RotatingHeadline() {
  const still = useStill();
  const spring = useSpringy();
  const index = useCycle(problems.length, ROTATE_MS);

  return (
    <h1 id="lp-title">
      {/* Screen readers get one complete sentence instead of a changing one. */}
      <span className="lp-visually-hidden">
        Zero schedule clashes, double-booked rooms, double-booked teachers or overlapping sections.
        Clearer campus days.
      </span>
      <span className="lp-title" aria-hidden="true">
        <span className="lp-title__zero">Zero</span>
        <span className="lp-rotator" aria-live="off">
          {/* Invisible copies reserve the tallest phrase, so nothing below it moves. */}
          {problems.map((problem) => (
            <span className="lp-rotator__space" key={problem.join(' ')}>
              {phrase(problem)}
            </span>
          ))}
          <AnimatePresence initial={false}>
            <m.span
              key={problems[index].join(' ')}
              className="lp-rotator__word"
              initial={still ? false : { y: '70%', opacity: 0, filter: 'blur(12px)' }}
              animate={{ y: '0%', opacity: 1, filter: 'blur(0px)' }}
              exit={{ y: '-70%', opacity: 0, filter: 'blur(12px)' }}
              transition={spring}
            >
              {phrase(problems[index])}
            </m.span>
          </AnimatePresence>
        </span>
        <em>Clearer campus days.</em>
      </span>
    </h1>
  );
}
