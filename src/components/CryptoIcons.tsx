import React from 'react';

export function CciLogo({
  size = 'md',
  animated = false,
}: {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  animated?: boolean;
}) {
  const dims =
    size === 'xl'
      ? 'w-24 h-24'
      : size === 'lg'
        ? 'w-14 h-14'
        : size === 'md'
          ? 'w-10 h-10'
          : 'w-8 h-8';

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${dims} shrink-0 ${animated ? 'drop-shadow-[0_0_24px_rgba(212,175,55,0.45)]' : ''}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="cciGoldGrad" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F5E1A4" />
          <stop offset="50%" stopColor="#D4AF37" />
          <stop offset="100%" stopColor="#9A7518" />
        </linearGradient>
        <linearGradient id="cciObsidianGrad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#191B22" />
          <stop offset="100%" stopColor="#08090C" />
        </linearGradient>
      </defs>
      <polygon
        points="32,3 57,17.5 57,46.5 32,61 7,46.5 7,17.5"
        fill="url(#cciObsidianGrad)"
        stroke="url(#cciGoldGrad)"
        strokeWidth="2.4"
      />
      <polygon
        points="32,10 51,21 51,43 32,54 13,43 13,21"
        fill="none"
        stroke="url(#cciGoldGrad)"
        strokeOpacity="0.35"
        strokeWidth="1"
      />
      {/* Interlocking C-C-I institutional monogram */}
      <path
        d="M27.5 23.5C24.2 21.8 19.8 23.3 18.2 27.2C16.6 31.1 18.2 35.8 21.8 37.4C23.9 38.3 26.2 38 27.8 36.8"
        stroke="url(#cciGoldGrad)"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M40.5 23.5C37.2 21.8 32.8 23.3 31.2 27.2C29.6 31.1 31.2 35.8 34.8 37.4C36.9 38.3 39.2 38 40.8 36.8"
        stroke="url(#cciGoldGrad)"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M45.5 23V41"
        stroke="url(#cciGoldGrad)"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function CryptoAssetIcon({
  ticker,
  size = 36,
}: {
  ticker: string;
  size?: number;
}) {
  const upper = ticker.toUpperCase();

  if (upper === 'BTC') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="Bitcoin logo">
        <circle cx="20" cy="20" r="19" fill="#F7931A" />
        <g transform="rotate(14 20 20)">
          <path
            d="M22.8 18.6C24.3 17.9 25.1 16.6 24.8 14.9C24.4 12.7 22.4 11.9 19.9 11.7V9.1H18.1V11.6C17.6 11.6 17.1 11.6 16.6 11.7V9.1H14.8V11.7H11.5V13.6C11.5 13.6 12.8 13.6 12.8 13.6C13.5 13.6 13.7 14 13.7 14.4V24.9C13.7 25.3 13.4 25.7 12.8 25.7C12.8 25.7 11.5 25.7 11.5 25.7L11.1 27.8H14.8V30.5H16.6V27.9C17.1 27.9 17.6 27.9 18.1 27.9V30.5H19.9V27.8C23.1 27.6 25.4 26.5 25.8 23.5C26.1 21.1 24.9 19.4 22.8 18.6ZM16.7 13.7C18.2 13.7 21.2 13.5 21.2 15.8C21.2 18 18.2 17.9 16.7 17.9V13.7ZM16.7 25.7V20C18.5 20 22.1 19.7 22.1 22.8C22.1 25.7 18.5 25.7 16.7 25.7Z"
            fill="#FFFFFF"
          />
        </g>
      </svg>
    );
  }

  if (upper === 'ETH') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="Ethereum logo">
        <circle cx="20" cy="20" r="19" fill="#181C2E" stroke="#627EEA" strokeWidth="1.4" />
        <polygon points="20,7.5 12.2,20.3 20,24.9" fill="#8C9EFF" />
        <polygon points="20,7.5 27.8,20.3 20,24.9" fill="#627EEA" />
        <polygon points="20,26.6 12.2,22 20,32.5" fill="#8C9EFF" />
        <polygon points="20,26.6 27.8,22 20,32.5" fill="#4E66D0" />
        <polygon points="20,16.5 12.2,20.3 20,24.9" fill="#B6C2FF" fillOpacity="0.65" />
        <polygon points="20,16.5 27.8,20.3 20,24.9" fill="#3D52B5" fillOpacity="0.7" />
      </svg>
    );
  }

  if (upper === 'SOL') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="Solana logo">
        <defs>
          <linearGradient id="solGrad" x1="9" y1="30" x2="31" y2="10" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#9945FF" />
            <stop offset="50%" stopColor="#19FB9B" />
            <stop offset="100%" stopColor="#00D1FF" />
          </linearGradient>
        </defs>
        <circle cx="20" cy="20" r="19" fill="#0B0F17" stroke="#2A3348" strokeWidth="1.2" />
        <path d="M12.5 25.2H27.4L29.6 27.8H10.3L12.5 25.2Z" fill="url(#solGrad)" />
        <path d="M12.5 12.2H27.4L29.6 14.8H10.3L12.5 12.2Z" fill="url(#solGrad)" />
        <path d="M27.4 18.7H12.5L10.3 21.3H29.6L27.4 18.7Z" fill="url(#solGrad)" />
      </svg>
    );
  }

  if (upper === 'XRP') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="XRP logo">
        <circle cx="20" cy="20" r="19" fill="#10131A" stroke="#3B4254" strokeWidth="1.2" />
        <path
          d="M11 12H14.6L19.4 16.9C19.8 17.3 20.2 17.3 20.6 16.9L25.4 12H29L22.3 18.8C21 20.1 19 20.1 17.7 18.8L11 12Z"
          fill="#FFFFFF"
        />
        <path
          d="M29 28H25.4L20.6 23.1C20.2 22.7 19.8 22.7 19.4 23.1L14.6 28H11L17.7 21.2C19 19.9 21 19.9 22.3 21.2L29 28Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  // Fallback for future admin-configured assets (never USDT)
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label={`${upper} logo`}>
      <circle cx="20" cy="20" r="19" fill="#161820" stroke="#D4AF37" strokeWidth="1.5" />
      <text
        x="20"
        y="24"
        textAnchor="middle"
        fill="#D4AF37"
        fontSize="11"
        fontWeight="700"
        fontFamily="monospace"
      >
        {upper.slice(0, 4)}
      </text>
    </svg>
  );
}

export function GoogleOfficialLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96Z"
      />
    </svg>
  );
}

export function AppleOfficialLogo({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43Zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45Z" />
    </svg>
  );
}

export function BitcoinIcon({ size = 36 }: { size?: number }) {
  return <CryptoAssetIcon ticker="BTC" size={size} />;
}

export function EthereumIcon({ size = 36 }: { size?: number }) {
  return <CryptoAssetIcon ticker="ETH" size={size} />;
}

export function SolanaIcon({ size = 36 }: { size?: number }) {
  return <CryptoAssetIcon ticker="SOL" size={size} />;
}

export function XrpIcon({ size = 36 }: { size?: number }) {
  return <CryptoAssetIcon ticker="XRP" size={size} />;
}
