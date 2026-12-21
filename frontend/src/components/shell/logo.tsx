/** Brand mark: three nested contour rings around a located point. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="9" fill="var(--primary)" />
      <path d="M7.5 17.5c0-5.2 3.9-9.5 9-9.5 4.4 0 8 3.3 8 7.6 0 4.7-3.6 8.4-8.6 8.4" fill="none" stroke="white" strokeOpacity=".45" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M11 17c0-3.2 2.5-5.6 5.5-5.6 2.7 0 4.8 2 4.8 4.6 0 2.9-2.2 5-5.1 5" fill="none" stroke="white" strokeOpacity=".75" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="16.4" cy="16.6" r="2.2" fill="white" />
    </svg>
  );
}
