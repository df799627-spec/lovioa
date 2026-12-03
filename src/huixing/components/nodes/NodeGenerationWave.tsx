import { useEffect, useId, useRef } from 'react';

interface NodeGenerationWaveProps {
  className?: string;
}

interface WaterLayer {
  y: number;
  amplitude: number;
  opacity: number;
  phase: number;
}

const WATER_TILE_HEIGHT = 640;
const WATER_WAVE_POINT_SPACING = 160;

const WATER_LAYERS: WaterLayer[] = [
  { y: -72, amplitude: 12, opacity: .24, phase: .2 },
  { y: 36, amplitude: 17, opacity: .38, phase: 1.4 },
  { y: 150, amplitude: 13, opacity: .46, phase: 2.8 },
  { y: 266, amplitude: 19, opacity: .56, phase: 4.1 },
  { y: 382, amplitude: 14, opacity: .42, phase: 5.6 },
  { y: 498, amplitude: 18, opacity: .52, phase: 7 },
];

function wrapWaterY(value: number): number {
  const wrapped = ((value + 120) % WATER_TILE_HEIGHT + WATER_TILE_HEIGHT) % WATER_TILE_HEIGHT;
  return wrapped - 120;
}

function waveHeight(x: number, layer: WaterLayer, time: number, inner: boolean): number {
  const amplitude = layer.amplitude * (inner ? .72 : 1);
  const phase = layer.phase + time * (inner ? 1.08 : 1);
  return (
    Math.sin(x * .014 + phase) * amplitude
    + Math.sin(x * .029 - phase * .62) * amplitude * .28
    + Math.sin(x * .006 + phase * .42) * amplitude * .2
  );
}

function wavePath(layer: WaterLayer, inner = false, time = 0, verticalOffset = 0) {
  const baseY = wrapWaterY(layer.y + verticalOffset) + (inner ? 5 : 0);
  const points = Array.from({ length: 9 }, (_, index) => {
    const x = -120 + index * WATER_WAVE_POINT_SPACING;
    return { x, y: baseY + waveHeight(x, layer, time, inner) };
  });

  const slopes = points.map((_, index) => {
    const previous = points[Math.max(0, index - 1)];
    const next = points[Math.min(points.length - 1, index + 1)];
    return (next.y - previous.y) / Math.max(next.x - previous.x, 1);
  });

  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`;
    const previous = points[index - 1];
    const dx = (point.x - previous.x) / 3;
    return `${path} C ${previous.x + dx} ${previous.y + slopes[index - 1] * dx} ${point.x - dx} ${point.y - slopes[index] * dx} ${point.x} ${point.y}`;
  }, '');
}

function renderField(
  fieldClass: string,
  offset: number,
  washId: string,
  ridgeId: string,
  glintId: string,
  liquidFilterId: string,
) {
  return (
    <g className={`canvas-node-generation-wave__field ${fieldClass}`} data-field-offset={offset}>
      {WATER_LAYERS.map((layer) => (
        <g
          key={`${fieldClass}-${layer.y}`}
          className="canvas-node-generation-wave__layer"
          opacity={layer.opacity}
          filter={`url(#${liquidFilterId})`}
        >
          <path
            className="canvas-node-generation-wave__wash"
            d={wavePath(layer, false, 0, offset)}
            fill="none"
            stroke={`url(#${washId})`}
            strokeLinecap="round"
          />
          <path
            className="canvas-node-generation-wave__ridge"
            d={wavePath(layer, false, 0, offset)}
            fill="none"
            stroke={`url(#${ridgeId})`}
            strokeLinecap="round"
          />
          <path
            className="canvas-node-generation-wave__glint"
            d={wavePath(layer, true, 0, offset)}
            fill="none"
            stroke={`url(#${glintId})`}
            strokeLinecap="round"
          />
        </g>
      ))}
    </g>
  );
}

export default function NodeGenerationWave({ className = '' }: NodeGenerationWaveProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const id = useId().replace(/:/g, '');
  const washId = `canvas-water-wash-${id}`;
  const ridgeId = `canvas-water-ridge-${id}`;
  const glintId = `canvas-water-glint-${id}`;
  const liquidFilterId = `canvas-water-liquid-${id}`;
  const turbulenceId = `canvas-water-noise-${id}`;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const paths = Array.from(
      svg.querySelectorAll<SVGPathElement>('.canvas-node-generation-wave__layer path'),
    );
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fields = [
      { speed: 18, phase: 0 },
      { speed: 26, phase: 1.6 },
    ];
    let frameId = 0;
    let lastPaint = 0;
    const startedAt = performance.now();

    const paint = (now: number) => {
      if (!reducedMotion && now - lastPaint < 33) {
        frameId = requestAnimationFrame(paint);
        return;
      }

      lastPaint = now;
      const elapsed = (now - startedAt) / 1000;

      fields.forEach((field, fieldIndex) => {
        WATER_LAYERS.forEach((layer, layerIndex) => {
          const baseIndex = (fieldIndex * WATER_LAYERS.length + layerIndex) * 3;
          const time = reducedMotion ? 0 : elapsed * .58 + field.phase;
          const verticalOffset = reducedMotion
            ? fieldIndex * 30
            : -((elapsed * field.speed + fieldIndex * 170) % WATER_TILE_HEIGHT);
          paths[baseIndex]?.setAttribute('d', wavePath(layer, false, time, verticalOffset));
          paths[baseIndex + 1]?.setAttribute('d', wavePath(layer, false, time, verticalOffset));
          paths[baseIndex + 2]?.setAttribute('d', wavePath(layer, true, time, verticalOffset));
        });
      });

      if (!reducedMotion) frameId = requestAnimationFrame(paint);
    };

    frameId = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frameId);
  }, []);

  return (
    <div className={`canvas-node-generation-wave ${className}`.trim()} aria-hidden="true">
      <svg
        ref={svgRef}
        className="canvas-node-generation-wave__svg"
        viewBox="0 0 1000 520"
        preserveAspectRatio="none"
        focusable="false"
      >
        <defs>
          <linearGradient id={washId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="var(--canvas-wave-color)" stopOpacity="0" />
            <stop offset=".2" stopColor="var(--canvas-wave-color)" stopOpacity=".1" />
            <stop offset=".5" stopColor="var(--canvas-wave-highlight)" stopOpacity=".18" />
            <stop offset=".8" stopColor="var(--canvas-wave-color)" stopOpacity=".08" />
            <stop offset="1" stopColor="var(--canvas-wave-color)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={ridgeId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="var(--canvas-wave-soft)" stopOpacity="0" />
            <stop offset=".25" stopColor="var(--canvas-wave-color)" stopOpacity=".14" />
            <stop offset=".5" stopColor="var(--canvas-wave-highlight)" stopOpacity=".32" />
            <stop offset=".76" stopColor="var(--canvas-wave-color)" stopOpacity=".1" />
            <stop offset="1" stopColor="var(--canvas-wave-soft)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={glintId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="var(--canvas-wave-highlight)" stopOpacity="0" />
            <stop offset=".3" stopColor="var(--canvas-wave-highlight)" stopOpacity=".12" />
            <stop offset=".5" stopColor="var(--canvas-wave-highlight)" stopOpacity=".42" />
            <stop offset=".7" stopColor="var(--canvas-wave-soft)" stopOpacity=".1" />
            <stop offset="1" stopColor="var(--canvas-wave-highlight)" stopOpacity="0" />
          </linearGradient>
          <filter id={liquidFilterId} x="-8%" y="-30%" width="116%" height="160%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency=".004 .018"
              numOctaves="2"
              seed="17"
              result={turbulenceId}
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2={turbulenceId}
              scale="8"
              xChannelSelector="R"
              yChannelSelector="G"
            />
            <feGaussianBlur stdDeviation=".35" />
          </filter>
        </defs>
        {renderField('canvas-node-generation-wave__field--rear', 0, washId, ridgeId, glintId, liquidFilterId)}
        {renderField('canvas-node-generation-wave__field--front', 30, washId, ridgeId, glintId, liquidFilterId)}
      </svg>
    </div>
  );
}
