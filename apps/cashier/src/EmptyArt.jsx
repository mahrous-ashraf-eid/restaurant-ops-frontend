import React from 'react';
// Flat vector empty-state illustrations, Nour El Bahr palette:
// deep green #0F4A32 · ivory #F3EEE2 · gold #A98A52 / #E8B62A · warm coral accent.
// Filled soft shapes (no pencil strokes); the same palette reads on light and dark themes.
const C = { green: '#0F4A32', ivory: '#F3EEE2', gold: '#A98A52', goldHi: '#E8B62A', coral: '#D96C47', lemon: '#F2C94C' };

function Tray() {
  return (
    <svg width="132" height="96" viewBox="0 0 132 96" fill="none" aria-hidden="true">
      <ellipse cx="66" cy="78" rx="52" ry="10" fill={C.gold} opacity=".35" />
      <rect x="14" y="56" width="104" height="18" rx="9" fill={C.ivory} stroke={C.gold} strokeWidth="2.5" />
      <path d="M38 44c8-10 24-16 36-12 10 3 16 10 20 12-4 2-10 9-20 12-12 4-28-2-36-12Z" fill={C.coral} />
      <path d="M38 44c-4-3-9-4-13-3 1 4 1 8 0 12 4 1 9 0 13-3" fill={C.coral} opacity=".85" />
      <circle cx="82" cy="42" r="2.6" fill={C.ivory} />
      <path d="M58 36c4 5 4 12 0 17" stroke={C.ivory} strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="30" cy="62" r="3.2" fill={C.green} />
      <circle cx="102" cy="62" r="3.2" fill={C.green} />
      <circle cx="96" cy="26" r="4" fill={C.lemon} opacity=".9" />
      <circle cx="104" cy="33" r="2.4" fill={C.goldHi} opacity=".8" />
    </svg>
  );
}

function Cloche() {
  return (
    <svg width="132" height="96" viewBox="0 0 132 96" fill="none" aria-hidden="true">
      <ellipse cx="66" cy="80" rx="50" ry="9" fill={C.gold} opacity=".35" />
      <rect x="20" y="68" width="92" height="7" rx="3.5" fill={C.gold} />
      <path d="M28 68a38 38 0 0 1 76 0Z" fill={C.green} />
      <path d="M40 68a26 26 0 0 1 20-25" stroke={C.ivory} strokeWidth="3" strokeLinecap="round" opacity=".5" />
      <rect x="62" y="24" width="8" height="8" rx="4" fill={C.goldHi} />
      <path d="M50 16c0-4 3-6 5-8" stroke={C.gold} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M66 12c0-4 3-6 5-8" stroke={C.gold} strokeWidth="2.5" strokeLinecap="round" opacity=".7" />
      <path d="M82 16c0-4 3-6 5-8" stroke={C.gold} strokeWidth="2.5" strokeLinecap="round" opacity=".45" />
    </svg>
  );
}

function Receipt() {
  return (
    <svg width="132" height="96" viewBox="0 0 132 96" fill="none" aria-hidden="true">
      <ellipse cx="66" cy="82" rx="44" ry="8" fill={C.gold} opacity=".35" />
      <path d="M42 14h48v60l-6-4-6 4-6-4-6 4-6-4-6 4-6-4-6 4Z" fill={C.ivory} stroke={C.gold} strokeWidth="2.5" />
      <rect x="52" y="26" width="28" height="5" rx="2.5" fill={C.green} />
      <rect x="52" y="38" width="20" height="4" rx="2" fill={C.gold} />
      <rect x="52" y="47" width="24" height="4" rx="2" fill={C.gold} opacity=".7" />
      <rect x="52" y="56" width="16" height="4" rx="2" fill={C.gold} opacity=".5" />
      <circle cx="94" cy="24" r="7" fill={C.coral} />
      <path d="M91 24l2.2 2.2L97 22" stroke={C.ivory} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const ARTS = { tray: Tray, cloche: Cloche, receipt: Receipt };
// Colorful demo illustrations (generated for the demo, see README). White rounded card keeps them clean on light + dark themes.
const ILLUS = { shrimp: 'shrimp', grilled: 'grilled-fish', fried: 'fried-fish', crab: 'crab-squid' };

function Illus({ name }) {
  return (
    <div style={{ background: '#fff', borderRadius: 'var(--fh-r-card)', padding: 10, boxShadow: 'var(--fh-shadow)', border: '1px solid var(--line)' }}>
      <img src={`/art/${ILLUS[name]}.webp`} width="132" height="132" alt="" style={{ display: 'block', borderRadius: 'var(--fh-r-card)' }} />
    </div>
  );
}

export default function EmptyArt({ kind = 'tray', caption }) {
  const isIllus = !!ILLUS[kind];
  const Art = ARTS[kind] || Tray;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '18px 0 8px', opacity: .95 }}>
      {isIllus ? <Illus name={kind} /> : <Art />}
      {caption && <div style={{ color: 'var(--muted)', fontSize: 'var(--fh-fs-15)', fontWeight: 600 }}>{caption}</div>}
    </div>
  );
}
