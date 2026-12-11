import { ImageResponse } from 'next/og';
import type { RwaCategory } from '@ravee/shared';
import { fetchBasketDetail } from '@/lib/api';
import { formatPercent } from '@/lib/format';

export const dynamic = 'force-dynamic';

const CATEGORY_COLORS: Record<RwaCategory, string> = {
  stocks: '#FF7A00',
  etfs: '#F5F2EB',
  treasuries: '#00DC82',
  commodities: '#F5B800',
};

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const decoded = decodeURIComponent(id);
  const basket = await fetchBasketDetail(decoded).catch(() => null);

  const name = basket?.name ?? 'Solana RWA Basket';
  const tagline = basket?.tagline || basket?.description || 'Weighted Solana real-world assets';
  const change24h = basket?.change_24h ?? null;
  const isUp = (change24h ?? 0) >= 0;
  const changeColor = change24h === null ? '#A1A7B3' : isUp ? '#00DC82' : '#FF3B5C';
  const changeText = change24h !== null ? `${formatPercent(change24h)} (24h)` : 'Live Composite';

  const legs = (basket?.legs ?? []).filter((l) => l.asset && l.weight_pct > 0);
  const totalWeight = legs.reduce((sum, l) => sum + l.weight_pct, 0) || 100;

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
          padding: '52px 60px',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          border: '1px solid rgba(255, 255, 255, 0.14)',
        }}
      >
        {/* Top Row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <svg width="42" height="42" viewBox="0 0 24 24" fill="none">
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
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span
                style={{
                  fontSize: '30px',
                  fontWeight: 700,
                  letterSpacing: '-0.03em',
                  color: '#F5F5F7',
                  lineHeight: 1,
                }}
              >
                ravee
              </span>
              <span
                style={{
                  fontSize: '14px',
                  color: '#7C8391',
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  marginTop: '4px',
                }}
              >
                Solana Blink
              </span>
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
              fontSize: '18px',
              color: '#D4D8E0',
            }}
          >
            <div
              style={{
                width: '9px',
                height: '9px',
                borderRadius: '999px',
                backgroundColor: '#FF7A00',
              }}
            />
            <span>{legs.length} assets</span>
          </div>
        </div>

        {/* Center: Basket Name + Change + Weight Bar + Leg Chips */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '760px' }}>
              <span
                style={{
                  fontSize: '68px',
                  fontWeight: 700,
                  letterSpacing: '-0.04em',
                  lineHeight: 1.02,
                  color: '#F5F5F7',
                }}
              >
                {name}
              </span>
              <span
                style={{
                  fontSize: '24px',
                  color: '#A1A7B3',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {tagline}
              </span>
            </div>
            <span
              style={{
                fontSize: '32px',
                fontWeight: 700,
                color: changeColor,
              }}
            >
              {changeText}
            </span>
          </div>

          {/* Horizontal Weight Bar */}
          {legs.length > 0 ? (
            <div
              style={{
                display: 'flex',
                width: '100%',
                height: '18px',
                backgroundColor: '#0B0C0E',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                overflow: 'hidden',
              }}
            >
              {legs.map((leg, idx) => {
                const pct = (leg.weight_pct / totalWeight) * 100;
                const color = leg.asset
                  ? CATEGORY_COLORS[leg.asset.category] ?? '#FF7A00'
                  : '#FF7A00';
                return (
                  <div
                    key={`${leg.coingecko_id}-${idx}`}
                    style={{
                      width: `${pct}%`,
                      height: '100%',
                      backgroundColor: color,
                      borderRight: idx < legs.length - 1 ? '2px solid #060607' : 'none',
                    }}
                  />
                );
              })}
            </div>
          ) : null}

          {/* Leg Pills */}
          {legs.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
              {legs.slice(0, 6).map((leg, idx) => {
                const color = leg.asset
                  ? CATEGORY_COLORS[leg.asset.category] ?? '#FF7A00'
                  : '#FF7A00';
                return (
                  <div
                    key={`${leg.coingecko_id}-chip-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px 16px',
                      backgroundColor: '#0B0C0E',
                      border: '1px solid rgba(255, 255, 255, 0.14)',
                      fontSize: '20px',
                    }}
                  >
                    <div
                      style={{
                        width: '10px',
                        height: '10px',
                        backgroundColor: color,
                      }}
                    />
                    <span style={{ color: '#F5F5F7', fontWeight: 700 }}>
                      {leg.asset?.symbol.toUpperCase()}
                    </span>
                    <span style={{ color: '#A1A7B3' }}>{Math.round(leg.weight_pct)}%</span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: '1px solid rgba(255, 255, 255, 0.12)',
            paddingTop: '24px',
            fontSize: '19px',
            color: '#A1A7B3',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
            <div style={{ display: 'flex', gap: '8px' }}>
              <span style={{ color: '#7C8391' }}>Pay</span>
              <span style={{ color: '#FF7A00', fontWeight: 700 }}>USDC / SOL</span>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <span style={{ color: '#7C8391' }}>Steps</span>
              <span style={{ color: '#F5F5F7', fontWeight: 700 }}>{legs.length} swaps</span>
            </div>
          </div>

          <span style={{ color: '#F5F5F7', fontWeight: 700 }}>ravee.app</span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=60, s-maxage=60',
      },
    }
  );
}
