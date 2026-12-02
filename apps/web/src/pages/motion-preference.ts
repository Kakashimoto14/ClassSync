import { useEffect, useState } from 'react';

// One choice shared by the overview and the sign-in panel.
const MOTION_KEY = 'classsync.landing-motion';
const REDUCED = '(prefers-reduced-motion: reduce)';

export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, [query]);
  return matches;
}

function storedPause() {
  try {
    return localStorage.getItem(MOTION_KEY) === 'paused';
  } catch {
    return false;
  }
}

export function useMotionPreference() {
  const reduced = useMediaQuery(REDUCED);
  const [paused, setPaused] = useState(storedPause);
  function toggle() {
    const next = !paused;
    setPaused(next);
    // The whole app reads this one switch: the workspace stylesheet keys off it too.
    document.documentElement.dataset.motion = next ? 'paused' : 'running';
    try {
      localStorage.setItem(MOTION_KEY, next ? 'paused' : 'running');
    } catch {
      // The choice still applies for this visit.
    }
  }
  return { reduced, paused, still: paused || reduced, toggle };
}
