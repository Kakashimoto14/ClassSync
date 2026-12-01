import { createContext, useContext, useEffect, useState } from 'react';
import type { Transition } from 'motion/react';

/** True when the visitor paused motion or asked their system to reduce it. */
export const StillContext = createContext(false);

export const useStill = () => useContext(StillContext);

const spring: Transition = { type: 'spring', stiffness: 380, damping: 32, mass: 0.9 };
const instant: Transition = { duration: 0 };

export function useSpringy(): Transition {
  return useStill() ? instant : spring;
}

/** A counter that advances on a timer, and holds its place while motion is stopped. */
export function useCycle(length: number, milliseconds: number) {
  const still = useStill();
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (still) return;
    const timer = window.setInterval(() => setIndex((value) => (value + 1) % length), milliseconds);
    return () => window.clearInterval(timer);
  }, [still, length, milliseconds]);
  return index;
}
