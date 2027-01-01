import { type CSSProperties, useId, useState } from "react";
import { countTap, LOGO_TAPS } from "@/lib/party/keys";
import { toggleParty } from "@/lib/party/toggleParty";
import { cn } from "@/lib/utils";
import { type AppIconId, useAppStore } from "@/store/appStore";

interface GlintLogoProps {
  icon?: AppIconId;
  color?: string;
  size?: number;
  className?: string;
  /** The main logo has a secret. Pictures of icons to choose from don't. */
  tappable?: boolean;
}

function shiftHex(hex: string, amount: number): string {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return "#0ea5e9";
  const r = Math.max(0, Math.min(255, (parseInt(clean.slice(0, 2), 16) || 0) + amount));
  const g = Math.max(0, Math.min(255, (parseInt(clean.slice(2, 4), 16) || 0) + Math.round(amount * 0.7)));
  const b = Math.max(0, Math.min(255, (parseInt(clean.slice(4, 6), 16) || 0) + Math.round(amount * 1.15)));
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export function buildGlintLogoSvgString(icon: AppIconId, primaryHex: string): string {
  const c2 = /^#[0-9a-fA-F]{6}$/.test(primaryHex) ? primaryHex : "#1db954";
  const c1 = shiftHex(c2, 34);
  const c3 = shiftHex(c2, -26);

  switch (icon) {
    case "vinyl-glint":
      return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 512 512">
        <defs>
          <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#171923"/><stop offset="100%" stop-color="#08090d"/></linearGradient>
          <linearGradient id="lbl" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${c1}"/><stop offset="50%" stop-color="${c2}"/><stop offset="100%" stop-color="${c3}"/></linearGradient>
          <linearGradient id="sh" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#fff" stop-opacity="0"/><stop offset="48%" stop-color="#fff" stop-opacity="0.22"/><stop offset="52%" stop-color="#fff" stop-opacity="0.22"/><stop offset="100%" stop-color="#fff" stop-opacity="0"/></linearGradient>
        </defs>
        <rect width="512" height="512" rx="120" fill="url(#bg)"/>
        <circle cx="256" cy="256" r="186" fill="#0d0f15" stroke="#fff" stroke-opacity="0.16" stroke-width="5"/>
        <circle cx="256" cy="256" r="154" fill="none" stroke="#fff" stroke-opacity="0.1" stroke-width="3"/>
        <circle cx="256" cy="256" r="126" fill="none" stroke="#fff" stroke-opacity="0.08" stroke-width="3"/>
        <circle cx="256" cy="256" r="184" fill="url(#sh)"/>
        <circle cx="256" cy="256" r="68" fill="url(#lbl)"/>
        <circle cx="256" cy="256" r="18" fill="#0b0c10" stroke="#fff" stroke-opacity="0.4" stroke-width="4"/>
        <path d="M374 96 C376 128 384 136 416 138 C384 140 376 148 374 180 C372 148 364 140 332 138 C364 136 372 128 374 96 Z" fill="#fff"/>
      </svg>`;
    case "sonic-prism":
      return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 512 512">
        <defs>
          <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#151226"/><stop offset="100%" stop-color="#09080f"/></linearGradient>
          <linearGradient id="eq" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stop-color="${c3}"/><stop offset="50%" stop-color="${c2}"/><stop offset="100%" stop-color="${c1}"/></linearGradient>
        </defs>
        <rect width="512" height="512" rx="120" fill="url(#bg)"/>
        <rect x="132" y="132" width="248" height="248" rx="44" transform="rotate(45 256 256)" fill="rgba(255,255,255,0.04)" stroke="url(#eq)" stroke-width="14"/>
        <g fill="url(#eq)">
          <rect x="156" y="232" width="24" height="68" rx="12"/>
          <rect x="198" y="188" width="24" height="136" rx="12"/>
          <rect x="244" y="156" width="24" height="200" rx="12"/>
          <rect x="290" y="196" width="24" height="120" rx="12"/>
          <rect x="332" y="228" width="24" height="72" rx="12"/>
        </g>
      </svg>`;
    case "radial-halo":
      return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 512 512">
        <defs>
          <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#05070d"/></linearGradient>
          <linearGradient id="r" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${c1}"/><stop offset="55%" stop-color="${c2}"/><stop offset="100%" stop-color="${c3}"/></linearGradient>
          <radialGradient id="h" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="${c2}" stop-opacity="0.32"/><stop offset="100%" stop-color="${c2}" stop-opacity="0"/></radialGradient>
        </defs>
        <rect width="512" height="512" rx="120" fill="url(#bg)"/>
        <circle cx="256" cy="256" r="210" fill="url(#h)"/>
        <circle cx="256" cy="256" r="158" fill="none" stroke="url(#r)" stroke-width="22" stroke-dasharray="380 80 180 60" stroke-linecap="round"/>
        <circle cx="256" cy="256" r="112" fill="none" stroke="#fff" stroke-opacity="0.18" stroke-width="8" stroke-dasharray="220 90" stroke-linecap="round"/>
        <path d="M224 198 C224 186 238 179 248 186 L318 232 C327 238 327 252 318 258 L248 304 C238 311 224 304 224 292 Z" fill="#fff" transform="translate(-4, 10)"/>
        <path d="M138 110 C140 132 146 138 168 140 C146 142 140 148 138 170 C136 148 130 142 108 140 C130 138 136 132 138 110 Z" fill="#fff"/>
      </svg>`;
    case "tactile-deck":
      return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 512 512">
        <defs>
          <linearGradient id="bg" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#22252b"/><stop offset="100%" stop-color="#14161a"/></linearGradient>
        </defs>
        <rect width="512" height="512" rx="112" fill="url(#bg)"/>
        <rect x="22" y="22" width="468" height="468" rx="92" fill="none" stroke="#363b45" stroke-width="6"/>
        <rect x="76" y="106" width="360" height="214" rx="34" fill="#0b0d11" stroke="#363b45" stroke-width="5"/>
        <path d="M112 213 Q152 140 192 213 T272 213 T352 213 T400 213" fill="none" stroke="${c2}" stroke-width="18" stroke-linecap="round"/>
        <circle cx="116" cy="390" r="24" fill="${c2}"/>
        <circle cx="192" cy="390" r="24" fill="#2e333c"/>
        <rect x="252" y="366" width="184" height="48" rx="24" fill="#2e333c"/>
        <rect x="266" y="380" width="96" height="20" rx="10" fill="#f4f6fb"/>
      </svg>`;
    case "prism-play":
    default:
      return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 512 512">
        <defs>
          <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#141824"/><stop offset="100%" stop-color="#090b10"/></linearGradient>
          <linearGradient id="acc" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${c1}"/><stop offset="55%" stop-color="${c2}"/><stop offset="100%" stop-color="${c3}"/></linearGradient>
          <radialGradient id="glow" cx="68%" cy="28%" r="52%"><stop offset="0%" stop-color="${c1}" stop-opacity="0.38"/><stop offset="100%" stop-color="${c1}" stop-opacity="0"/></radialGradient>
        </defs>
        <rect width="512" height="512" rx="120" fill="url(#bg)"/>
        <rect width="512" height="512" rx="120" fill="url(#glow)"/>
        <rect x="10" y="10" width="492" height="492" rx="112" fill="none" stroke="#fff" stroke-opacity="0.12" stroke-width="4"/>
        <path d="M184 148 C184 128 206 116 223 126 L378 218 C395 228 395 252 378 262 L223 354 C206 364 184 352 184 332 Z" fill="url(#acc)" transform="translate(-14, 16)"/>
        <path d="M356 92 C359 138 370 149 416 152 C370 155 359 166 356 212 C353 166 342 155 296 152 C342 149 353 138 356 92 Z" fill="#fff"/>
      </svg>`;
  }
}

/** Tapping the logo quickly, again and again, does something. */
function useLogoTaps() {
  const [taps, setTaps] = useState({ count: 0, at: 0 });
  const onClick = () => {
    const next = countTap(taps, performance.now());
    setTaps(next);
    if (next.count === LOGO_TAPS) toggleParty();
  };
  return { taps: taps.count, onClick };
}

export function GlintLogo({ icon, color, size = 32, className, tappable = false }: GlintLogoProps) {
  const uid = useId().replace(/:/g, "");
  const storeIcon = useAppStore((s) => s.appIcon);
  const useThemeColor = useAppStore((s) => s.appIconUseThemeColor);
  const storeColor = useAppStore((s) => s.appIconColor);
  const activeAccentHex = useAppStore((s) => s.activeAccentHex);

  const activeIcon = icon ?? storeIcon;
  const resolvedColor = color ?? (useThemeColor ? activeAccentHex : storeColor);
  // In party mode the logo's own place in the rainbow colors it, which only CSS knows
  const rainbow = useAppStore((s) => s.partyMode) && !color;
  const hex = /^#[0-9a-fA-F]{6}$/.test(resolvedColor) ? resolvedColor : "#1db954";
  const c2 = rainbow ? "var(--primary)" : hex;
  const c1 = rainbow ? "color-mix(in oklch, var(--primary) 80%, white)" : shiftHex(hex, 34);
  const c3 = rainbow ? "color-mix(in oklch, var(--primary) 86%, black)" : shiftHex(hex, -26);
  const { taps, onClick } = useLogoTaps();

  return (
    <svg
      // Starts the wiggle again on each tap
      key={taps}
      data-glint-logo
      onClick={tappable ? onClick : undefined}
      style={{ "--taps": taps } as CSSProperties}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      width={size}
      height={size}
      className={cn(taps > 1 && "logo-tap", className)}
      aria-hidden
    >
      {activeIcon === "vinyl-glint" ? (
        <>
          <defs>
            <linearGradient id={`${uid}-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#171923" />
              <stop offset="100%" stopColor="#08090d" />
            </linearGradient>
            <linearGradient id={`${uid}-lbl`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={c1} />
              <stop offset="50%" stopColor={c2} />
              <stop offset="100%" stopColor={c3} />
            </linearGradient>
            <linearGradient id={`${uid}-sh`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="48%" stopColor="#ffffff" stopOpacity="0.22" />
              <stop offset="52%" stopColor="#ffffff" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width="512" height="512" rx="120" fill={`url(#${uid}-bg)`} />
          <circle cx="256" cy="256" r="186" fill="#0d0f15" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="5" />
          <circle cx="256" cy="256" r="154" fill="none" stroke="#ffffff" strokeOpacity="0.1" strokeWidth="3" />
          <circle cx="256" cy="256" r="126" fill="none" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="3" />
          <circle cx="256" cy="256" r="184" fill={`url(#${uid}-sh)`} />
          <circle cx="256" cy="256" r="68" fill={`url(#${uid}-lbl)`} />
          <circle cx="256" cy="256" r="18" fill="#0b0c10" stroke="#ffffff" strokeOpacity="0.4" strokeWidth="4" />
          <path d="M374 96 C376 128 384 136 416 138 C384 140 376 148 374 180 C372 148 364 140 332 138 C364 136 372 128 374 96 Z" fill="#ffffff" />
        </>
      ) : activeIcon === "sonic-prism" ? (
        <>
          <defs>
            <linearGradient id={`${uid}-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#151226" />
              <stop offset="100%" stopColor="#09080f" />
            </linearGradient>
            <linearGradient id={`${uid}-eq`} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={c3} />
              <stop offset="50%" stopColor={c2} />
              <stop offset="100%" stopColor={c1} />
            </linearGradient>
          </defs>
          <rect width="512" height="512" rx="120" fill={`url(#${uid}-bg)`} />
          <rect x="132" y="132" width="248" height="248" rx="44" transform="rotate(45 256 256)" fill="rgba(255,255,255,0.04)" stroke={`url(#${uid}-eq)`} strokeWidth="14" />
          <g fill={`url(#${uid}-eq)`}>
            <rect x="156" y="232" width="24" height="68" rx="12" />
            <rect x="198" y="188" width="24" height="136" rx="12" />
            <rect x="244" y="156" width="24" height="200" rx="12" />
            <rect x="290" y="196" width="24" height="120" rx="12" />
            <rect x="332" y="228" width="24" height="72" rx="12" />
          </g>
        </>
      ) : activeIcon === "radial-halo" ? (
        <>
          <defs>
            <linearGradient id={`${uid}-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#0f172a" />
              <stop offset="100%" stopColor="#05070d" />
            </linearGradient>
            <linearGradient id={`${uid}-r`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={c1} />
              <stop offset="55%" stopColor={c2} />
              <stop offset="100%" stopColor={c3} />
            </linearGradient>
            <radialGradient id={`${uid}-h`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={c2} stopOpacity="0.32" />
              <stop offset="100%" stopColor={c2} stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="512" height="512" rx="120" fill={`url(#${uid}-bg)`} />
          <circle cx="256" cy="256" r="210" fill={`url(#${uid}-h)`} />
          <circle cx="256" cy="256" r="158" fill="none" stroke={`url(#${uid}-r)`} strokeWidth="22" strokeDasharray="380 80 180 60" strokeLinecap="round" />
          <circle cx="256" cy="256" r="112" fill="none" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="8" strokeDasharray="220 90" strokeLinecap="round" />
          <path d="M224 198 C224 186 238 179 248 186 L318 232 C327 238 327 252 318 258 L248 304 C238 311 224 304 224 292 Z" fill="#ffffff" transform="translate(-4, 10)" />
          <path d="M138 110 C140 132 146 138 168 140 C146 142 140 148 138 170 C136 148 130 142 108 140 C130 138 136 132 138 110 Z" fill="#ffffff" />
        </>
      ) : activeIcon === "tactile-deck" ? (
        <>
          <defs>
            <linearGradient id={`${uid}-bg`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#22252b" />
              <stop offset="100%" stopColor="#14161a" />
            </linearGradient>
          </defs>
          <rect width="512" height="512" rx="112" fill={`url(#${uid}-bg)`} />
          <rect x="22" y="22" width="468" height="468" rx="92" fill="none" stroke="#363b45" strokeWidth="6" />
          <rect x="76" y="106" width="360" height="214" rx="34" fill="#0b0d11" stroke="#363b45" strokeWidth="5" />
          <path d="M112 213 Q152 140 192 213 T272 213 T352 213 T400 213" fill="none" stroke={c2} strokeWidth="18" strokeLinecap="round" />
          <circle cx="116" cy="390" r="24" fill={c2} />
          <circle cx="192" cy="390" r="24" fill="#2e333c" />
          <rect x="252" y="366" width="184" height="48" rx="24" fill="#2e333c" />
          <rect x="266" y="380" width="96" height="20" rx="10" fill="#f4f6fb" />
        </>
      ) : (
        <>
          <defs>
            <linearGradient id={`${uid}-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#141824" />
              <stop offset="100%" stopColor="#090b10" />
            </linearGradient>
            <linearGradient id={`${uid}-acc`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={c1} />
              <stop offset="55%" stopColor={c2} />
              <stop offset="100%" stopColor={c3} />
            </linearGradient>
            <radialGradient id={`${uid}-glow`} cx="68%" cy="28%" r="52%">
              <stop offset="0%" stopColor={c1} stopOpacity="0.38" />
              <stop offset="100%" stopColor={c1} stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="512" height="512" rx="120" fill={`url(#${uid}-bg)`} />
          <rect width="512" height="512" rx="120" fill={`url(#${uid}-glow)`} />
          <rect x="10" y="10" width="492" height="492" rx="112" fill="none" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="4" />
          <path d="M184 148 C184 128 206 116 223 126 L378 218 C395 228 395 252 378 262 L223 354 C206 364 184 352 184 332 Z" fill={`url(#${uid}-acc)`} transform="translate(-14, 16)" />
          <path d="M356 92 C359 138 370 149 416 152 C370 155 359 166 356 212 C353 166 342 155 296 152 C342 149 353 138 356 92 Z" fill="#ffffff" />
        </>
      )}
    </svg>
  );
}
