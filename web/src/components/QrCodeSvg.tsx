import { useMemo } from 'react';
import { encode } from 'uqr';

export function QrCodeSvg({
  value,
  className = 'h-[140px] w-[140px]',
}: {
  value: string;
  className?: string;
}) {
  const matrix = useMemo(() => encode(value, { ecc: 'M' }).data, [value]);
  const size = matrix.length;
  const pad = 2;
  const viewBox = size + pad * 2;

  return (
    <svg
      viewBox={`0 0 ${viewBox} ${viewBox}`}
      className={className}
      shapeRendering="crispEdges"
      role="img"
      aria-label="Mã QR kết nối NekoHub"
    >
      <rect width={viewBox} height={viewBox} fill="#ffffff" />
      {matrix.map((row, y) =>
        row.map((cell, x) =>
          cell ? (
            <rect key={`${x}-${y}`} x={x + pad} y={y + pad} width={1} height={1} fill="#0c0c0d" />
          ) : null
        )
      )}
    </svg>
  );
}
