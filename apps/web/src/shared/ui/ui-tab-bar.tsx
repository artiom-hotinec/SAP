'use client';

import clsx from 'clsx';
import {
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent,
} from 'react';

export interface UiTabBarItem<T extends string = string> {
  value: T;
  label: string;
}

export interface UiTabBarProps<T extends string = string> extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'onChange'
> {
  tabs: UiTabBarItem<T>[];
  /** Controlled active tab. */
  value?: T;
  /** Initial active tab when uncontrolled. Defaults to the first tab. */
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  /** Id of the tabpanel the tabs control; tab ids become `${panelId}-tab-${value}`. */
  panelId?: string;
}

export function UiTabBar<T extends string = string>({
  tabs,
  value,
  defaultValue,
  onValueChange,
  panelId,
  className,
  ...props
}: UiTabBarProps<T>) {
  const [innerValue, setInnerValue] = useState<T | undefined>(
    defaultValue ?? tabs[0]?.value,
  );
  const current = value ?? innerValue;
  const activeIndex = Math.max(
    tabs.findIndex((t) => t.value === current),
    0,
  );
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const select = (tab: UiTabBarItem<T>) => {
    setInnerValue(tab.value);
    onValueChange?.(tab.value);
  };

  /** WAI-ARIA tabs, manual activation: arrows / Home / End move focus, Enter / Space selects. */
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const last = tabs.length - 1;
    const next =
      e.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : e.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    refs.current[next]?.focus();
  };

  return (
    <div
      role="tablist"
      className={clsx('flex items-start gap-10', className)}
      {...props}
    >
      {tabs.map((tab, index) => {
        const active = tab.value === current;

        return (
          <button
            key={tab.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            id={panelId ? `${panelId}-tab-${tab.value}` : undefined}
            aria-controls={panelId}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={index === activeIndex ? 0 : -1}
            onClick={() => select(tab)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={clsx(
              'inline-grid cursor-pointer border-b-2 pb-1 text-body-lg whitespace-nowrap text-grey-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-brand',
              active ? 'border-red-brand font-bold' : 'border-transparent',
            )}
          >
            {/* Hidden bold copy reserves the bold width so the layout doesn't shift */}
            <span
              className="invisible col-start-1 row-start-1 font-bold"
              aria-hidden
            >
              {tab.label}
            </span>
            <span className="col-start-1 row-start-1">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
