import { Search, X } from "lucide-react";
import { useId, useRef } from "react";
import { Input } from "@/components/ui/input";

type Props = {
  label: string;
  value: string;
  onChange: (s: string) => void;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
};
export function SearchField({
  label,
  value,
  onChange,
  placeholder,
  id,
  disabled,
}: Props) {
  const input = useRef<HTMLInputElement>(null),
    autoId = useId();
  const clear = () => {
    onChange("");
    input.current?.focus();
  };
  return (
    <div className="search-input filter-search">
      <Search aria-hidden="true" />
      <Input
        id={id ?? autoId}
        ref={input}
        aria-label={label}
        disabled={disabled}
        placeholder={placeholder ?? label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            clear();
          }
        }}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          disabled={disabled}
          onClick={clear}
        >
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
