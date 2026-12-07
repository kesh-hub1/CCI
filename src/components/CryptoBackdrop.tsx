import React from 'react';
import { BitcoinIcon, EthereumIcon, SolanaIcon, XrpIcon } from './CryptoIcons';

interface CryptoBackdropProps {
  intensity?: 'intro' | 'auth';
}

const CANDLES = [
  { x: 38, wickTop: 220, bodyTop: 245, bodyH: 46, wickBot: 308, bull: true, delay: '0s' },
  { x: 76, wickTop: 205, bodyTop: 224, bodyH: 38, wickBot: 282, bull: false, delay: '0.4s' },
  { x: 114, wickTop: 190, bodyTop: 208, bodyH: 54, wickBot: 278, bull: true, delay: '0.8s' },
  { x: 152, wickTop: 175, bodyTop: 196, bodyH: 42, wickBot: 256, bull: true, delay: '1.1s' },
  { x: 190, wickTop: 188, bodyTop: 210, bodyH: 36, wickBot: 266, bull: false, delay: '0.3s' },
  { x: 228, wickTop: 162, bodyTop: 180, bodyH: 58, wickBot: 254, bull: true, delay: '1.5s' },
  { x: 266, wickTop: 150, bodyTop: 170, bodyH: 44, wickBot: 232, bull: true, delay: '0.7s' },
  { x: 304, wickTop: 168, bodyTop: 184, bodyH: 32, wickBot: 236, bull: false, delay: '1.8s' },
  { x: 342, wickTop: 142, bodyTop: 162, bodyH: 50, wickBot: 228, bull: true, delay: '0.2s' },
  { x: 380, wickTop: 130, bodyTop: 148, bodyH: 42, wickBot: 210, bull: true, delay: '1.3s' },
  { x: 418, wickTop: 144, bodyTop: 160, bodyH: 34, wickBot: 214, bull: false, delay: '0.9s' },
  { x: 456, wickTop: 118, bodyTop: 138, bodyH: 54, wickBot: 206, bull: true, delay: '1.6s' },
  { x: 494, wickTop: 108, bodyTop: 126, bodyH: 44, wickBot: 190, bull: true, delay: '0.5s' },
  { x: 532, wickTop: 120, bodyTop: 140, bodyH: 36, wickBot: 196, bull: false, delay: '1.2s' },
  { x: 570, wickTop: 94, bodyTop: 112, bodyH: 56, wickBot: 184, bull: true, delay: '0.6s' },
  { x: 608, wickTop: 84, bodyTop: 104, bodyH: 48, wickBot: 170, bull: true, delay: '1.4s' },
];

export const CryptoBackdrop: React.FC<CryptoBackdropProps> = ({ intensity = 'intro' }) => {
  const chartOpacity = intensity === 'intro' ? 'opacity-30' : 'opacity-20';
  const badgeOpacity = intensity === 'intro' ? 'opacity-65' : 'opacity-40';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden select-none bg-[#070709]"
    >
      {/* Subtle golden obsidian radial ambient glow */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 75% 55% at 50% 10%, rgba(212,175,55,0.12), transparent 65%), radial-gradient(ellipse 60% 45% at 85% 85%, rgba(212,175,55,0.07), transparent 70%), radial-gradient(ellipse 50% 40% at 15% 75%, rgba(255,255,255,0.03), transparent 70%)',
        }}
      />

      {/* Precision subtle grid */}
      <div
        className="absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(212,175,55,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.18) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />

      {/* Animated SVG market wave & candlesticks (abstract geometry, no fabricated prices) */}
      <div className={`absolute inset-x-0 bottom-0 h-[68vh] min-h-[420px] ${chartOpacity}`}>
        <svg
          viewBox="0 0 660 340"
          preserveAspectRatio="none"
          className="h-full w-[112%] max-w-none cci-wave-slide"
        >
          <defs>
            <linearGradient id="cciWaveFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#D4AF37" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="cciLineStroke" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#9D7F25" stopOpacity="0.25" />
              <stop offset="50%" stopColor="#F5E1A4" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#D4AF37" stopOpacity="0.4" />
            </linearGradient>
          </defs>

          {/* Horizontal structural chart guides */}
          <line x1="0" y1="90" x2="660" y2="90" stroke="rgba(255,255,255,0.08)" strokeDasharray="4 6" />
          <line x1="0" y1="165" x2="660" y2="165" stroke="rgba(212,175,55,0.12)" strokeDasharray="4 6" />
          <line x1="0" y1="240" x2="660" y2="240" stroke="rgba(255,255,255,0.08)" strokeDasharray="4 6" />

          {/* Smooth area curve */}
          <path
            d="M 0 278 C 75 245, 130 205, 200 218 C 270 230, 315 150, 395 156 C 470 162, 520 112, 660 82 L 660 340 L 0 340 Z"
            fill="url(#cciWaveFill)"
          />
          <path
            d="M 0 278 C 75 245, 130 205, 200 218 C 270 230, 315 150, 395 156 C 470 162, 520 112, 660 82"
            fill="none"
            stroke="url(#cciLineStroke)"
            strokeWidth="2.2"
          />

          {/* Candlesticks */}
          {CANDLES.map((c) => (
            <g
              key={c.x}
              className="cci-candle-pulse"
              style={{ animationDelay: c.delay }}
            >
              <line
                x1={c.x}
                y1={c.wickTop}
                x2={c.x}
                y2={c.wickBot}
                stroke={c.bull ? '#F5E1A4' : 'rgba(255,255,255,0.45)'}
                strokeWidth="1.4"
              />
              <rect
                x={c.x - 6}
                y={c.bodyTop}
                width="12"
                height={c.bodyH}
                rx="2"
                fill={c.bull ? 'rgba(212,175,55,0.65)' : 'rgba(245,245,247,0.22)'}
                stroke={c.bull ? '#F5E1A4' : 'rgba(245,245,247,0.48)'}
                strokeWidth="0.9"
              />
            </g>
          ))}
        </svg>
      </div>

      {/* Floating supported crypto symbols (BTC, ETH, SOL, XRP) */}
      <div className={`hidden sm:block ${badgeOpacity}`}>
        <div
          className="cci-float-slow absolute left-[6%] top-[18%] flex items-center gap-2 rounded-xl border border-[#D4AF37]/25 bg-[#101116]/75 px-3 py-2 backdrop-blur-sm"
          style={{ animationDelay: '0s' }}
        >
          <BitcoinIcon size={20} />
          <span className="font-mono text-[11px] font-semibold tracking-wider text-[#F5E1A4]">BTC</span>
        </div>

        <div
          className="cci-float-reverse absolute right-[8%] top-[22%] flex items-center gap-2 rounded-xl border border-white/15 bg-[#101116]/75 px-3 py-2 backdrop-blur-sm"
          style={{ animationDelay: '1.2s' }}
        >
          <EthereumIcon size={20} />
          <span className="font-mono text-[11px] font-semibold tracking-wider text-white/90">ETH</span>
        </div>

        <div
          className="cci-float-slow absolute left-[9%] bottom-[22%] flex items-center gap-2 rounded-xl border border-white/15 bg-[#101116]/75 px-3 py-2 backdrop-blur-sm"
          style={{ animationDelay: '2.1s' }}
        >
          <SolanaIcon size={20} />
          <span className="font-mono text-[11px] font-semibold tracking-wider text-white/90">SOL</span>
        </div>

        <div
          className="cci-float-reverse absolute right-[10%] bottom-[26%] flex items-center gap-2 rounded-xl border border-[#D4AF37]/25 bg-[#101116]/75 px-3 py-2 backdrop-blur-sm"
          style={{ animationDelay: '0.7s' }}
        >
          <XrpIcon size={20} />
          <span className="font-mono text-[11px] font-semibold tracking-wider text-[#F5E1A4]">XRP</span>
        </div>
      </div>

      {/* Abstract live-chat environment bubbles (no fake conversations or simulated quotes) */}
      <div className={`hidden md:block ${intensity === 'intro' ? 'opacity-60' : 'opacity-35'}`}>
        <div
          className="cci-bubble-drift absolute right-[5%] top-[44%] flex items-center gap-1.5 rounded-2xl rounded-br-sm border border-[#D4AF37]/30 bg-[#14151C]/80 px-3.5 py-2.5 shadow-lg backdrop-blur-sm"
          style={{ animationDelay: '0.5s' }}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-[#D4AF37] animate-pulse" />
          <span className="h-1.5 w-1.5 rounded-full bg-[#F5E1A4] animate-pulse" style={{ animationDelay: '0.2s' }} />
          <span className="h-1.5 w-1.5 rounded-full bg-white/75 animate-pulse" style={{ animationDelay: '0.4s' }} />
        </div>

        <div
          className="cci-bubble-drift absolute left-[5%] top-[48%] flex items-center gap-2 rounded-2xl rounded-bl-sm border border-white/15 bg-[#101116]/80 px-3 py-2 backdrop-blur-sm"
          style={{ animationDelay: '2.4s' }}
        >
          <span className="h-2 w-2 rounded-full bg-[#D4AF37]/80" />
          <span className="h-1.5 w-12 rounded-full bg-white/20" />
          <span className="h-1.5 w-7 rounded-full bg-[#D4AF37]/35" />
        </div>
      </div>

      {/* Subtle gold shimmer divider at top */}
      <div className="cci-shimmer-line absolute inset-x-0 top-0 h-[1px] opacity-60" />
    </div>
  );
};
