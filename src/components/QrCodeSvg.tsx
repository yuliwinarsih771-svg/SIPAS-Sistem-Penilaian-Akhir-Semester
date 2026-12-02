import { useMemo } from 'react';
import QRCode from 'qrcode';

interface QrCodeSvgProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeSvg({ value, size = 56, label }: QrCodeSvgProps) {
  const matrix = useMemo(() => {
    try {
      const qr = QRCode.create(value || 'VERIFIED', {
        errorCorrectionLevel: 'M',
      });
      const count = qr.modules.size;
      const cells: Array<{ x: number; y: number }> = [];
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.modules.get(r, c)) {
            cells.push({ x: c, y: r });
          }
        }
      }
      return { count, cells };
    } catch {
      return { count: 1, cells: [] };
    }
  }, [value]);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${matrix.count} ${matrix.count}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label ?? 'Kode QR Verifikasi'}
      className="block bg-white"
    >
      <rect width={matrix.count} height={matrix.count} fill="#ffffff" />
      {matrix.cells.map((cell) => (
        <rect
          key={`${cell.x}-${cell.y}`}
          x={cell.x}
          y={cell.y}
          width={1}
          height={1}
          fill="#111827"
        />
      ))}
    </svg>
  );
}
