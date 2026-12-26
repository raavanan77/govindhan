export function BrandIcon({ size = 24, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M16 2.5C16.9 9.2 22.8 15.1 29.5 16C22.8 16.9 16.9 22.8 16 29.5C15.1 22.8 9.2 16.9 2.5 16C9.2 15.1 15.1 9.2 16 2.5Z"
        fill="var(--accent)"
      />
      <circle cx="16" cy="16" r="2.2" fill="var(--bg-canvas)" opacity="0.88" />
    </svg>
  );
}
