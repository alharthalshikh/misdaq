import React from 'react';
import './Button.css';
import { Spinner } from './Spinner';

export const Button = React.forwardRef(({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  fullWidth = false,
  startIcon,
  endIcon,
  children,
  className = '',
  ...rest
}, ref) => {
  const classes = [
    'bshar-button',
    `bshar-button--${variant}`,
    `bshar-button--${size}`,
    fullWidth ? 'bshar-button--full-width' : '',
    loading ? 'bshar-button--loading' : '',
    className
  ].filter(Boolean).join(' ');

  return (
    <button
      ref={ref}
      className={classes}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <span className="bshar-button__spinner-wrapper"><Spinner size="sm" color={variant === 'primary' ? 'white' : 'primary'} /></span>}
      {!loading && startIcon && <span className="bshar-button__icon bshar-button__icon--start">{startIcon}</span>}
      <span className="bshar-button__text">{children}</span>
      {!loading && endIcon && <span className="bshar-button__icon bshar-button__icon--end">{endIcon}</span>}
    </button>
  );
});

Button.displayName = 'Button';
