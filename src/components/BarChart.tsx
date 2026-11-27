/** Gráfico de barras em SVG, acessível (role=img + <title> por barra), com rótulos de início/fim e máximo. */
export function BarChart({ data, color = '#347B56', label, max: maxOverride, formatMax }: { data: { label: string; value: number; title: string }[]; color?: string; label: string; max?: number; formatMax?: (n: number) => string }) {
  if (data.length === 0) return null;
  const W = 640, H = 150, padL = 4, padB = 22, padT = 16; const max = Math.max(1, maxOverride ?? Math.max(...data.map((d) => d.value)));
  const step = (W - padL) / data.length; const bw = Math.min(36, step * 0.7);
  const mid = data.length > 2 ? Math.floor(data.length / 2) : -1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="h-44 w-full">
      <text x={padL} y={10} fontSize="11" fill="#14283B" opacity=".6">{formatMax ? formatMax(max) : `máx. ${max}`}</text>
      {data.map((d, i) => { const h = Math.max(2, (d.value / max) * (H - padB - padT)); const x = padL + i * step + (step - bw) / 2;
        return <g key={i}><rect x={x} y={H - padB - h} width={bw} height={h} rx="3" fill={color}><title>{d.title}</title></rect>
          {(i === 0 || i === data.length - 1 || i === mid) && <text x={x + bw / 2} y={H - 6} fontSize="11" textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'} fill="#14283B" opacity=".6">{d.label}</text>}</g>; })}
      <line x1={0} y1={H - padB} x2={W} y2={H - padB} stroke="#B9C2C5" />
    </svg>);
}
