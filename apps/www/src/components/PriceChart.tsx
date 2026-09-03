import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  shanghaiDate,
  type PriceObservation,
} from "../lib/prices";

interface PriceChartProps {
  observations: PriceObservation[];
  theme?: "light" | "dark";
}

const DAY_SECONDS = 24 * 60 * 60;
const WINDOW_SECONDS = DAY_SECONDS;
const PADDING = { top: 10, right: 16, bottom: 26, left: 54 };
const GRID_LINES = 5;

const timeFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const dayFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "numeric",
  day: "numeric",
  weekday: "short",
});

const palette = {
  light: {
    line: "#9a7410",
    text: "#6b6e76",
    grid: "rgba(154, 116, 16, 0.22)",
    fill: "rgba(154, 116, 16, 0.10)",
    fillEnd: "rgba(154, 116, 16, 0)",
  },
  dark: {
    line: "#edc652",
    text: "#74777f",
    grid: "rgba(237, 198, 82, 0.18)",
    fill: "rgba(237, 198, 82, 0.12)",
    fillEnd: "rgba(237, 198, 82, 0)",
  },
} as const;

function shanghaiMidnight(date: string): number {
  return Date.parse(`${date}T00:00:00+08:00`) / 1000;
}

export function PriceChart({
  observations,
  theme = "dark",
}: PriceChartProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [rightEdge, setRightEdge] = useState<number | null>(null);
  const userPanned = useRef(false);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startRight: number;
  } | null>(null);

  const now = Date.now() / 1000;
  const first = observations[0];
  const latest = observations.at(-1);
  const earliestTime = first?.time ?? now;
  const latestTime = latest?.time ?? now;

  const maxRight = Math.max(now, latestTime + 15 * 60);
  const minRight = Math.min(maxRight, earliestTime + WINDOW_SECONDS);

  const clamp = useCallback(
    (value: number) => Math.min(maxRight, Math.max(minRight, value)),
    [maxRight, minRight],
  );

  const defaultRight = clamp(latestTime + 15 * 60);

  useEffect(() => {
    if (userPanned.current) return;
    setRightEdge((prev) => (prev === null ? defaultRight : clamp(defaultRight)));
  }, [clamp, defaultRight]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setSize({ width: rect.width, height: rect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const pan = useCallback(
    (direction: -1 | 1) => {
      userPanned.current = true;
      setRightEdge((prev) => clamp((prev ?? defaultRight) + direction * WINDOW_SECONDS));
    },
    [clamp, defaultRight],
  );

  const goToday = useCallback(() => {
    userPanned.current = true;
    setRightEdge(maxRight);
  }, [maxRight]);

  const goYesterday = useCallback(() => {
    userPanned.current = true;
    setRightEdge(clamp(shanghaiMidnight(shanghaiDate())));
  }, [clamp]);

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (rightEdge === null) return;
    (event.currentTarget as SVGSVGElement).setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startRight: rightEdge,
    };
    userPanned.current = true;
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const plotWidth = Math.max(1, size.width - PADDING.left - PADDING.right);
    const secondsPerPixel = WINDOW_SECONDS / plotWidth;
    setRightEdge(
      clamp(current.startRight - (event.clientX - current.startX) * secondsPerPixel),
    );
  };

  const endDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  };

  const rangeLabel = useMemo(() => {
    if (rightEdge === null) return "";
    const center = shanghaiDate(new Date((rightEdge - WINDOW_SECONDS / 2) * 1000));
    const today = shanghaiDate();
    if (center === today) return "今天";
    const yesterday = shanghaiDate(new Date(Date.now() - DAY_SECONDS * 1000));
    if (center === yesterday) return "昨天";
    return dayFormatter.format(new Date(`${center}T00:00:00+08:00`));
  }, [rightEdge]);

  const width = size.width;
  const height = size.height;
  const plotWidth = Math.max(1, width - PADDING.left - PADDING.right);
  const plotHeight = Math.max(1, height - PADDING.top - PADDING.bottom);

  const geometry = useMemo(() => {
    if (rightEdge === null) return null;
    const windowStart = rightEdge - WINDOW_SECONDS;
    const xFor = (t: number) =>
      PADDING.left + ((t - windowStart) / WINDOW_SECONDS) * plotWidth;

    const visible = observations.filter(
      (point) => point.time >= windowStart && point.time <= rightEdge,
    );
    let min = Infinity;
    let max = -Infinity;
    for (const point of visible) {
      if (point.value < min) min = point.value;
      if (point.value > max) max = point.value;
    }
    if (!Number.isFinite(min)) {
      min = latest?.value ?? 0;
      max = min;
    }
    let yMin: number;
    let yMax: number;
    if (min === max) {
      const pad = Math.max(0.5, Math.abs(max) * 0.002);
      yMin = min - pad;
      yMax = max + pad;
    } else {
      const pad = (max - min) * 0.14;
      yMin = min - pad;
      yMax = max + pad;
    }
    const yFor = (value: number) =>
      PADDING.top + (1 - (value - yMin) / (yMax - yMin)) * plotHeight;

    const gridValues: number[] = [];
    for (let i = 0; i < GRID_LINES; i++) {
      gridValues.push(yMin + ((yMax - yMin) * i) / (GRID_LINES - 1));
    }

    const startMidnight = shanghaiMidnight(
      shanghaiDate(new Date(windowStart * 1000)),
    );
    const midnights: number[] = [];
    for (let t = startMidnight; t <= rightEdge + DAY_SECONDS; t += DAY_SECONDS) {
      if (t > windowStart && t < rightEdge) midnights.push(t);
    }
    const ticks: number[] = [];
    for (let k = 0; k <= 6; k++) {
      const t = startMidnight + k * 4 * 3600;
      if (t > windowStart && t < rightEdge && !midnights.includes(t)) {
        ticks.push(t);
      }
    }

    let linePath = "";
    let areaPath = "";
    for (const point of visible) {
      const x = xFor(point.time);
      const y = yFor(point.value);
      const command = linePath ? "L" : "M";
      linePath += `${command}${x.toFixed(1)},${y.toFixed(1)}`;
      areaPath += `${command}${x.toFixed(1)},${y.toFixed(1)}`;
    }
    if (visible.length > 0) {
      const last = visible.at(-1)!;
      const firstPoint = visible[0]!;
      const bottom = PADDING.top + plotHeight;
      areaPath += `L${xFor(last.time).toFixed(1)},${bottom.toFixed(1)}`;
      areaPath += `L${xFor(firstPoint.time).toFixed(1)},${bottom.toFixed(1)}Z`;
    }

    return {
      xFor,
      yFor,
      visible,
      gridValues,
      midnights,
      ticks,
      linePath,
      areaPath,
      bottom: PADDING.top + plotHeight,
    };
  }, [observations, plotWidth, plotHeight, rightEdge, latest]);

  const colors = palette[theme];
  const ready = width >= 10 && height >= 10 && geometry !== null;

  return (
    <div className="price-chart">
      <div className="chart-toolbar">
        <div className="chart-toolbar__controls">
          <button
            type="button"
            className="icon-button"
            onClick={() => pan(-1)}
            aria-label="查看前一天"
            title="查看前一天"
          >
            <ChevronIcon flip />
          </button>
          <button type="button" className="pill-button" onClick={goYesterday}>
            昨天
          </button>
          <button type="button" className="pill-button" onClick={goToday}>
            今天
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={() => pan(1)}
            aria-label="查看后一天"
            title="查看后一天"
          >
            <ChevronIcon />
          </button>
        </div>
        <span className="chart-toolbar__range">{rangeLabel}</span>
      </div>
      <div className="chart-canvas" ref={canvasRef}>
        {ready ? (
          <svg
            className="chart-pan"
            role="img"
            aria-label="黄金价格走势，可左右拖动查看历史"
            width={width}
            height={height}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <defs>
              <linearGradient id="price-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={colors.fill} />
                <stop offset="100%" stopColor={colors.fillEnd} />
              </linearGradient>
            </defs>
            {geometry.gridValues.map((value, index) => {
              const y = geometry.yFor(value);
              return (
                <g key={index}>
                  <line
                    x1={PADDING.left}
                    x2={width - PADDING.right}
                    y1={y}
                    y2={y}
                    stroke={colors.grid}
                  />
                  <text
                    x={PADDING.left - 6}
                    y={y + 3}
                    textAnchor="end"
                    fontSize="10"
                    fill={colors.text}
                  >
                    {value.toFixed(1)}
                  </text>
                </g>
              );
            })}
            {geometry.midnights.map((midnight) => (
              <g key={midnight}>
                <line
                  x1={geometry.xFor(midnight)}
                  x2={geometry.xFor(midnight)}
                  y1={PADDING.top}
                  y2={geometry.bottom}
                  stroke={colors.grid}
                  strokeDasharray="4 4"
                />
                <text
                  x={geometry.xFor(midnight)}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="10"
                  fill={colors.text}
                >
                  {dayFormatter.format(new Date(midnight * 1000))}
                </text>
              </g>
            ))}
            {geometry.ticks.map((tick) => (
              <text
                key={tick}
                x={geometry.xFor(tick)}
                y={height - 8}
                textAnchor="middle"
                fontSize="10"
                fill={colors.text}
              >
                {timeFormatter.format(new Date(tick * 1000))}
              </text>
            ))}
            {geometry.areaPath ? (
              <path d={geometry.areaPath} fill="url(#price-fill)" />
            ) : null}
            {geometry.linePath ? (
              <path
                d={geometry.linePath}
                fill="none"
                stroke={colors.line}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ) : null}
            {geometry.visible.length > 0 ? (
              <circle
                cx={geometry.xFor(geometry.visible.at(-1)!.time)}
                cy={geometry.yFor(geometry.visible.at(-1)!.value)}
                r={3}
                fill={colors.line}
              />
            ) : null}
          </svg>
        ) : null}
      </div>
      <p className="chart-toolbar__hint">左右拖动图表可查看历史价格</p>
    </div>
  );
}

function ChevronIcon({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={flip ? { transform: "scaleX(-1)" } : undefined}
    >
      <path d="M9 18l6-6-6-6" />
    </svg>
  );
}
