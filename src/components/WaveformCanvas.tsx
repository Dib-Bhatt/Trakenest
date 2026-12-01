import React, { useEffect, useRef } from 'react';

interface WaveformCanvasProps {
  peaks: number[];
  widthPx: number;
  heightPx: number;
  color?: string;
  gain?: number;
}

export const WaveformCanvas: React.FC<WaveformCanvasProps> = ({
  peaks,
  widthPx,
  heightPx,
  color = 'rgba(255, 255, 255, 0.92)',
  gain = 1,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(10, Math.floor(widthPx));
    const h = Math.max(20, Math.floor(heightPx));

    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    if (!peaks || peaks.length === 0) return;

    const midY = h / 2;
    const maxAmp = (h / 2) - 4;
    const step = 3; // 2px bar + 1px gap
    const numBars = Math.max(1, Math.floor(w / step));

    ctx.fillStyle = color;
    for (let i = 0; i < numBars; i++) {
      const peakIdx = Math.min(peaks.length - 1, Math.floor((i / numBars) * peaks.length));
      const amp = Math.min(1, peaks[peakIdx] * gain);
      const barH = Math.max(2, amp * maxAmp * 2);
      const x = i * step;
      const y = midY - barH / 2;
      ctx.fillRect(x, y, 2, barH);
    }
  }, [peaks, widthPx, heightPx, color, gain]);

  return <canvas ref={canvasRef} className="pointer-events-none block" />;
};
