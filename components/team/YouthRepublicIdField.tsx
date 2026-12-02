export function YouthRepublicIdField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="form-group">
      <label className="form-label" htmlFor="youth-republic-id">Youth Republic ID</label>
      <input
        id="youth-republic-id"
        className="form-input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="e.g. YR-2026-000001"
      />
      <div style={{ fontSize: "var(--text-xs)", color: "var(--ink-2)", marginTop: ".35rem" }}>
        Optional. Leave blank if you do not have it yet. City Leads, Chapter Leads, and anyone below Org Admin need it before they can verify hours.
      </div>
    </div>
  );
}
