import { ImageResponse } from 'next/og';

export const alt = 'Ravee · Solana Real-World Markets';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: '#060607',
          color: '#F5F5F7',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '64px 72px',
          position: 'relative',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          border: '1px solid rgba(255, 255, 255, 0.12)',
        }}
      >
        {/* Top Row: Ravee Mark + Wordmark + Solana Badge */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none">
              <rect x="0" y="0" width="24" height="24" fill="#FF7A00" />
              <g transform="translate(12 12) scale(0.84) translate(-12 -12)">
                <g stroke="#060607" strokeWidth="1.8" strokeLinecap="butt">
                  <line x1="12" y1="1.5" x2="12" y2="4.8" />
                  <line x1="12" y1="19.2" x2="12" y2="22.5" />
                  <line x1="1.5" y1="12" x2="4.8" y2="12" />
                  <line x1="19.2" y1="12" x2="22.5" y2="12" />
                  <line x1="17.1" y1="6.9" x2="19.2" y2="4.8" />
                  <line x1="17.1" y1="17.1" x2="19.2" y2="19.2" />
                  <line x1="6.9" y1="17.1" x2="4.8" y2="19.2" />
                  <line x1="6.9" y1="6.9" x2="4.8" y2="4.8" />
                </g>
                <circle cx="12" cy="12" r="4.9" fill="#060607" />
                <circle cx="13.5" cy="10.5" r="1.25" fill="#FF7A00" />
              </g>
            </svg>
            <div
              style={{
                fontSize: '36px',
                fontWeight: 700,
                letterSpacing: '-0.03em',
                color: '#F5F5F7',
              }}
            >
              ravee
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '10px 18px',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              backgroundColor: '#0B0C0E',
              fontSize: '20px',
              color: '#A1A7B3',
            }}
          >
            <div
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '999px',
                backgroundColor: '#00DC82',
              }}
            />
            <span>Solana Mainnet · 24/7</span>
          </div>
        </div>

        {/* Center Headline */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            marginTop: '16px',
          }}
        >
          <div
            style={{
              fontSize: '74px',
              fontWeight: 700,
              lineHeight: 1.02,
              letterSpacing: '-0.04em',
              color: '#F5F5F7',
              maxWidth: '920px',
            }}
          >
            Solana Real-World Markets
          </div>
          <div
            style={{
              fontSize: '28px',
              lineHeight: 1.4,
              color: '#A1A7B3',
              maxWidth: '820px',
            }}
          >
            US stocks, ETFs, treasuries, and gold on Solana. Compare issuers, pool depth, and trade 24/7.
          </div>
        </div>

        {/* Bottom OP-1 Vector Oscilloscope Trace */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            width: '100%',
          }}
        >
          <svg width="1056" height="84" viewBox="0 0 1056 84" fill="none">
            <line
              x1="0"
              y1="42"
              x2="1056"
              y2="42"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="1"
              strokeDasharray="4 8"
            />
            <path
              d="M0 58 L84 44 L168 50 L252 28 L336 36 L420 62 L504 40 L588 18 L672 34 L756 54 L840 24 L924 38 L1056 14"
              stroke="#FF7A00"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="840" cy="24" r="7" stroke="#FF7A00" strokeWidth="2.5" fill="#060607" />
            <circle cx="840" cy="24" r="3" fill="#F5F2EB" />
          </svg>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '18px',
              color: '#7C8391',
            }}
          >
            <span>Stocks · ETFs · Treasuries · Gold</span>
            <span>Powered by CoinGecko Pro &amp; GeckoTerminal</span>
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
