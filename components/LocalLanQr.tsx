// Crisp offline SVG QR code rendered locally with zero network requests.
"use client";

import { useMemo } from "react";
import qrcode from "qrcode-generator";

interface Props {
  value: string;
  size?: number;
  label?: string;
}

export default function LocalLanQr({
  value,
  size = 180,
  label = "Scan to join this local UNO table",
}: Props) {
  const pathData = useMemo(() => {
    if (!value.trim()) return null;
    try {
      const qr = qrcode(0, "M");
      qr.addData(value);
      qr.make();
      const count = qr.getModuleCount();
      const parts: string[] = [];
      for (let row = 0; row < count; row += 1) {
        for (let col = 0; col < count; col += 1) {
          if (qr.isDark(row, col)) {
            parts.push(`M${col},${row}h1v1h-1z`);
          }
        }
      }
      return { count, d: parts.join("") };
    } catch {
      return null;
    }
  }, [value]);

  if (!pathData) return null;
  const pad = 2;
  const viewSize = pathData.count + pad * 2;

  return (
    <div
      className="lan-qr-frame"
      role="img"
      aria-label={label}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox={`${-pad} ${-pad} ${viewSize} ${viewSize}`}
        width={size}
        height={size}
        shapeRendering="crispEdges"
      >
        <rect
          x={-pad}
          y={-pad}
          width={viewSize}
          height={viewSize}
          fill="#ffffff"
        />
        <path d={pathData.d} fill="#12213d" />
      </svg>
    </div>
  );
}
