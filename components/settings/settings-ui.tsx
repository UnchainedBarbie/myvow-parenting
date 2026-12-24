"use client";

import { ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { familyInitials } from "@/lib/family/presentation";
import { SettingsInfo } from "@/components/settings/settings-info";

export { SettingsInfo };

export const SETTINGS_MAX_WIDTH = "w-full max-w-[760px]";
export const SETTINGS_SUPPORTING = "text-[13px] leading-5 text-[#5C6568]";
export const SETTINGS_LABEL = "text-sm font-medium text-[#2D3436]";
export const SETTINGS_VALUE = "text-sm font-normal leading-5 text-[#2D3436]";
export const SETTINGS_ACTION =
  "inline-flex h-8 items-center justify-center rounded-full px-3 text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50";
export const SETTINGS_ACTION_OUTLINE = `${SETTINGS_ACTION} border border-[#E8E4DC] bg-white text-[#2D3436] hover:bg-[#F7F5F1]`;
export const SETTINGS_ACTION_PRIMARY = `${SETTINGS_ACTION} bg-[#7B9E87] text-white hover:bg-[#6A8A78]`;
export const SETTINGS_ACTION_DANGER = `${SETTINGS_ACTION} border border-[#C97B7B] bg-white text-[#A85C5C] hover:bg-[#FDF2F2]`;
export const SETTINGS_INPUT =
  "flex h-9 w-full rounded-md border border-[#E8E4DC] bg-white px-3 text-sm text-[#2D3436] outline-none focus:ring-1 focus:ring-[#7B9E87]";

export function SettingsDivider({ className }: { className?: string }) {
  return <div className={cn("border-t border-[#E8E4DC]", className)} />;
}

export function SettingsExpandableSection({
  open,
  onToggle,
  title,
  description,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-[#E8E4DC] py-5 first:border-t-0 first:pt-0">
      <button type="button" className="flex w-full items-start gap-2 text-left" onClick={onToggle}>
        {open ? (
          <ChevronDown className="mt-1 h-5 w-5 shrink-0 text-[#5C6568]" />
        ) : (
          <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-[#5C6568]" />
        )}
        <span className="min-w-0">
          <span className="block font-heading text-[20px] font-semibold leading-7 text-[#2D3436]">{title}</span>
          {description ? <span className={`mt-0.5 block ${SETTINGS_SUPPORTING}`}>{description}</span> : null}
        </span>
      </button>
      {open ? <div className="mt-4 space-y-4 pl-7">{children}</div> : null}
    </section>
  );
}

export function SettingsSubsection({
  title,
  description,
  info,
  action,
  icon: Icon,
  children,
}: {
  title: string;
  description?: string;
  info?: ReactNode;
  action?: ReactNode;
  icon?: LucideIcon;
  children?: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          {Icon ? <Icon className="mt-0.5 h-5 w-5 shrink-0 text-[#7B9E87]" aria-hidden /> : null}
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5">
              <h3 className="font-heading text-[16px] font-semibold leading-6 text-[#2D3436]">{title}</h3>
              {info ? <SettingsInfo about={title}>{info}</SettingsInfo> : null}
            </div>
            {description ? <p className={SETTINGS_SUPPORTING}>{description}</p> : null}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SettingsSubsectionStack({ children }: { children: ReactNode }) {
  return (
    <div className="[&>*+*]:border-t [&>*+*]:border-[#E8E4DC] [&>*+*]:pt-7">
      {children}
    </div>
  );
}

export function SettingsRow({
  label,
  value,
  action,
  description,
  info,
}: {
  label: string;
  value?: ReactNode;
  action?: ReactNode;
  description?: string;
  info?: ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 gap-1 sm:grid-cols-[11.5rem_minmax(0,1fr)] sm:items-start sm:gap-x-4">
      <div className="flex items-start gap-1.5 sm:pt-0.5">
        <p className={SETTINGS_LABEL}>{label}</p>
        {info ? <SettingsInfo about={label}>{info}</SettingsInfo> : null}
      </div>
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          {typeof value === "string" || typeof value === "number" ? (
            <p className={`${SETTINGS_VALUE} break-all`}>{value}</p>
          ) : (
            value
          )}
          {action}
        </div>
        {description ? <p className={SETTINGS_SUPPORTING}>{description}</p> : null}
      </div>
    </div>
  );
}

export function SettingsEditableRow({
  label,
  value,
  actionLabel = "Edit",
  onAction,
  description,
  info,
}: {
  label: string;
  value: ReactNode;
  actionLabel?: string;
  onAction: () => void;
  description?: string;
  info?: ReactNode;
}) {
  return (
    <SettingsRow
      label={label}
      value={value}
      description={description}
      info={info}
      action={
        <SettingsActionButton type="button" onClick={onAction}>
          {actionLabel}
        </SettingsActionButton>
      }
    />
  );
}

export function SettingsStatus({
  label,
  tone = "ready",
}: {
  label: string;
  tone?: "ready" | "warn" | "muted";
}) {
  const toneClass =
    tone === "ready"
      ? "bg-[#EEF2E9] text-[#5B7A52]"
      : tone === "warn"
        ? "bg-[#FDF2F2] text-[#A85C5C]"
        : "bg-[#F0EDE8] text-[#5C6568]";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[13px] font-medium ${toneClass}`}>
      {label}
    </span>
  );
}

export function SettingsActionButton({
  variant = "outline",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "outline" | "primary" | "danger";
}) {
  const variantClass =
    variant === "primary" ? SETTINGS_ACTION_PRIMARY : variant === "danger" ? SETTINGS_ACTION_DANGER : SETTINGS_ACTION_OUTLINE;
  return <button className={cn(variantClass, className)} {...props} />;
}

export const SETTINGS_NAV: { id: string; label: string }[] = [
  { id: "account", label: "Account" },
  { id: "family", label: "Family" },
  { id: "communication", label: "Communication" },
  { id: "sage", label: "Sage" },
  { id: "schedule", label: "Parenting Schedule" },
  { id: "notifications", label: "Notifications" },
  { id: "subscription", label: "Subscription" },
];

export function SettingsNav({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <>
      <label className="block lg:hidden">
        <span className="sr-only">Settings section</span>
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={cn(SETTINGS_INPUT, "max-w-none")}
        >
          {SETTINGS_NAV.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <nav className="hidden lg:flex lg:w-52 lg:shrink-0 lg:flex-col lg:gap-1" aria-label="Settings">
        {SETTINGS_NAV.map((item) => {
          const selected = value === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={selected ? "page" : undefined}
              onClick={() => onChange(item.id)}
              className={`rounded-md px-3 py-2 text-left text-sm font-medium ${
                selected ? "bg-[#EEF2E9] text-[#2D3436]" : "text-[#5C6568] hover:bg-[#F7F5F1] hover:text-[#2D3436]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </>
  );
}

export function SettingsTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: T; label: string; icon?: ReactNode; badge?: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-[#E8E4DC]">
      {tabs.map((tab) => {
        const selected = value === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium ${
              selected ? "border-[#5B7A52] text-[#2D3436]" : "border-transparent text-[#5C6568] hover:text-[#2D3436]"
            }`}
          >
            {tab.icon}
            {tab.label}
            {tab.badge}
          </button>
        );
      })}
    </div>
  );
}

export function SettingsSegmentedControl<T extends string>({
  tabs,
  value,
  onChange,
  ariaLabel,
}: {
  tabs: { id: T; label: string; icon?: ReactNode; badge?: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      className="flex w-full max-w-full gap-1 overflow-x-auto rounded-lg border border-[#E8E4DC] bg-[#F7F5F1] p-1"
      role="tablist"
      aria-label={ariaLabel}
    >
      {tabs.map((tab) => {
        const selected = value === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.id)}
            className={`inline-flex min-w-0 flex-1 shrink-0 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
              selected
                ? "bg-white text-[#2D3436] shadow-sm"
                : "text-[#5C6568] hover:bg-white/70 hover:text-[#2D3436]"
            }`}
          >
            {tab.icon}
            <span className="truncate">{tab.label}</span>
            {tab.badge}
          </button>
        );
      })}
    </div>
  );
}

export function FamilyMemberRow({
  name,
  description,
  image,
  actionLabel = "Manage",
  onAction,
}: {
  name: string;
  description?: string;
  image?: string | null;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const content = (
    <>
      {image ? (
        <img src={image} alt="" className="h-10 w-10 rounded-full border border-[#E8E4DC] object-cover" />
      ) : (
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EEF2E9] text-sm font-medium text-[#5B7A52]">
          {familyInitials(name)}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[16px] font-semibold leading-6 text-[#2D3436]">{name}</p>
        {description ? <p className={SETTINGS_SUPPORTING}>{description}</p> : null}
      </div>
      {onAction ? <span className="shrink-0 text-sm font-medium text-[#5B7A52]">{actionLabel}</span> : null}
    </>
  );

  if (!onAction) {
    return <div className="flex items-center gap-3 py-2.5">{content}</div>;
  }

  return (
    <button type="button" className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-[#F7F5F1]" onClick={onAction}>
      {content}
    </button>
  );
}

export function SettingsField({
  label,
  description,
  info,
  children,
}: {
  label: string;
  description?: string;
  info?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <p className={SETTINGS_LABEL}>{label}</p>
        {info ? <SettingsInfo about={label}>{info}</SettingsInfo> : null}
      </div>
      {description ? <p className={SETTINGS_SUPPORTING}>{description}</p> : null}
      {children}
    </div>
  );
}

export function SettingsInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(SETTINGS_INPUT, props.className)} />;
}

export function SettingsSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(SETTINGS_INPUT, "max-w-xs", props.className)} />;
}

export function SettingsCheckbox({
  id,
  checked,
  onChange,
  label,
  description,
  info,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  info?: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-start gap-1.5">
        <label htmlFor={id} className="flex min-w-0 items-start gap-2 text-sm text-[#2D3436]">
          <input
            id={id}
            type="checkbox"
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            className="mt-0.5 rounded border-[#E8E4DC]"
          />
          <span>{label}</span>
        </label>
        {info ? <SettingsInfo about={label}>{info}</SettingsInfo> : null}
      </div>
      {description ? <p className={`${SETTINGS_SUPPORTING} pl-6`}>{description}</p> : null}
    </div>
  );
}
