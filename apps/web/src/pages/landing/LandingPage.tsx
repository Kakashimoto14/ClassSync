import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { ClassSyncLogo } from '../../components/brand/ClassSyncLogo';
import { FeatureBento } from './FeatureBento';
import { LandingIcon } from './LandingIcon';
import { RolePreview } from './RolePreview';
import './landing.css';

const sections = [
  { id: 'overview', label: 'Overview' },
  { id: 'roles', label: 'Roles' },
  { id: 'how-it-works', label: 'How it works' },
] as const;

const steps = [
  {
    title: 'Sign in or register',
    text: 'Students create an account and verify their student record. Teachers activate an invitation.',
  },
  {
    title: 'View your role workspace',
    text: 'ClassSync opens the Administrator, Teacher or Student workspace linked to your verified account.',
  },
  {
    title: 'Stay synced',
    text: 'An open published timetable checks for changes about every 30 seconds.',
  },
];

const questions = [
  {
    question: 'I am a student. How do I start?',
    answer:
      'Choose Create your account, verify your email, then enter your student number and the six-digit code sent to you. If you cannot reach that email, visit the Office of the Registrar.',
  },
  {
    question: 'How do faculty members get access?',
    answer:
      'Sign in with the account the university provided for your invitation, then enter your private invitation code to activate Teacher access.',
  },
  {
    question: 'Can anyone register as an administrator?',
    answer:
      'No. Administrator access is granted by the college. Sign in with your assigned account and ClassSync opens the Administrator workspace.',
  },
  {
    question: 'How do I install ClassSync on my device?',
    answer:
      'In Chrome or Edge, open the browser menu and choose Install app. On iPhone or iPad, open Share in Safari and choose Add to Home Screen. You still need a connection to see schedules.',
  },
];

const MOTION_KEY = 'classsync.landing-motion';
const REDUCED = '(prefers-reduced-motion: reduce)';

function useMediaQuery(query: string) {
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

function Contours() {
  return (
    <svg
      className="lp-contours"
      viewBox="0 0 1200 600"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" stroke="currentColor">
        <path d="M-40 120C160 40 330 190 540 130S900 20 1240 120" />
        <path d="M-40 190C180 110 340 260 560 200S920 90 1240 190" />
        <path d="M-40 270C190 190 360 340 580 280S940 170 1240 270" />
        <path d="M-40 360C200 290 380 430 600 370S960 260 1240 360" />
        <path d="M-40 460C220 390 400 520 620 465S980 360 1240 450" />
        <path d="M-40 560C230 490 420 610 640 555S1000 450 1240 540" />
        <path d="M200 -20V620M400 -20V620M600 -20V620M800 -20V620M1000 -20V620" />
      </g>
    </svg>
  );
}

export function LandingPage() {
  const root = useRef<HTMLDivElement>(null);
  const spotlight = useRef<HTMLSpanElement>(null);
  const frame = useRef(0);
  const reduced = useMediaQuery(REDUCED);
  const finePointer = useMediaQuery('(pointer: fine)');
  const [paused, setPaused] = useState(storedPause);
  const [current, setCurrent] = useState<string>('overview');
  const still = paused || reduced;

  // A shared link such as /#how-it-works arrives before this lazy page exists.
  useEffect(() => {
    const target = window.location.hash.slice(1);
    if (target) document.getElementById(target)?.scrollIntoView?.();
  }, []);

  useEffect(() => {
    if (!('IntersectionObserver' in window) || !root.current) return;
    const spy = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setCurrent(entry.target.id);
      },
      // A band in the upper third, so a short section still becomes current at the top.
      { rootMargin: '-25% 0px -65% 0px' },
    );
    for (const { id } of sections) {
      const node = document.getElementById(id);
      if (node) spy.observe(node);
    }
    return () => spy.disconnect();
  }, []);

  // Content is visible by default; only blocks still below the fold wait to be revealed.
  useEffect(() => {
    if (reduced || !('IntersectionObserver' in window) || !root.current) return;
    const waiting = [...root.current.querySelectorAll('[data-reveal]')].filter(
      (node) => node.getBoundingClientRect().top > window.innerHeight,
    );
    const show = (node: Element) => node.setAttribute('data-reveal', 'shown');
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        show(entry.target);
        observer.unobserve(entry.target);
      }
    });
    for (const node of waiting) {
      node.setAttribute('data-reveal', 'pending');
      observer.observe(node);
    }
    return () => {
      observer.disconnect();
      waiting.forEach(show);
    };
  }, [reduced]);

  useEffect(() => () => window.cancelAnimationFrame(frame.current), []);

  function follow(event: PointerEvent<HTMLElement>) {
    if (still || !finePointer || !spotlight.current) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    window.cancelAnimationFrame(frame.current);
    frame.current = window.requestAnimationFrame(() => {
      if (!spotlight.current) return;
      spotlight.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      spotlight.current.style.opacity = '1';
    });
  }

  function toggleMotion() {
    const next = !paused;
    setPaused(next);
    if (next && spotlight.current) spotlight.current.style.opacity = '0';
    try {
      localStorage.setItem(MOTION_KEY, next ? 'paused' : 'running');
    } catch {
      // The choice still applies for this visit.
    }
  }

  return (
    <div className="lp" ref={root} data-motion={still ? 'paused' : 'running'}>
      <a className="skip-link" href="#lp-main">
        Skip to content
      </a>
      <header className="lp-nav">
        <div className="lp-nav__inner">
          <a className="lp-brand" href="#overview" aria-label="ClassSync overview">
            <ClassSyncLogo size="small" decorative />
          </a>
          <nav className="lp-nav__links" aria-label="Page sections">
            {sections.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                aria-current={current === section.id ? 'location' : undefined}
              >
                {section.label}
              </a>
            ))}
          </nav>
          <div className="lp-nav__actions">
            <Link className="lp-link" to="/auth/login">
              Sign in
            </Link>
            <Link className="lp-btn lp-btn--primary" to="/auth/login">
              Open Workspace →
            </Link>
          </div>
        </div>
      </header>

      <main id="lp-main" tabIndex={-1}>
        <section
          id="overview"
          className="lp-hero"
          aria-labelledby="lp-title"
          tabIndex={-1}
          onPointerMove={follow}
        >
          <div className="lp-ambient" aria-hidden="true">
            <span className="lp-glow lp-glow--rouge" />
            <span className="lp-glow lp-glow--blush" />
            <Contours />
            <span className="lp-beam" />
            <span className="lp-spotlight" ref={spotlight} />
          </div>

          <div className="lp-motion">
            {reduced ? (
              <p>Motion off · system setting</p>
            ) : (
              <button type="button" aria-pressed={paused} onClick={toggleMotion}>
                <LandingIcon name={paused ? 'play' : 'pause'} />
                Pause motion
              </button>
            )}
          </div>

          <div className="lp-hero__copy">
            <p className="lp-eyebrow">Colegio de Montalban · Class scheduling</p>
            <h1 id="lp-title">
              Zero schedule clashes. <em>Clearer campus days.</em>
            </h1>
            <p className="lp-lead">
              ClassSync is Colegio de Montalban’s home for timetables, rooms and schedule changes.
            </p>
            <div className="lp-actions">
              <Link className="lp-btn lp-btn--primary lp-btn--large" to="/auth/login">
                Sign in to ClassSync →
              </Link>
              <a className="lp-btn lp-btn--ghost lp-btn--large" href="#roles">
                Try interactive preview ↓
              </a>
            </div>
            <p className="lp-register">
              New student? <Link to="/auth/signup">Create your account</Link>
            </p>
          </div>

          <div className="lp-badges" aria-hidden="true">
            <span className="lp-badge lp-badge--one">
              <LandingIcon name="check" /> SCI-218 • Conflict resolved
            </span>
            <span className="lp-badge lp-badge--two">PWA • Installable</span>
          </div>
        </section>

        <section id="roles" className="lp-preview" aria-labelledby="lp-roles" tabIndex={-1}>
          <h2 id="lp-roles" className="lp-visually-hidden">
            Explore what each role can do
          </h2>
          <RolePreview />
          <p className="lp-footnote">
            Interactive sample workspace — sign in with your institutional account for live Colegio de
            Montalban schedules.
          </p>
        </section>

        <section className="lp-section" aria-labelledby="lp-features">
          <h2 id="lp-features" data-reveal="">
            Give campus scheduling <em>breathing room</em>
          </h2>
          <FeatureBento />
        </section>

        <section
          id="how-it-works"
          className="lp-section"
          aria-labelledby="lp-how"
          tabIndex={-1}
        >
          <h2 id="lp-how" data-reveal="">
            How it works
          </h2>
          <ol className="lp-steps">
            {steps.map((step, index) => (
              <li key={step.title} data-reveal="">
                <span className="lp-steps__number" aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="lp-section lp-faq" aria-labelledby="lp-faq">
          <h2 id="lp-faq" data-reveal="">
            Quick-start questions
          </h2>
          {questions.map((item) => (
            <details key={item.question}>
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </section>

        <section className="lp-section" aria-labelledby="lp-closing">
          <div className="lp-closing" data-reveal="">
            <Contours />
            <h2 id="lp-closing">
              Your campus week, <em>already in order.</em>
            </h2>
            <p>Sign in to see the workspace made for your role.</p>
            <Link className="lp-btn lp-btn--primary lp-btn--large" to="/auth/login">
              Open your workspace →
            </Link>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <p>ClassSync · Colegio de Montalban</p>
        <p>Need help signing in? Visit the Office of the Registrar.</p>
      </footer>
    </div>
  );
}
