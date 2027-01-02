import { Met } from "@/components/party/Met";

/** A satin ribbon around a cassette, below its label, on the day that belongs to it. */
export function Ribbon() {
  return (
    <svg viewBox="0 0 240 152" aria-hidden className="tape-ribbon">
      <Met id="ribbon" />
      <linearGradient id="tape-satin" x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="#a92f45" />
        <stop offset="0.35" stopColor="#e8667a" />
        <stop offset="1" stopColor="#8f2338" />
      </linearGradient>
      <path d="M-1.5 121.5H241.5V135H-1.5Z" fill="url(#tape-satin)" />
      <g transform="translate(196 128)">
        <path d="M-3 2C-9 12 -14 20 -24 29L-15 28.5 -12 36C-5 26 0 15 3 4ZM3 2C8 12 12 19 22 27L13 27.5 11 35.5C4 26 0 14 -3 4Z" fill="#9c2a3f" />
        <path d="M0 0C-9 -15 -25 -20 -31 -13C-35 -7 -31 7 -23 9C-15 10 -6 5 0 0ZM0 0C9 -15 25 -20 31 -13C35 -7 31 7 23 9C15 10 6 5 0 0Z" fill="url(#tape-satin)" />
        <path d="M-5 -2C-12 -9 -21 -11 -25 -7C-27 -3 -24 3 -20 4C-14 4 -9 1 -5 -2ZM5 -2C12 -9 21 -11 25 -7C27 -3 24 3 20 4C14 4 9 1 5 -2Z" fill="#7d1c30" opacity="0.55" />
        <rect x="-5.5" y="-6.5" width="11" height="12.5" rx="4" fill="#d5566b" stroke="#8f2338" strokeWidth="0.8" />
      </g>
    </svg>
  );
}
