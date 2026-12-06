import React from 'react';

// Logo + HEROMODS wordmark with an UPDATER tag.
export default function Brand({ size = 30 }) {
  return (
    <span className="brand">
      <img src="/logo.png" alt="" width={size} height={size} />
      <span className="wm"><b>HEROMODS</b><i>Updater</i></span>
    </span>
  );
}
