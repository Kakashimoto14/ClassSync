import './rooms.css';

/** One-click building filter. An empty value means every building. */
export function BuildingChips({
  buildings,
  value,
  onChange,
}: {
  buildings: Array<string | null | undefined>;
  value: string;
  onChange: (building: string) => void;
}) {
  const names = [...new Set([...buildings, value].filter((name): name is string => !!name))].sort();
  // A single building leaves nothing to choose.
  if (names.length < 2) return null;
  return (
    <div className="building-chips chip-rail" role="group" aria-label="Filter by building">
      {['', ...names].map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={value === name}
          onClick={() => onChange(name)}
        >
          {name || 'All buildings'}
        </button>
      ))}
    </div>
  );
}
