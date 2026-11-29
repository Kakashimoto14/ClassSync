/** Shown with the skeleton when a first load is slow, instead of an early error. */
export function WakingNotice({ show }: { show: boolean }) {
  return show ? (
    <p role="status" className="muted">
      Waking campus server… The first load can take up to a minute.
    </p>
  ) : null;
}
