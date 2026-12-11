import { ImageResponse } from 'next/og';
import { getCleanAssetDisplay } from '@ravee/shared';
import { fetchAssetDetail } from '@/lib/api';
import { CATEGORY_META, formatCompactUsd, formatPercent, formatPrice } from '@/lib/format';

export const dynamic = 'force-dynamic';

function buildSparklinePath(values: number[], width: number, height: number): string {
  if (values.length < 2) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const padY = 8;
  const usableH = height - padY * 2;

  return values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - padY - ((v - min) / range) * usableH;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const decoded = decodeURIComponent(id);
  const detail = await fetchAssetDetail(decoded).catch(() => null);
  const asset = detail?.asset ?? null;

  const clean = asset ? getCleanAssetDisplay(asset) : null;
  const symbol = clean?.displaySymbol ?? decoded.toUpperCase().slice(0, 10);
  const name = clean?.displayName ?? 'Solana Real-World Asset';
  const issuer = clean?.providerShort ?? 'Solana SPL';
  const categoryLabel = asset ? CATEGORY_META[asset.category]?.label ?? 'RWA' : 'RWA';

  const priceText = asset?.price_usd != null ? formatPrice(asset.price_usd) : 'Live Market';
  const change24h = asset?.price_change_24h ?? null;
  const isUp = (change24h ?? 0) >= 0;
  const changeColor = change24h === null ? '#A1A7B3' : isUp ? '#00DC82' : '#FF3B5C';
  const changeText = change24h !== null ? `${formatPercent(change24h)} (24h)` : '24/7 Solana';

  const liquidityText =
    asset?.dex_liquidity_usd && asset.dex_liquidity_usd > 0
      ? formatCompactUsd(asset.dex_liquidity_usd)
      : 'Jupiter Routed';
  const volText =
    asset?.volume_24h && asset.volume_24h > 0 ? formatCompactUsd(asset.volume_24h) : '24/7';

  const sparkData =
    Array.isArray(asset?.sparkline_7d) && asset.sparkline_7d.length > 2
      ? asset.sparkline_7d.filter((n) => Number.isFinite(n))
      : [];
  const sparkPath = buildSparklinePath(sparkData, 420, 128);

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
        {/* Header Bar */}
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
                backgroundColor: '#00DC82',
              }}
            />
            <span>{categoryLabel} · {issuer}</span>
          </div>
        </div>

        {/* Center Main Row: Asset Identity + Price + Sparkline */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            width: '100%',
            gap: '32px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '620px' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '18px' }}>
              <span
                style={{
                  fontSize: '76px',
                  fontWeight: 700,
                  letterSpacing: '-0.04em',
                  lineHeight: 1,
                  color: '#F5F5F7',
                }}
              >
                {symbol}
              </span>
              <span
                style={{
                  fontSize: '28px',
                  color: '#A1A7B3',
                  fontWeight: 500,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {name}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'baseline', gap: '20px', marginTop: '8px' }}>
              <span
                style={{
                  fontSize: '60px',
                  fontWeight: 700,
                  letterSpacing: '-0.03em',
                  color: '#F5F5F7',
                  lineHeight: 1,
                }}
              >
                {priceText}
              </span>
              <span
                style={{
                  fontSize: '26px',
                  fontWeight: 700,
                  color: changeColor,
                }}
              >
                {changeText}
              </span>
            </div>
          </div>

          {sparkPath ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-end',
                padding: '16px 20px',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                backgroundColor: '#0B0C0E',
              }}
            >
              <svg width="420" height="128" viewBox="0 0 420 128" fill="none">
                <path
                  d={sparkPath}
                  stroke={changeColor}
                  strokeWidth="3.5"
                  strokeLinecap="square"
                  strokeLinejoin="miter"
                  fill="none"
                />
              </svg>
              <span
                style={{
                  fontSize: '14px',
                  color: '#7C8391',
                  marginTop: '6px',
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                }}
              >
                7D
              </span>
            </div>
          ) : null}
        </div>

        {/* Footer Telemetry Strip */}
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '28px' }}>
            <div style={{ display: 'flex', gap: '8px' }}>
              <span style={{ color: '#7C8391' }}>Liquidity</span>
              <span style={{ color: '#F5F5F7', fontWeight: 700 }}>{liquidityText}</span>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <span style={{ color: '#7C8391' }}>24h Vol</span>
              <span style={{ color: '#F5F5F7', fontWeight: 700 }}>{volText}</span>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <span style={{ color: '#7C8391' }}>Pay</span>
              <span style={{ color: '#FF7A00', fontWeight: 700 }}>USDC / SOL</span>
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
