"use client";

import React from "react";

interface ZettaMarkProps {
  size?: number;
  className?: string;
}

/**
 * Engraved editorial Binary Zeta Star emblem: charcoal ink primary + brass companion orbiting one center.
 */
export function ZettaMark({ size = 34, className = "" }: ZettaMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Zetta Binary Star Logo"
    >
      <circle cx="24" cy="24" r="21" stroke="#141619" strokeWidth="1.5" />
      <ellipse
        cx="24"
        cy="24"
        rx="17"
        ry="8.2"
        transform="rotate(-28 24 24)"
        stroke="#8F1D1D"
        strokeWidth="1.25"
        strokeDasharray="3 3"
      />
      <circle cx="24" cy="24" r="2" fill="#B7852B" />
      <circle cx="15" cy="29" r="4.6" fill="#141619" />
      <circle cx="33" cy="19" r="3.2" fill="#B7852B" />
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
 * Archival Astronomical Plate — Binary Zeta Star Vault Orbit Diagram:
 * - Center: Permanent ENSv2 name (alice.zetta.eth)
 * - Active Star (Cobalt Ink): Current unexposed vault (Nonce 0)
 * - Next Star (Brass): Pre-derived standby companion vault
 * - Outer Ring (Crimson): Previously burned 0-wei vaults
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
    <div className="w-full rounded-lg bg-[#FFFCF6] border border-[#141619] p-5 shadow-[0_2px_0_rgba(20,22,25,0.08)]">
      <div className="flex items-start justify-between gap-3 pb-3 mb-3 border-b border-[#C5BCAB]">
        <div>
          <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-[#8F1D1D]">
            Plate I · Orbital Key Custody
          </div>
          <h3 className="font-display text-lg font-extrabold text-[#141619] mt-0.5">
            Binary Star Vault Orbit
          </h3>
          <p className="text-xs text-[#5A564E] mt-0.5 leading-snug">
            Like binary Zeta stars (Mizar &amp; Alcor), your active key stays hidden while your ENS
            name stays fixed at the center.
          </p>
        </div>
        <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded bg-[#141619] text-[#F4EFE6] shrink-0">
          Vault #{activeIndex}
        </span>
      </div>

      <svg
        viewBox="0 0 560 226"
        className="w-full h-auto block select-none bg-[#F4EFE6]/65 rounded border border-[#D9D0BE]"
        role="img"
        aria-label="Binary star orbital vault diagram"
      >
        {/* Outer burned-vault ring */}
        <ellipse
          cx="280"
          cy="114"
          rx="234"
          ry="84"
          stroke="#8F1D1D"
          strokeOpacity="0.32"
          strokeWidth="1.2"
          strokeDasharray="4 6"
          fill="none"
        />

        {/* Binary orbital path */}
        <ellipse
          cx="280"
          cy="114"
          rx="165"
          ry="56"
          stroke="#141619"
          strokeOpacity="0.35"
          strokeWidth="1.4"
          fill="none"
        />

        {/* Atomic EIP-7702 transfer arrow from Active -> Next */}
        <path
          d="M 132 108 Q 280 44 428 108"
          stroke="#1D4E89"
          strokeOpacity="0.72"
          strokeWidth="1.8"
          strokeDasharray="5 4"
          fill="none"
        />
        <text
          x="280"
          y="26"
          textAnchor="middle"
          fill="#141619"
          fontSize="13.5"
          fontWeight="700"
          fontFamily='"Plus Jakarta Sans", sans-serif'
        >
          1-Tx EIP-7702 Atomic Sweep on Every Transaction
        </text>

        {/* Burned vaults along outer arc (placed cleanly along lower-center arc away from labels) */}
        {Array.from({ length: remnantsToShow }).map((_, i) => {
          const angle = Math.PI * 0.42 + i * 0.095;
          const cx = 280 + Math.cos(angle) * 234;
          const cy = 114 + Math.sin(angle) * 84;
          return (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r="4.5"
              fill="#8F1D1D"
              stroke="#FFFCF6"
              strokeWidth="1.2"
            />
          );
        })}

        {/* CENTER: Permanent ENS Name */}
        <g transform="translate(280, 114)">
          <circle r="13" fill="#FFFCF6" stroke="#141619" strokeWidth="1.8" />
          <circle r="4.2" fill="#B7852B" />
          <text
            y="34"
            textAnchor="middle"
            fill="#141619"
            fontSize="15"
            fontWeight="700"
            fontFamily='"IBM Plex Mono", monospace'
          >
            {ensName || "ENS Pointer"}
          </text>
          <text
            y="53"
            textAnchor="middle"
            fill="#5A564E"
            fontSize="12.5"
            fontWeight="600"
            fontFamily='"Plus Jakarta Sans", sans-serif'
          >
            Fixed ENSv2 Name
          </text>
        </g>

        {/* LEFT: Active Unexposed Vault */}
        <g transform="translate(115, 114)">
          <circle
            r="22"
            fill={isQuantumSafe ? "#1D4E89" : "#8F1D1D"}
            fillOpacity="0.12"
          />
          <circle
            r="11.5"
            fill={isQuantumSafe ? "#1D4E89" : "#8F1D1D"}
            stroke="#141619"
            strokeWidth="1.8"
          />
          <circle r="3.5" fill="#FFFCF6" />
          <text
            y="-25"
            textAnchor="middle"
            fill="#141619"
            fontSize="15"
            fontWeight="800"
            fontFamily='"Plus Jakarta Sans", sans-serif'
          >
            Active Vault #{activeIndex}
          </text>
          <text
            y="33"
            textAnchor="middle"
            fill="#141619"
            fontSize="13"
            fontWeight="600"
            fontFamily='"IBM Plex Mono", monospace'
          >
            {short(activeAddress)}
          </text>
          <text
            y="51"
            textAnchor="middle"
            fill={isQuantumSafe ? "#1D4E89" : "#8F1D1D"}
            fontSize="12.2"
            fontWeight="700"
            fontFamily='"Plus Jakarta Sans", sans-serif'
          >
            {isQuantumSafe ? "Nonce 0 · Hidden Key" : "Exposed · Rotate Now"}
          </text>
        </g>

        {/* RIGHT: Standby Next Vault */}
        <g transform="translate(445, 114)">
          <circle r="19" fill="#B7852B" fillOpacity="0.12" />
          <circle
            r="11"
            fill="#FFFCF6"
            stroke="#9A6B19"
            strokeWidth="2"
            strokeDasharray="3 2"
          />
          <circle r="3.8" fill="#B7852B" />
          <text
            y="-25"
            textAnchor="middle"
            fill="#141619"
            fontSize="15"
            fontWeight="800"
            fontFamily='"Plus Jakarta Sans", sans-serif'
          >
            Next Vault #{activeIndex + 1}
          </text>
          <text
            y="33"
            textAnchor="middle"
            fill="#2E3238"
            fontSize="13"
            fontWeight="600"
            fontFamily='"IBM Plex Mono", monospace'
          >
            {short(nextAddress)}
          </text>
          <text
            y="51"
            textAnchor="middle"
            fill="#9A6B19"
            fontSize="12.2"
            fontWeight="700"
            fontFamily='"Plus Jakarta Sans", sans-serif'
          >
            Standby Twin
          </text>
        </g>
      </svg>

      {/* Editorial Legend */}
      <div className="mt-3 pt-3 border-t border-[#D9D0BE] flex flex-wrap items-center justify-center gap-5 text-xs font-medium text-[#2E3238]">
        <span className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#1D4E89] border border-[#141619]" />
          Active Unexposed Vault
        </span>
        <span className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full border-2 border-[#9A6B19] bg-[#FFFCF6]" />
          Next Standby Twin
        </span>
        <span className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#8F1D1D]" />
          Burned 0-wei Vaults ({burnedCount})
        </span>
      </div>
    </div>
  );
}
