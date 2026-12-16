import React from 'react';
import './Spinner.css';

export const Spinner = ({ size = 'md', color = 'primary', className = '' }) => {
  const classes = [
    'bshar-spinner',
    `bshar-spinner--${size}`,
    `bshar-spinner--${color}`,
    className
  ].filter(Boolean).join(' ');

  return (
    <svg className={classes} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle className="bshar-spinner__track" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="bshar-spinner__head" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
    </svg>
  );
};
