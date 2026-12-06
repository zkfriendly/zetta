"use client";

import React from "react";

interface ZettaMarkProps {
  size?: number;
  className?: string;
}

/**
 * Bespoke Binary Zeta Star emblem:
 * Twin stars (Primary Starlight Gold ζ¹ + Veiled Companion Blue ζ²) locked around a shared barycenter.
 */
export function ZettaMark({ size = 36, className = "" }: ZettaMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Zetta Binary Star Emblem"
    >
      <defs>
        <radialGradient id="zettaGoldGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFF6E3" />
          <stop offset="55%" stopColor="#E8B968" />
          <stop offset="100%" stopColor="#E8B968" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="zettaBlueGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#E5F0FF" />
          <stop offset="55%" stopColor="#7EB2FF" />
          <stop offset="100%" stopColor="#7EB2FF" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* Outer meridian circle */}
      <circle cx="24" cy="24" r="21" stroke="#E8B968" strokeOpacity="0.32" strokeWidth="1" />
      {/* Tilted binary orbital ellipse */}
      <ellipse
        cx="24"
        cy="24"
        rx="18"
        ry="8.5"
        transform="rotate(-30 24 24)"
        stroke="#E8B968"
        strokeOpacity="0.65"
        strokeWidth="1"
        strokeDasharray="2 2.5"
      />
      {/* Barycenter crosshair */}
      <path d="M24 20.5V27.5M20.5 24H27.5" stroke="#E8B968" strokeOpacity="0.7" strokeWidth="0.9" />
      {/* Primary star ζ¹ (gold) */}
      <circle cx="14.5" cy="29.5" r="7" fill="url(#zettaGoldGlow)" opacity="0.55" />
      <circle cx="14.5" cy="29.5" r="3.4" fill="#FFF6E3" />
      {/* Veiled companion star ζ² (blue-white) */}
      <circle cx="33.5" cy="18.5" r="5.5" fill="url(#zettaBlueGlow)" opacity="0.6" />
      <circle cx="33.5" cy="18.5" r="2.3" fill="#E5F0FF" />
    </svg>
  );
}

interface BinaryStarDiagramProps {
  ensName: string;
  activeIndex: number;
  activeAddress?: string;
  nextAddress?: string;
  burnedCount: number;
  isQuantumSafe: boolean;
}

function short(addr?: string) {
  if (!addr) return "0x...";
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

/**
 * Live Astronomical Binary Orbit Visualizer:
 * Visualizes Zetta's post-quantum handoff modeled after eclipsing binary Zeta stars (ζ Aurigae & ζ Ursae Majoris):
 * - Barycenter = Fixed ENSv2 universal pointer (`<name>.zetta.eth`)
 * - Active Veiled Companion (ζA, blue-white) = Current unexposed Vault #N (`nonce 0`)
 * - Standby Twin (ζB, gold dotted) = Next pre-derived Vault #(N+1) awaiting atomic Roche-lobe transfer
 * - Eclipsed Remnants (outer ember arc) = Burned keys emptied to 0.000000 ETH
 */
export function BinaryStarDiagram({
  ensName,
  activeIndex,
  activeAddress,
  nextAddress,
  burnedCount,
  isQuantumSafe,
}: BinaryStarDiagramProps) {
  const remnantsToShow = Math.min(burnedCount, 6);

  return (
    <div className="relative w-full overflow-hidden rounded-lg bg-[#07070F] border border-[#E8B968]/20 p-4">
      <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.18em] text-[#B8AE9A] mb-1">
        <span>ζ-SYSTEM ORBITAL CHART</span>
        <span className="text-[#7EB2FF]">EPOCH #{activeIndex}</span>
      </div>

      <svg
        viewBox="0 0 360 190"
        className="w-full h-auto block select-none"
        role="img"
        aria-label="Binary star orbital vault diagram"
      >
        <defs>
          <radialGradient id="orbitBlueStar" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="35%" stopColor="#9DC5FF" />
            <stop offset="100%" stopColor="#4A85E8" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="orbitGoldStar" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFF6E3" />
            <stop offset="40%" stopColor="#E8B968" />
            <stop offset="100%" stopColor="#C9933E" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="orbitEmber" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#EB8A72" />
            <stop offset="100%" stopColor="#D9664C" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Subtle astronomical coordinate ticks */}
        <line x1="18" y1="95" x2="342" y2="95" stroke="#E8B968" strokeOpacity="0.1" strokeWidth="0.75" />
        <line x1="180" y1="14" x2="180" y2="176" stroke="#E8B968" strokeOpacity="0.1" strokeWidth="0.75" />

        {/* Outer stellar graveyard ring (eclipsed vaults) */}
        <ellipse
          cx="180"
          cy="95"
          rx="148"
          ry="68"
          stroke="#D9664C"
          strokeOpacity="0.16"
          strokeWidth="0.9"
          strokeDasharray="2 5"
          fill="none"
        />

        {/* Inner binary transfer ellipse (Roche lobe orbit) */}
        <ellipse
          cx="180"
          cy="95"
          rx="98"
          ry="44"
          transform="rotate(-11 180 95)"
          stroke="#E8B968"
          strokeOpacity="0.38"
          strokeWidth="1"
          fill="none"
        />

        {/* Atomic Roche-lobe mass transfer arc between Active Vault #N and Standby Vault #(N+1) */}
        <path
          d="M 88 112 Q 180 62 272 78"
          stroke="#7EB2FF"
          strokeOpacity="0.4"
          strokeWidth="1.2"
          strokeDasharray="3 3"
          fill="none"
        />

        {/* Eclipsed burned remnants along outer arc */}
        {Array.from({ length: remnantsToShow }).map((_, i) => {
          const angle = Math.PI * 0.78 + i * 0.34;
          const cx = 180 + Math.cos(angle) * 148;
          const cy = 95 + Math.sin(angle) * 68;
          return (
            <g key={i}>
              <circle cx={cx} cy={cy} r="7" fill="url(#orbitEmber)" opacity="0.4" />
              <circle cx={cx} cy={cy} r="2.2" fill="#D9664C" />
            </g>
          );
        })}

        {/* BARYCENTER: Permanent ENSv2 Coordinate */}
        <g transform="translate(180, 95)">
          <circle r="13" stroke="#E8B968" strokeOpacity="0.45" strokeWidth="0.9" fill="#0B0B14" />
          <path d="M0 -8V8M-8 0H8" stroke="#E8B968" strokeWidth="1" />
          <circle r="2.6" fill="#E8B968" />
          <text
            y="25"
            textAnchor="middle"
            className="fill-[#F6DFB0] font-mono"
            fontSize="8.5"
            letterSpacing="0.06em"
          >
            {ensName || "BARYCENTER"}
          </text>
        </g>

        {/* ACTIVE VEILED COMPANION STAR: Vault #N (Left-Lower orbital node) */}
        <g transform="translate(88, 112)">
          <circle r="24" fill="url(#orbitBlueStar)" opacity="0.38" className="animate-pulse" />
          <circle
            r="11"
            stroke={isQuantumSafe ? "#7EB2FF" : "#EB8A72"}
            strokeOpacity="0.65"
            strokeWidth="1"
            fill="none"
          />
          <circle r="5.5" fill={isQuantumSafe ? "#E5F0FF" : "#EB8A72"} />
          <text
            y="-20"
            textAnchor="middle"
            className="fill-[#E5F0FF] font-mono"
            fontSize="9"
            fontWeight="600"
          >
            ζA · VAULT #{activeIndex}
          </text>
          <text
            y="25"
            textAnchor="middle"
            className="fill-[#9DC5FF] font-mono"
            fontSize="8"
          >
            {short(activeAddress)}
          </text>
        </g>

        {/* STANDBY NEXT COMPANION STAR: Vault #(N+1) (Right-Upper orbital node) */}
        <g transform="translate(272, 78)">
          <circle r="18" fill="url(#orbitGoldStar)" opacity="0.22" />
          <circle
            r="9"
            stroke="#E8B968"
            strokeOpacity="0.7"
            strokeWidth="1"
            strokeDasharray="2 2"
            fill="#0A0A14"
          />
          <circle r="3" fill="#F6DFB0" />
          <text
            y="-18"
            textAnchor="middle"
            className="fill-[#E8B968] font-mono"
            fontSize="8.5"
          >
            ζB · NEXT #{activeIndex + 1}
          </text>
          <text
            y="22"
            textAnchor="middle"
            className="fill-[#B8AE9A] font-mono"
            fontSize="7.8"
          >
            {short(nextAddress)}
          </text>
        </g>
      </svg>

      {/* Legend strip */}
      <div className="mt-2 pt-2.5 border-t border-[#E8B968]/12 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#9E9689]">
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#B8D5FF] shadow-[0_0_6px_#7EB2FF]" />
          Active Veiled (Nonce 0)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full border border-[#E8B968]" />
          Next Standby
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#D9664C]" />
          Eclipsed ({burnedCount})
        </span>
      </div>
    </div>
  );
}
