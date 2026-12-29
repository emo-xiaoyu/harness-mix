import type { JSX } from "preact";

export type HubOrbState = "running" | "completed" | "warning" | "failed";

export function DelegationHubOrb({ state, size = 54 }: { state: HubOrbState; size?: number }): JSX.Element {
  const s1 = state === "running" ? "#38bdf8" : state === "completed" ? "#10a37f" : state === "failed" ? "#f87171" : "#f5b942";
  const s2 = state === "running" ? "#10a37f" : state === "completed" ? "#34d399" : state === "failed" ? "#fb7185" : "#fbbf24";
  const uid = `hm-orb-${state}`;

  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-g`} x1="6" y1="8" x2="58" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color={s1} />
          <stop offset="60%" stop-color={s2} />
          <stop offset="100%" stop-color="#22d3ee" />
        </linearGradient>
        <radialGradient id={`${uid}-r`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color={s1} stop-opacity="0.32" />
          <stop offset="100%" stop-color={s1} stop-opacity="0" />
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="28" fill={`url(#${uid}-r)`} />
      <g class={state === "running" ? "hm-hub-cw" : undefined}>
        <ellipse cx="32" cy="32" rx="22" ry="11" transform="rotate(-28 32 32)" stroke={`url(#${uid}-g)`} stroke-width="1.6" stroke-opacity="0.88" />
        <circle cx="51" cy="22" r="2.5" fill={s1} />
      </g>
      <g class={state === "running" ? "hm-hub-ccw" : undefined}>
        <ellipse cx="32" cy="32" rx="22" ry="11" transform="rotate(32 32 32)" stroke={`url(#${uid}-g)`} stroke-width="1.45" stroke-opacity="0.62" />
        <circle cx="13" cy="42" r="2.1" fill={s2} />
      </g>
      <circle cx="32" cy="32" r="10.5" fill="var(--hm-elevated)" stroke={`url(#${uid}-g)`} stroke-width="1.75" />
      <path d="M32 25.5L33.7 30.3L38.5 32L33.7 33.7L32 38.5L30.3 33.7L25.5 32L30.3 30.3L32 25.5Z" fill={`url(#${uid}-g)`} />
    </svg>
  );
}
