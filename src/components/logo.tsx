import { useId } from "react";

/** Het blablabuild-logo (vierkant + twee chat-bubbels), in het paars van het CRM in plaats van lime. */
export function BlablaLogo({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden>
      <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7c3aed" /><stop offset="1" stopColor="#c026d3" /></linearGradient></defs>
      <rect width="32" height="32" rx="6" fill={`url(#${id})`} />
      <g transform="translate(4, 4)" stroke="#0a0a0a" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z" />
        <path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z" />
      </g>
    </svg>
  );
}

/** Logo + woordmerk zoals op blablabuild.com (blabla licht, build vet). */
export function Wordmark({ size = "md", sub }: { size?: "md" | "lg"; sub?: string }) {
  const lg = size === "lg";
  return (
    <span className="flex items-center gap-2.5">
      <BlablaLogo className={lg ? "h-9 w-9" : "h-[26px] w-[26px] shrink-0"} />
      <span className="leading-none">
        <span className={`block tracking-[-0.03em] text-ink ${lg ? "text-[30px]" : "text-[21px]"}`}>
          <span className="font-light text-ink/70">blabla</span><span className="font-bold">build</span>
        </span>
        {sub && <span className={`mt-1 block text-faint ${lg ? "text-xs" : "text-[11px]"}`}>{sub}</span>}
      </span>
    </span>
  );
}
