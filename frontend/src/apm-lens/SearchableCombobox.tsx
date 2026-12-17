import { useMemo, useState } from "react";

export interface ComboboxProps {
  label: string;
  value: string;
  onChange: (val: string) => void;
  options: Array<{ id: string; name: string; type: string }>;
  placeholder: string;
}

export function SearchableCombobox({ label, value, onChange, options, placeholder }: ComboboxProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [isOpen, setIsOpen] = useState(false);

  const selectedOption = options.find(o => o.id === value);
  const displayValue = selectedOption ? `${selectedOption.name} (${selectedOption.type})` : "";

  const filteredOptions = useMemo(() => {
    if (!searchTerm) return options;
    const term = searchTerm.toLowerCase();
    return options.filter(
      o => o.name.toLowerCase().includes(term) || o.type.toLowerCase().includes(term)
    );
  }, [searchTerm, options]);

  const visibleOptions = useMemo(() => filteredOptions.slice(0, 10), [filteredOptions]);
  const extraCount = filteredOptions.length - visibleOptions.length;

  return (
    <div className="space-y-1 relative">
      <label className="text-[10px] uppercase font-bold text-slate-500 block">{label}</label>
      <div className="relative">
        <input
          type="text"
          placeholder={placeholder}
          value={isOpen ? searchTerm : displayValue}
          onChange={e => {
            setSearchTerm(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => {
            setSearchTerm("");
            setIsOpen(true);
          }}
          onBlur={() => {
            setTimeout(() => setIsOpen(false), 200);
          }}
          className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-xs text-white placeholder-slate-600 outline-none focus:border-purple-500 font-sans"
        />
        {value && !isOpen && (
          <button
            type="button"
            onClick={() => {
              onChange("");
              setSearchTerm("");
            }}
            className="absolute right-2.5 top-2 text-slate-500 hover:text-rose-400 text-[10px] font-bold"
          >
            Rensa
          </button>
        )}
      </div>

      {isOpen && (
        <div className="absolute z-50 w-full mt-1 bg-slate-900 border border-slate-800 rounded-lg shadow-xl max-h-[220px] overflow-y-auto divide-y divide-slate-800/50">
          {visibleOptions.length === 0 ? (
            <div className="p-3 text-[11px] text-slate-500 text-center">Inga matchningar hittades</div>
          ) : (
            visibleOptions.map(opt => (
              <div
                key={opt.id}
                onClick={() => {
                  onChange(opt.id);
                  setSearchTerm(opt.name);
                  setIsOpen(false);
                }}
                className="p-2 text-xs hover:bg-purple-950/20 hover:text-purple-200 cursor-pointer flex justify-between items-center transition-colors"
              >
                <span className="font-semibold text-slate-200">{opt.name}</span>
                <span className="text-[9px] bg-slate-950 px-1.5 py-0.5 rounded text-slate-500 font-mono font-bold uppercase">
                  {opt.type}
                </span>
              </div>
            ))
          )}
          {extraCount > 0 && (
            <div className="p-1.5 text-[9px] text-slate-500 text-center bg-slate-950/40 font-mono border-t border-slate-800">
              + {extraCount} fler matchningar (skriv för att snäva in)
            </div>
          )}
        </div>
      )}
    </div>
  );
}
