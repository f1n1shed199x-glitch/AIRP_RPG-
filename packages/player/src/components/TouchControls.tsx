import React, { useRef, useState } from 'react';
import { Hand, Sparkles } from 'lucide-react';

interface TouchControlsProps {
  onAxisChange: (x: number, y: number) => void;
  onInteract: () => void;
  onUseItem: () => void;
  interactLabel?: string;
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  onAxisChange,
  onInteract,
  onUseItem,
  interactLabel,
}) => {
  const padRef = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const activePointer = useRef<number | null>(null);
  const maxRadius = 38;

  const updateFromClient = (clientX: number, clientY: number) => {
    const rect = padRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setKnob({ x: dx, y: dy });
    onAxisChange(dx / maxRadius, dy / maxRadius);
  };

  const reset = () => {
    activePointer.current = null;
    setKnob({ x: 0, y: 0 });
    onAxisChange(0, 0);
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-20 z-20 flex items-end justify-between px-4 safe-bottom safe-left safe-right">
      {/* Translucent Virtual Joystick */}
      <div
        ref={padRef}
        onPointerDown={(e) => {
          activePointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClient(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (activePointer.current !== e.pointerId) return;
          updateFromClient(e.clientX, e.clientY);
        }}
        onPointerUp={reset}
        onPointerCancel={reset}
        className="pointer-events-auto relative flex h-28 w-28 touch-none items-center justify-center rounded-full border border-white/20 bg-slate-900/45 backdrop-blur-sm"
        aria-label="虚拟方向摇杆"
      >
        <div
          className="h-12 w-12 rounded-full border border-white/40 bg-white/30 shadow-sm"
          style={{ transform: `translate3d(${knob.x}px, ${knob.y}px, 0)` }}
        />
      </div>

      {/* Action Buttons */}
      <div className="pointer-events-auto flex items-center gap-3">
        <button
          type="button"
          onClick={onUseItem}
          className="flex h-13 w-13 items-center justify-center rounded-full border border-amber-400/40 bg-slate-900/65 text-amber-300 backdrop-blur-sm active:scale-95"
          title="使用当前道具或咒语"
        >
          <Sparkles className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={onInteract}
          className="flex h-15 w-15 flex-col items-center justify-center rounded-full border border-emerald-400/50 bg-emerald-600/80 text-white shadow-lg backdrop-blur-sm active:scale-95"
          title={interactLabel || '互动'}
        >
          <Hand className="h-5 w-5" />
          <span className="mt-0.5 text-[10px] font-medium">互动</span>
        </button>
      </div>
    </div>
  );
};
