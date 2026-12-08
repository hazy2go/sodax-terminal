import { ImageResponse } from 'next/og';

export const alt = 'SODAX Terminal: every chain, every stock, one terminal';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const CHERRY = '#ea5098';

export default async function OG() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: '#0b0b0a', color: '#f3f1ea', padding: 72, fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <svg width="44" height="44" viewBox="0 0 24 24">
            <rect width="24" height="24" rx="2" fill={CHERRY} />
            <path d="M5 12h14" stroke="#fff" strokeWidth="1.6" />
            <circle cx="5.2" cy="12" r="2.4" fill={CHERRY} stroke="#fff" strokeWidth="1.6" />
            <circle cx="18.8" cy="12" r="2.4" fill={CHERRY} stroke="#fff" strokeWidth="1.6" />
            <rect x="9.6" y="9.6" width="4.8" height="4.8" fill="#fff" />
          </svg>
          <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: -0.5, display: 'flex', gap: 10 }}>
            SODAX <span style={{ color: '#a6a399', fontWeight: 400 }}>Terminal</span>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto', fontSize: 104, fontWeight: 700, letterSpacing: -5, lineHeight: 0.95 }}>
          <span>Every chain.</span>
          <span>Every stock.</span>
          <span style={{ color: CHERRY }}>One terminal.</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18, marginTop: 48, fontSize: 24, color: '#a6a399' }}>
          <span>Source</span>
          <span style={{ height: 2, width: 220, background: CHERRY }} />
          <span style={{ width: 16, height: 16, background: CHERRY }} />
          <span style={{ height: 2, width: 220, background: CHERRY }} />
          <span>Destination</span>
          <span style={{ marginLeft: 'auto' }}>Built on the SODAX API</span>
        </div>
      </div>
    ),
    size,
  );
}
