"use client";

import React from "react";

interface ZettaMarkProps {
  size?: number;
  className?: string;
}

/**
 * Clean Binary Zeta Star emblem: warm gold primary star + bright blue companion orbiting one center.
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
      <circle cx="24" cy="24" r="21" stroke="#F2C166" strokeOpacity="0.28" strokeWidth="1.2" />
      <ellipse
        cx="24"
        cy="24"
        rx="17"
        ry="8.5"
        transform="rotate(-28 24 24)"
        stroke="#7BB6FF"
        strokeOpacity="0.55"
        strokeWidth="1.2"
        strokeDasharray="3 3"
      />
      <circle cx="24" cy="24" r="2" fill="#F2C166" />
      <circle cx="15" cy="29" r="4.2" fill="#F2C166" />
      <circle cx="33" cy="19" r="3.1" fill="#7BB6FF" />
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
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

/**
 * Clear, spacious Binary Zeta Star Orbit Diagram showing:
 * - Center: Permanent ENS name (alice.zetta.eth)
 * - Active Star (Blue): Current unexposed vault (Nonce 0)
 * - Next Star (Gold): Pre-derived standby companion vault
 * - Outer Ring (Coral): Previously burned 0-wei vaults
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
    <div className="w-full rounded-2xl bg-[#0A0E18] border border-white/10 p-5">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Binary Star Vault Orbit</h3>
          <p className="text-xs text-[#A3B0C6] mt-0.5">
            Like binary Zeta stars (Mizar &amp; Alcor), your active key stays hidden while your ENS
            name stays fixed at the center.
          </p>
        </div>
        <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-[#7BB6FF]/15 text-[#C5DFFF] border border-[#7BB6FF]/30 shrink-0">
          Vault #{activeIndex}
        </span>
      </div>

      <svg
        viewBox="0 0 560 220"
        className="w-full h-auto block select-none"
        role="img"
        aria-label="Binary star orbital vault diagram"
      >
        <defs>
          <radialGradient id="blueStarGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="40%" stopColor="#7BB6FF" />
            <stop offset="100%" stopColor="#4A90F5" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="goldStarGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFF7E2" />
            <stop offset="45%" stopColor="#F2C166" />
            <stop offset="100%" stopColor="#DFA33B" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Outer burned-vault ring */}
        <ellipse
          cx="280"
          cy="110"
          rx="235"
          ry="84"
          stroke="#F87171"
          strokeOpacity="0.18"
          strokeWidth="1.2"
          strokeDasharray="4 6"
          fill="none"
        />

        {/* Binary orbital path */}
        <ellipse
          cx="280"
          cy="110"
          rx="165"
          ry="56"
          stroke="#F2C166"
          strokeOpacity="0.35"
          strokeWidth="1.4"
          fill="none"
        />

        {/* Atomic EIP-7702 transfer arrow from Active -> Next */}
        <path
          d="M 132 104 Q 280 42 428 104"
          stroke="#7BB6FF"
          strokeOpacity="0.55"
          strokeWidth="1.6"
          strokeDasharray="5 5"
          fill="none"
        />
        <text
          x="280"
          y="26"
          textAnchor="middle"
          fill="#CBD5E1"
          fontSize="11.5"
          fontWeight="500"
          fontFamily="var(--font-sans), sans-serif"
        >
          1-Tx EIP-7702 Atomic Sweep on Every Transaction
        </text>

        {/* Burned vaults along outer arc */}
        {Array.from({ length: remnantsToShow }).map((_, i) => {
          const angle = Math.PI * 0.72 + i * 0.25;
          const cx = 280 + Math.cos(angle) * 235;
          const cy = 110 + Math.sin(angle) * 84;
          return <circle key={i} cx={cx} cy={cy} r="4.5" fill="#F87171" opacity="0.85" />;
        })}

        {/* CENTER: Permanent ENS Name */}
        <g transform="translate(280, 110)">
          <circle r="14" fill="#121829" stroke="#F2C166" strokeWidth="1.5" />
          <circle r="4" fill="#F2C166" />
          <text
            y="32"
            textAnchor="middle"
            fill="#FAE0A8"
            fontSize="13"
            fontWeight="600"
            fontFamily="var(--font-mono), monospace"
          >
            {ensName || "ENS Pointer"}
          </text>
          <text
            y="48"
            textAnchor="middle"
            fill="#94A3B8"
            fontSize="10.5"
            fontFamily="var(--font-sans), sans-serif"
          >
            Fixed ENSv2 Name
          </text>
        </g>

        {/* LEFT: Active Unexposed Vault */}
        <g transform="translate(115, 110)">
          <circle r="28" fill="url(#blueStarGlow)" opacity="0.45" />
          <circle
            r="12"
            fill={isQuantumSafe ? "#7BB6FF" : "#F87171"}
            stroke="#FFFFFF"
            strokeWidth="2"
          />
          <text
            y="-24"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="13"
            fontWeight="600"
            fontFamily="var(--font-sans), sans-serif"
          >
            Active Vault #{activeIndex}
          </text>
          <text
            y="30"
            textAnchor="middle"
            fill="#C5DFFF"
            fontSize="11.5"
            fontFamily="var(--font-mono), monospace"
          >
            {short(activeAddress)}
          </text>
          <text
            y="46"
            textAnchor="middle"
            fill="#7BB6FF"
            fontSize="10.5"
            fontFamily="var(--font-sans), sans-serif"
          >
            {isQuantumSafe ? "Nonce 0 · Hidden Key" : "Exposed · Rotate Now"}
          </text>
        </g>

        {/* RIGHT: Standby Next Vault */}
        <g transform="translate(445, 110)">
          <circle r="22" fill="url(#goldStarGlow)" opacity="0.3" />
          <circle
            r="11"
            fill="#0E1320"
            stroke="#F2C166"
            strokeWidth="2"
            strokeDasharray="3 2"
          />
          <circle r="3.5" fill="#F2C166" />
          <text
            y="-24"
            textAnchor="middle"
            fill="#FAE0A8"
            fontSize="13"
            fontWeight="600"
            fontFamily="var(--font-sans), sans-serif"
          >
            Next Vault #{activeIndex + 1}
          </text>
          <text
            y="30"
            textAnchor="middle"
            fill="#CBD5E1"
            fontSize="11.5"
            fontFamily="var(--font-mono), monospace"
          >
            {short(nextAddress)}
          </text>
          <text
            y="46"
            textAnchor="middle"
            fill="#94A3B8"
            fontSize="10.5"
            fontFamily="var(--font-sans), sans-serif"
          >
            Standby Twin
          </text>
        </g>
      </svg>

      {/* Clean Readable Legend */}
      <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap items-center justify-center gap-6 text-xs text-[#CBD5E1]">
        <span className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#7BB6FF]" />
          Active Unexposed Vault
        </span>
        <span className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full border-2 border-[#F2C166]" />
          Next Standby Twin
        </span>
        <span className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#F87171]" />
          Burned 0-wei Vaults ({burnedCount})
        </span>
      </div>
    </div>
  );
}
