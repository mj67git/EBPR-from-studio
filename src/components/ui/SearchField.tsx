import React from 'react';
import { Search, X } from 'lucide-react';

/** Search box used by every list: icon, clear button, and Escape to clear */
export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  className = '',
  inputClassName = '',
  autoFocus,
  inputRef,
  onKeyDown,
  inputProps,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Accessible name; the placeholder when not given */
  label?: string;
  className?: string;
  inputClassName?: string;
  autoFocus?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  /** Extra attributes, e.g. the combobox roles of a result list */
  inputProps?: React.InputHTMLAttributes<HTMLInputElement>;
}) {
  return (
    <div className={`relative ${className}`}>
      <Search className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        {...inputProps}
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            onChange('');
            return;
          }
          onKeyDown?.(e);
        }}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        autoFocus={autoFocus}
        className={`field pr-9 ${value ? 'pl-8' : ''} [&::-webkit-search-cancel-button]:hidden ${inputClassName}`}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="absolute left-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
          aria-label="پاک کردن جستجو"
          title="پاک کردن جستجو"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
