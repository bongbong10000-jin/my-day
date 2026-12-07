export default function Brand() {
  return (
    <div className="brand">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
        strokeLinecap="round" strokeLinejoin="round">
        <rect x="2.5" y="4.5" width="19" height="17" rx="2.5" />
        <path d="M7 2.5v4m10-4v4M3 10h18" />
        <path stroke="#a4ad56" d="m8 15 2.5 2.5L16 12" />
      </svg>
      나의 하루
      <svg className="brand-leaf" aria-hidden="true" viewBox="0 0 24 24">
        <path fill="currentColor" d="M23 3C11 3 4 7 4 16l-3 4 1.5 1 4-4C15 19 21 12 23 3ZM6 16l11-8-9 9Z" />
      </svg>
    </div>
  )
}
