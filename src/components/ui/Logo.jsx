import React from 'react';

const sizeMap = {
  sm: { icon: 24, fontSize: '1.125rem' },
  md: { icon: 32, fontSize: '1.5rem' },
  lg: { icon: 48, fontSize: '2.25rem' }
};

export const Logo = ({ size = 'md', showText = true, className = '' }) => {
  const currentSize = sizeMap[size];

  return (
    <div className={`bshar-logo ${className}`} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
      <svg 
        width={currentSize.icon} 
        height={currentSize.icon} 
        viewBox="0 0 24 24" 
        fill="none" 
        xmlns="http://www.w3.org/2000/svg"
        style={{
          filter: 'drop-shadow(0 0 8px rgba(16, 185, 129, 0.4))',
          transition: 'all var(--transition-normal)'
        }}
        className="bshar-logo-icon"
      >
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" stroke="url(#logo-gradient)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M9 12l2 2 4-4" stroke="url(#logo-gradient)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
        <defs>
          <linearGradient id="logo-gradient" x1="4" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse">
            <stop stopColor="#0d9488" />
            <stop offset="1" stopColor="#10b981" />
          </linearGradient>
        </defs>
      </svg>
      {showText && (
        <span 
          style={{ 
            fontWeight: 800, 
            fontSize: currentSize.fontSize,
            background: 'linear-gradient(135deg, #0d9488, #10b981)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            letterSpacing: '0.05em'
          }}
        >
          مِصداق
        </span>
      )}
    </div>
  );
};
