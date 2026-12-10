"use client";

import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp, type LucideIcon } from "lucide-react";
import { useState } from "react";

type SelectOption = { value: string; label: string; detail?: string };

type SelectFieldProps = {
  id?: string;
  label?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  icon: LucideIcon;
};

export function SelectField({
  id, label, name, value, onChange, options, placeholder, disabled, icon: Icon,
}: SelectFieldProps) {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const portalContainer = trigger?.closest("dialog") ?? undefined;

  return (
    <Select.Root name={name} value={value} onValueChange={onChange} disabled={disabled}>
      <Select.Trigger id={id} ref={setTrigger} className="select-trigger" aria-label={label}>
        <Icon size={18} className="select-field-icon" aria-hidden />
        <span className="select-value"><Select.Value placeholder={placeholder} /></span>
        <Select.Icon className="select-chevron"><ChevronDown size={16} aria-hidden /></Select.Icon>
      </Select.Trigger>
      <Select.Portal container={portalContainer}>
        <Select.Content className="select-menu" position="popper" align="start" sideOffset={7} collisionPadding={12}>
          <Select.ScrollUpButton className="select-scroll"><ChevronUp size={16} aria-hidden /></Select.ScrollUpButton>
          <Select.Viewport className="select-options">
            {options.map((option) => (
              <Select.Item className="select-option" key={option.value} value={option.value}>
                <span className="select-option-copy">
                  <Select.ItemText>{option.label}</Select.ItemText>
                  {option.detail && <span className="select-option-detail">{option.detail}</span>}
                </span>
                <Select.ItemIndicator className="select-check"><Check size={16} aria-hidden /></Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="select-scroll"><ChevronDown size={16} aria-hidden /></Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
