import React from 'react';

interface LogoProps {
  className?: string;
  textClassName?: string;
  showSubtitle?: boolean;
}

export function Logo({ className = '', textClassName = '', showSubtitle = true }: LogoProps) {
  return (
    <div className={`flex flex-col items-center justify-center bg-vapour-light ${className}`}>
      <span 
        className={`font-sans tracking-[0.1em] text-brand-dark-deep leading-none ${textClassName}`}
      >
        CRENN
      </span>
      {showSubtitle && (
        <span className="font-sans text-brand-dark-deep text-[10px] tracking-widest uppercase mt-2 opacity-80">
          Artisan Bakery &amp; Cafe
        </span>
      )}
    </div>
  );
}
