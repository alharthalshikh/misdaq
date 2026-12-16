import React from 'react';
import './Card.css';

export const Card = ({
  variant = 'default',
  padding = 'md',
  hover = false,
  className = '',
  children,
  header,
  footer,
  ...rest
}) => {
  const classes = [
    'bshar-card',
    `bshar-card--${variant}`,
    `bshar-card--p-${padding}`,
    hover ? 'bshar-card--hover' : '',
    className
  ].filter(Boolean).join(' ');

  return (
    <div className={classes} {...rest}>
      {header && <div className="bshar-card__header">{header}</div>}
      <div className="bshar-card__content">{children}</div>
      {footer && <div className="bshar-card__footer">{footer}</div>}
    </div>
  );
};
