import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Globe,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { toPersianDigits } from '../utils/pagination';
import {
  formatGregorianDate,
  formatShamsiDate,
  formatShamsiHumanReadable,
  getJalaliMonthLength,
  getJalaliWeekdayIndex,
  getTodayJalaliParts,
  jalaliToGregorian,
  parseShamsiString,
  SHAMSI_MONTHS,
  SHAMSI_WEEKDAYS_SHORT,
} from '../utils/shamsiDate';

export interface ShamsiDatePickerProps {
  value?: string;
  onChange: (shamsiDate: string, gregorianDate: string, shamsiYear: string) => void;
  placeholder?: string;
  allowClear?: boolean;
  showGregorianSubtext?: boolean;
  compact?: boolean;
  accentColor?: 'blue' | 'teal';
  label?: string;
  /** Id of the button, so a form can point at it (focus the first invalid field) */
  id?: string;
  /** Marks the date as one the user has to fix */
  invalid?: boolean;
  /** Id of the message that explains the problem */
  describedBy?: string;
  /** Opens the calendar as soon as the field appears (an edit button that shows it) */
  defaultOpen?: boolean;
  /** Called when the calendar closes, with or without a date chosen */
  onClose?: () => void;
}

const AVAILABLE_YEARS = Array.from({ length: 16 }, (_, i) => 1398 + i); // 1398 to 1413

export const ShamsiDatePicker: React.FC<ShamsiDatePickerProps> = ({
  value,
  onChange,
  placeholder = 'انتخاب تاریخ شمسی…',
  allowClear = false,
  showGregorianSubtext = false,
  compact = false,
  accentColor = 'blue',
  label,
  id,
  invalid = false,
  describedBy,
  defaultOpen = false,
  onClose,
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const wasOpen = useRef(isOpen);
  useEffect(() => {
    if (wasOpen.current && !isOpen) onClose?.();
    wasOpen.current = isOpen;
  }, [isOpen, onClose]);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const parsedCurrent = useMemo(() => parseShamsiString(value), [value]);
  const todayParts = useMemo(() => getTodayJalaliParts(), []);

  const [viewYear, setViewYear] = useState<number>(
    parsedCurrent?.jy || todayParts.jy
  );
  const [viewMonth, setViewMonth] = useState<number>(
    parsedCurrent?.jm || todayParts.jm
  );
  const [selectedDay, setSelectedDay] = useState<number>(
    parsedCurrent?.jd || todayParts.jd
  );

  // Reset draft selection whenever the picker opens or the committed value changes
  useEffect(() => {
    const p = parseShamsiString(value) || getTodayJalaliParts();
    setViewYear(p.jy);
    setViewMonth(p.jm);
    setSelectedDay(p.jd);
  }, [value, isOpen]);

  // Calculate position for portal popover
  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popoverWidth = 320;
    // The calendar's real height once it is on screen (before that, an estimate); it never
    // grows past the screen, where it scrolls instead
    const popoverHeight = Math.min(popoverRef.current?.offsetHeight || 390, window.innerHeight - 24);

    // Under the field; above it when there is no room below; otherwise as low as it still fits
    let top = rect.bottom + 6;
    if (top + popoverHeight > window.innerHeight - 12) {
      const above = rect.top - popoverHeight - 6;
      top = above >= 12 ? above : Math.max(12, window.innerHeight - 12 - popoverHeight);
    }

    // Align right edge with trigger in RTL if possible, keeping inside viewport
    let left = rect.right - popoverWidth;
    if (left < 12) {
      left = Math.min(rect.left, window.innerWidth - popoverWidth - 12);
    }
    if (left + popoverWidth > window.innerWidth - 12) {
      left = window.innerWidth - popoverWidth - 12;
    }

    setPopoverCoords({ top, left: Math.max(12, left) });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    // Again once the calendar is drawn, now with its real height
    const frame = requestAnimationFrame(updatePosition);

    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    const handleScrollOrResize = () => {
      updatePosition();
    };

    // Escape closes the calendar only, not the dialog around the field
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setIsOpen(false);
    };

    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape, true);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape, true);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen]);

  const daysInCurrentMonth = useMemo(
    () => getJalaliMonthLength(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const firstDayWeekdayIdx = useMemo(
    () => getJalaliWeekdayIndex(viewYear, viewMonth, 1),
    [viewYear, viewMonth]
  );

  // Clamp selectedDay if user switches to a shorter month
  const clampedDay = Math.min(selectedDay, daysInCurrentMonth);

  // Live preview of Gregorian equivalent for the currently active selection inside picker
  const activeGregorianStr = useMemo(() => {
    const { gy, gm, gd } = jalaliToGregorian(viewYear, viewMonth, clampedDay);
    return formatGregorianDate(gy, gm, gd);
  }, [viewYear, viewMonth, clampedDay]);

  // Gregorian string of the committed value
  const committedGregorianStr = useMemo(() => {
    if (!parsedCurrent) return '';
    const { gy, gm, gd } = jalaliToGregorian(
      parsedCurrent.jy,
      parsedCurrent.jm,
      parsedCurrent.jd
    );
    return formatGregorianDate(gy, gm, gd);
  }, [parsedCurrent]);

  const commitDate = (jy: number, jm: number, jd: number, closeAfter = true) => {
    const validDay = Math.min(jd, getJalaliMonthLength(jy, jm));
    setViewYear(jy);
    setViewMonth(jm);
    setSelectedDay(validDay);

    const shamsiStr = formatShamsiDate(jy, jm, validDay);
    const { gy, gm, gd } = jalaliToGregorian(jy, jm, validDay);
    const gregorianStr = formatGregorianDate(gy, gm, gd);

    onChange(shamsiStr, gregorianStr, String(jy));
    if (closeAfter) {
      setIsOpen(false);
    }
  };

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      setViewMonth(12);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewMonth(1);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectToday = () => {
    const today = getTodayJalaliParts();
    setViewYear(today.jy);
    setViewMonth(today.jm);
    setSelectedDay(today.jd);
  };

  const handleClear = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    onChange('', '', '');
    setIsOpen(false);
  };

  const borderFocusClass =
    accentColor === 'teal'
      ? 'hover:border-teal-600 focus:border-teal-700'
      : 'hover:border-brand-600 focus:border-brand-700';

  return (
    <div className="relative w-full" dir="rtl">
      <div className="flex items-center gap-1">
        <button
          ref={triggerRef}
          id={id}
          type="button"
          aria-label={label}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onClick={() => setIsOpen((prev) => !prev)}
          className={`flex-1 min-w-0 flex items-center justify-between gap-2 bg-white border ${invalid ? 'border-red-600' : 'border-slate-300'} ${borderFocusClass} rounded-lg transition-colors cursor-pointer text-start ${
            compact ? 'min-h-9 px-2 py-1 text-xs' : 'min-h-9 px-2.5 py-1.5 text-xs'
          } ${isOpen ? 'ring-2 ring-brand-500/20 border-brand-700' : ''}`}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <Calendar
              aria-hidden="true"
              className={`w-3.5 h-3.5 shrink-0 ${
                value
                  ? accentColor === 'teal'
                    ? 'text-teal-700'
                    : 'text-brand-800'
                  : 'text-slate-600'
              }`}
            />
            {value ? (
              <span className="font-mono-num font-bold text-slate-900 truncate">
                {value}
              </span>
            ) : (
              <span className="text-slate-600 font-normal truncate">{placeholder}</span>
            )}
          </span>
        </button>
        {value && allowClear && (
          <button
            type="button"
            onClick={handleClear}
            className="shrink-0 grid place-items-center w-8 h-9 text-slate-500 hover:text-red-700 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
            aria-label="پاک کردن تاریخ"
            title="پاک کردن تاریخ"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Optional Automatic Gregorian Equivalent Subtext */}
      {showGregorianSubtext && committedGregorianStr && (
        <div className="mt-1 flex items-center justify-between text-xs text-slate-600 bg-brand-50/70 border border-brand-200/70 rounded-lg px-2 py-0.5">
          <span className="flex items-center gap-1 font-semibold text-brand-900">
            <Globe className="w-3 h-3 text-brand-700" aria-hidden="true" />
            <span>تاریخ میلادی صفحه اول:</span>
          </span>
          <span className="font-mono-num font-bold text-brand-900" dir="ltr">
            {committedGregorianStr}
          </span>
        </div>
      )}

      {/* Portal Calendar Popover */}
      {isOpen &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              top: `${popoverCoords.top}px`,
              left: `${popoverCoords.left}px`,
              width: '320px',
              maxHeight: 'calc(100dvh - 24px)',
              overflowY: 'auto',
              zIndex: 9999,
            }}
            dir="rtl"
            className="bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden select-none text-slate-900"
          >
            {/* Top Header: Direct Day / Month / Year Selectors */}
            <div className="bg-slate-900 text-white p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-brand-200">
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>انتخابگر تاریخ شمسی و محاسبه میلادی</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="بستن"
                  className="text-slate-300 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* 3-Column Instant Selector: Day / Month / Year */}
              <div className="grid grid-cols-3 gap-1.5 text-xs">
                {/* Day Select */}
                <div>
                  <label className="block text-xs text-slate-300 mb-0.5">روز:</label>
                  <select
                    value={clampedDay}
                    onChange={(e) => {
                      const d = Number(e.target.value);
                      setSelectedDay(d);
                    }}
                    className="w-full bg-slate-800 text-white border border-slate-700 focus:border-brand-400 rounded-lg px-2 py-1 font-mono-num font-bold outline-none cursor-pointer"
                  >
                    {Array.from({ length: daysInCurrentMonth }, (_, i) => i + 1).map(
                      (d) => (
                        <option key={d} value={d}>
                          {toPersianDigits(d)}
                        </option>
                      )
                    )}
                  </select>
                </div>

                {/* Month Select */}
                <div>
                  <label className="block text-xs text-slate-300 mb-0.5">ماه:</label>
                  <select
                    value={viewMonth}
                    onChange={(e) => {
                      const m = Number(e.target.value);
                      const maxD = getJalaliMonthLength(viewYear, m);
                      setViewMonth(m);
                      setSelectedDay((d) => Math.min(d, maxD));
                    }}
                    className="w-full bg-slate-800 text-white border border-slate-700 focus:border-brand-400 rounded-lg px-1.5 py-1 font-bold outline-none cursor-pointer"
                  >
                    {SHAMSI_MONTHS.map((m) => (
                      <option key={m.number} value={m.number}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Year Select */}
                <div>
                  <label className="block text-xs text-slate-300 mb-0.5">سال:</label>
                  <select
                    value={viewYear}
                    onChange={(e) => {
                      const y = Number(e.target.value);
                      const maxD = getJalaliMonthLength(y, viewMonth);
                      setViewYear(y);
                      setSelectedDay((d) => Math.min(d, maxD));
                    }}
                    className="w-full bg-slate-800 text-white border border-slate-700 focus:border-brand-400 rounded-lg px-2 py-1 font-mono-num font-bold outline-none cursor-pointer"
                  >
                    {AVAILABLE_YEARS.map((y) => (
                      <option key={y} value={y}>
                        {toPersianDigits(y)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Month Navigation Strip */}
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer"
                title="ماه قبل"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <div className="text-xs font-bold text-slate-900">
                {SHAMSI_MONTHS.find((m) => m.number === viewMonth)?.name}{' '}
                {toPersianDigits(viewYear)}
              </div>

              <button
                type="button"
                onClick={handleNextMonth}
                className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer"
                title="ماه بعد"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>

            {/* 7-Column Calendar Grid */}
            <div className="p-3">
              {/* Weekday Headers */}
              <div className="grid grid-cols-7 gap-1 mb-1.5 text-center">
                {SHAMSI_WEEKDAYS_SHORT.map((wd, idx) => (
                  <div
                    key={wd}
                    className={`text-xs font-bold py-0.5 ${
                      idx === 6 ? 'text-red-500' : 'text-slate-600'
                    }`}
                  >
                    {wd}
                  </div>
                ))}
              </div>

              {/* Days Grid */}
              <div className="grid grid-cols-7 gap-1">
                {/* Leading blank cells */}
                {Array.from({ length: firstDayWeekdayIdx }).map((_, idx) => (
                  <div key={`empty-${idx}`} className="h-8" />
                ))}

                {/* Month days */}
                {Array.from({ length: daysInCurrentMonth }, (_, i) => i + 1).map(
                  (day) => {
                    const isSelected =
                      parsedCurrent &&
                      parsedCurrent.jy === viewYear &&
                      parsedCurrent.jm === viewMonth &&
                      parsedCurrent.jd === day;
                    const isActivePreview = clampedDay === day;
                    const isToday =
                      todayParts.jy === viewYear &&
                      todayParts.jm === viewMonth &&
                      todayParts.jd === day;
                    const isFriday = (firstDayWeekdayIdx + day - 1) % 7 === 6;

                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => setSelectedDay(day)}
                        aria-pressed={isActivePreview}
                        className={`h-8 rounded-lg text-xs font-mono-num font-bold transition-colors flex items-center justify-center cursor-pointer ${
                          isActivePreview
                            ? 'bg-brand-900 text-white shadow-xs scale-105'
                            : isSelected
                            ? 'bg-brand-100 text-brand-900 border border-brand-400'
                            : isToday
                            ? 'bg-brand-50 text-brand-900 border border-brand-300'
                            : isFriday
                            ? 'text-red-600 hover:bg-red-50'
                            : 'text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        {toPersianDigits(day)}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* Live Selected Date & Auto-Calculated Gregorian Equivalent Strip */}
            <div className="px-3 py-2 bg-brand-50/80 border-t border-brand-100 flex items-center justify-between text-xs">
              <div className="font-bold text-slate-800">
                {formatShamsiHumanReadable(viewYear, viewMonth, clampedDay)}
              </div>
              <div className="flex items-center gap-1 text-brand-900 font-semibold">
                <span>میلادی:</span>
                <strong className="font-mono-num" dir="ltr">
                  {activeGregorianStr}
                </strong>
              </div>
            </div>

            {/* Footer Action Buttons */}
            <div className="p-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSelectToday}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-brand-900 bg-brand-100/80 hover:bg-brand-200/80 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>امروز</span>
                </button>

                {allowClear && value && (
                  <button
                    type="button"
                    onClick={() => handleClear()}
                    className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>حذف</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => commitDate(viewYear, viewMonth, clampedDay, true)}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-brand-900 hover:bg-brand-800 rounded-lg shadow-xs transition-colors cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>تأیید و ثبت تاریخ</span>
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
