// True CSS-3D Z-extruded curved direction arrows orbiting beneath the center piles.
"use client";
import { useEffect, useRef, type CSSProperties } from "react";
import {
  isReducedMotion,
  subscribeDisplaySettings,
} from "../lib/displaySettings";

// Bold sculpted curved arrow shaft + flared arrowhead in -170..170 viewBox.
const FORWARD_RIBBON =
  "M -132 -40 A 138 138 0 0 1 76 -115 L 89 -132 L 114 -82 L 58 -90 L 69 -104 A 118 118 0 0 0 -113 -34 Q -123 -29 -132 -40 Z";
const REVERSE_RIBBON =
  "M 132 -40 A 138 138 0 0 0 -76 -115 L -89 -132 L -114 -82 L -58 -90 L -69 -104 A 118 118 0 0 1 113 -34 Q 123 -29 132 -40 Z";

const EXTRUDE_LAYERS = [
  { z: 0, tone: "#6b4300" },
  { z: 2.5, tone: "#805100" },
  { z: 5, tone: "#966000" },
  { z: 7.5, tone: "#ab6f00" },
  { z: 10, tone: "#c27f00" },
  { z: 12.5, tone: "#d99200" },
] as const;

export default function TableDirection({ direction }: { direction: 1 | -1 }) {
  const ring = useRef<HTMLDivElement>(null);
  const plane = useRef<HTMLDivElement>(null);
  const motion = useRef<Animation | null>(null);
  const prevDirection = useRef<1 | -1>(direction);

  useEffect(() => {
    const element = ring.current;
    if (!element) return;
    const animation = element.animate(
      [{ transform: "rotateZ(0deg)" }, { transform: "rotateZ(360deg)" }],
      { duration: 10_000, iterations: Infinity },
    );
    // Start inside the repeating timeline so reversing never hits its beginning.
    animation.currentTime = 10_000;
    motion.current = animation;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      if (document.hidden || isReducedMotion()) animation.pause();
      else animation.play();
    };
    animation.onfinish = () => {
      animation.currentTime = 10_000;
      sync();
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    media.addEventListener("change", sync);
    const unsubscribe = subscribeDisplaySettings(sync);
    return () => {
      animation.cancel();
      motion.current = null;
      document.removeEventListener("visibilitychange", sync);
      media.removeEventListener("change", sync);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const anim = motion.current;
    if (anim) {
      if (prevDirection.current !== direction && !isReducedMotion()) {
        anim.updatePlaybackRate(direction * 3.4);
        const settle = window.setTimeout(() => {
          motion.current?.updatePlaybackRate(direction);
        }, 420);
        plane.current?.animate(
          [
            { transform: "rotateX(58deg) scale(1)" },
            { transform: "rotateX(46deg) scale(1.08)" },
            { transform: "rotateX(58deg) scale(1)" },
          ],
          { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        );
        prevDirection.current = direction;
        return () => window.clearTimeout(settle);
      }
      anim.updatePlaybackRate(direction);
    }
    prevDirection.current = direction;
  }, [direction]);

  const path = direction === 1 ? FORWARD_RIBBON : REVERSE_RIBBON;
  return (
    <div
      className="direction-orbit"
      aria-hidden="true"
      data-direction={direction}
    >
      <div className="direction-orbit-plane" ref={plane}>
        <div className="direction-orbit-ring" ref={ring}>
          {/* Tabletop cast shadow beneath the 3D ring */}
          <svg
            viewBox="-170 -170 340 340"
            className="direction-layer direction-layer-shadow"
            style={{ "--z": "-8px" } as CSSProperties}
          >
            <path d={path} />
            <path d={path} transform="rotate(180)" />
          </svg>
          {/* Z-axis extruded solid wall layers (always extrude down toward viewer regardless of angle) */}
          {EXTRUDE_LAYERS.map((layer) => (
            <svg
              key={layer.z}
              viewBox="-170 -170 340 340"
              className="direction-layer"
              style={{ "--z": `${layer.z}px`, fill: layer.tone } as CSSProperties}
            >
              <path d={path} />
              <path d={path} transform="rotate(180)" />
            </svg>
          ))}
          {/* Crisp sculpted top face */}
          <svg
            viewBox="-170 -170 340 340"
            className="direction-layer direction-layer-top"
            style={{ "--z": "15px" } as CSSProperties}
          >
            <path d={path} />
            <path d={path} transform="rotate(180)" />
          </svg>
        </div>
      </div>
    </div>
  );
}
