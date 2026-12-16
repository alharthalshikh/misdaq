import React from 'react';
import './Badge.css';

export const Badge = ({
  variant = 'neutral',
  size = 'md',
  dot = false,
  pulse = false,
  className = '',
  children
}) => {
  const classes = [
    'bshar-badge',
    `bshar-badge--${variant}`,
    `bshar-badge--${size}`,
    pulse ? 'bshar-badge--pulse' : '',
    className
  ].filter(Boolean).join(' ');

  return (
    <span className={classes}>
      {dot && <span className="bshar-badge__dot" />}
      {children}
    </span>
  );
};
