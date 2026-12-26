/** Bar replay: a solid disc with the two rewind marks cut out of it. */
export function ReplayIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path fillRule="evenodd" d="M12 1.5a10.5 10.5 0 1 1 0 21 10.5 10.5 0 0 1 0-21zM11.4 7.4L5 12l6.4 4.6zM18 7.4L11.6 12l6.4 4.6z" />
    </svg>
  );
}
