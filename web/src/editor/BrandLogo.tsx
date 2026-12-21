import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
  iconOnly?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ compact = false, iconOnly = false }) => (
  <div
    className="brand-logo"
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 8,
      userSelect: 'none',
      whiteSpace: 'nowrap',
    }}
  >
    <svg
      width={compact ? 22 : 24}
      height={compact ? 22 : 24}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <defs>
        <linearGradient id="a5-blue" x1="2" y1="3" x2="18" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0095DB" />
          <stop offset="100%" stopColor="#006CA8" />
        </linearGradient>
        <linearGradient id="a5-green" x1="8" y1="21" x2="22" y2="6" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4F8F2B" />
          <stop offset="100%" stopColor="#7DC242" />
        </linearGradient>
      </defs>
      {/* Upper-left Active Blue rounded sweep */}
      <path
        d="M3 7C3 4.79086 4.79086 3 7 3H17.5C12.2 5.4 7.3 10.7 4.2 18.2C3.4 17.5 3 16.4 3 15.2V7Z"
        fill="url(#a5-blue)"
      />
      {/* Inner leaf vein */}
      <path
        d="M6.4 14.5C9.2 9.4 14.1 5.6 20.5 3.6C16.2 7.2 12.1 11.4 9.1 16.2C8.1 15.7 7.2 15.1 6.4 14.5Z"
        fill="#73B943"
      />
      {/* Lower-right Leaf Green sweep */}
      <path
        d="M5.4 20.4C9.5 14.6 14.6 10.4 20.8 7.5V17C20.8 19.2091 19.0091 21 16.8 21H7C6.4 21 5.85 20.8 5.4 20.4Z"
        fill="url(#a5-green)"
      />
    </svg>
    {!iconOnly && (
      <>
        <span
          style={{
            fontSize: compact ? 18 : 20,
            letterSpacing: '-0.5px',
            fontWeight: 600,
            color: '#0f172a',
            lineHeight: 1,
          }}
        >
          active<span style={{ color: '#008CD2', fontWeight: 800 }}>LABEL</span>
        </span>
        <span
          style={{
            fontSize: 10,
            fontWeight: 700,
            color: '#006CA8',
            background: '#E8F5FC',
            border: '1px solid #BBE2F6',
            padding: '2px 7px',
            borderRadius: 999,
            letterSpacing: '0.02em',
          }}
        >
          Studio
        </span>
      </>
    )}
  </div>
);
