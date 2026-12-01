import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { LazyMotion, MotionConfig, domMax } from 'motion/react';
import * as m from 'motion/react-m';
import { Link } from 'react-router-dom';
import { ClassSyncLogo } from '../../components/brand/ClassSyncLogo';
import { prewarmApi } from '../../lib/prewarm';
import '../brand-type';
import { useMediaQuery, useMotionPreference } from '../motion-preference';
import { FeatureBento } from './FeatureBento';
import { LandingIcon } from './LandingIcon';
import { StillContext } from './motion-kit';
import { RolePreview } from './RolePreview';
import { RotatingHeadline } from './RotatingHeadline';
import { TimetableBackdrop } from './TimetableBackdrop';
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

// Steps rise a little but never fade: a fast scroll or a full-page capture must still show them.
const waiting = { y: 18 };
const arrived = { y: 0 };
const onceVisible = { once: true, amount: 0.25 } as const;

export function LandingPage() {
  const spotlight = useRef<HTMLSpanElement>(null);
  const frame = useRef(0);
  const finePointer = useMediaQuery('(pointer: fine)');
  const { reduced, paused, still, toggle } = useMotionPreference();
  const [current, setCurrent] = useState<string>('overview');
  // Without an observer nothing can trigger a reveal, so everything starts in its final state.
  const reveal = !still && 'IntersectionObserver' in window;

  // Wake the API in the background so it is already responsive when the visitor signs in.
  useEffect(prewarmApi, []);

  // A shared link such as /#how-it-works arrives before this lazy page exists.
  useEffect(() => {
    const target = window.location.hash.slice(1);
    if (target) document.getElementById(target)?.scrollIntoView?.();
  }, []);

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return;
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
    if (!paused && spotlight.current) spotlight.current.style.opacity = '0';
    toggle();
  }

  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion={still ? 'always' : 'user'}>
        <StillContext.Provider value={still}>
          <div className="lp" data-motion={still ? 'paused' : 'running'}>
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
                  <Link className="lp-btn lp-btn--outline" to="/auth/login">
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
                  <span className="lp-glow lp-glow--rose" />
                  <TimetableBackdrop />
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
                  <p className="lp-school">Colegio de Montalban</p>
                  <RotatingHeadline />
                  <p className="lp-lead">
                    ClassSync is Colegio de Montalban’s home for timetables, rooms and schedule
                    changes.
                  </p>
                  <div className="lp-actions">
                    <m.span className="lp-cta" whileTap={still ? undefined : { scale: 0.98 }}>
                      <Link className="lp-btn lp-btn--primary lp-btn--hero" to="/auth/login">
                        Sign in to ClassSync →
                      </Link>
                    </m.span>
                    <a className="lp-peek" href="#roles">
                      Try interactive preview ↓
                    </a>
                  </div>
                  <p className="lp-register">
                    New student? <Link to="/auth/signup">Create your account</Link>
                  </p>
                </div>

                <div className="lp-tickets" aria-hidden="true">
                  <span className="lp-ticket lp-ticket--one">
                    <LandingIcon name="check" /> SCI-218 • Conflict resolved
                  </span>
                  <span className="lp-ticket lp-ticket--two">PWA • Installable</span>
                </div>
              </section>

              <section id="roles" className="lp-preview" aria-labelledby="lp-roles" tabIndex={-1}>
                <h2 id="lp-roles" className="lp-visually-hidden">
                  Explore what each role can do
                </h2>
                <RolePreview />
                <p className="lp-footnote">
                  Interactive sample workspace — sign in with your institutional account for live
                  Colegio de Montalban schedules.
                </p>
              </section>

              <section className="lp-section" aria-labelledby="lp-features">
                <h2 id="lp-features">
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
                <h2 id="lp-how">How it works</h2>
                <div className="lp-journey">
                  {/* Joins the three steps in the order a person takes them. The faint track is
                      always drawn; only its brighter fill grows as the section arrives. */}
                  <span className="lp-journey__track" aria-hidden="true" />
                  <m.span
                    className="lp-journey__line"
                    aria-hidden="true"
                    initial={reveal ? { scaleX: 0 } : false}
                    {...(reveal
                      ? { whileInView: { scaleX: 1 }, viewport: onceVisible }
                      : { animate: { scaleX: 1 } })}
                    transition={
                      reveal ? { duration: 1.1, ease: [0.22, 1, 0.36, 1] } : { duration: 0 }
                    }
                  />
                  <ol className="lp-steps">
                    {steps.map((step, index) => (
                      <m.li
                        key={step.title}
                        initial={reveal ? waiting : false}
                        {...(reveal
                          ? { whileInView: arrived, viewport: onceVisible }
                          : { animate: arrived })}
                        transition={
                          reveal
                            ? {
                                type: 'spring',
                                stiffness: 260,
                                damping: 28,
                                delay: 0.15 + index * 0.18,
                              }
                            : { duration: 0 }
                        }
                      >
                        <span className="lp-steps__number" aria-hidden="true">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <h3>{step.title}</h3>
                        <p>{step.text}</p>
                      </m.li>
                    ))}
                  </ol>
                </div>
              </section>

              <section className="lp-section lp-faq" aria-labelledby="lp-faq">
                <h2 id="lp-faq">Quick-start questions</h2>
                {questions.map((item) => (
                  <details key={item.question}>
                    <summary>{item.question}</summary>
                    <p>{item.answer}</p>
                  </details>
                ))}
              </section>

              <section className="lp-section" aria-labelledby="lp-closing">
                <div className="lp-closing">
                  <h2 id="lp-closing">
                    Your campus week, <em>already in order.</em>
                  </h2>
                  <p>Sign in to see the workspace made for your role.</p>
                  <Link className="lp-btn lp-btn--ivory lp-btn--large" to="/auth/login">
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
        </StillContext.Provider>
      </MotionConfig>
    </LazyMotion>
  );
}
