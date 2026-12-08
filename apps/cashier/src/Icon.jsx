import React from 'react';
// Icons: Lucide (lucide.dev) v0.469.0, ISC license — bundled locally in icons.json.
// One shared open icon set for the whole Nour El Bahr system; no emoji glyphs.
import glyphs from './icons.json';

export default function Icon({ name, size = 20, strokeWidth = 2, className = '', style }) {
  const inner = glyphs[name] || glyphs.box;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      className={className} style={style}
      dangerouslySetInnerHTML={{ __html: inner }} />
  );
}
