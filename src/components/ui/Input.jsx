import React, { useState } from 'react';
import './Input.css';

export const Input = React.forwardRef(({
  label,
  error,
  helperText,
  startIcon,
  endIcon,
  type = 'text',
  className = '',
  disabled,
  ...rest
}, ref) => {
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === 'password';
  const inputType = isPassword && showPassword ? 'text' : type;

  const togglePassword = () => setShowPassword(!showPassword);

  return (
    <div className={`bshar-input-group ${disabled ? 'bshar-input-group--disabled' : ''} ${error ? 'bshar-input-group--error' : ''} ${className}`}>
      {label && <label className="bshar-input-label">{label}</label>}
      <div className="bshar-input-wrapper">
        {startIcon && <span className="bshar-input-icon bshar-input-icon--start">{startIcon}</span>}
        <input
          ref={ref}
          type={inputType}
          className={`bshar-input ${startIcon ? 'has-start-icon' : ''} ${endIcon || isPassword ? 'has-end-icon' : ''}`}
          disabled={disabled}
          {...rest}
        />
        {endIcon && !isPassword && <span className="bshar-input-icon bshar-input-icon--end">{endIcon}</span>}
        {isPassword && (
          <button type="button" className="bshar-input-icon bshar-input-icon--end bshar-password-toggle" onClick={togglePassword} aria-label="Toggle password visibility">
            {showPassword ? (
              <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" /></svg>
            ) : (
              <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
            )}
          </button>
        )}
      </div>
      {error && <span className="bshar-input-error">{error}</span>}
      {helperText && !error && <span className="bshar-input-helper">{helperText}</span>}
    </div>
  );
});

Input.displayName = 'Input';
