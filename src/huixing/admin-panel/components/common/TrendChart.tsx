import EmptyState, { Skeleton } from '../ui/States';

interface TrendChartProps {
  data: { date: string; value: number }[];
  title: string;
  color?: string;
  loading?: boolean;
  height?: number;
}

const CHART_PADDING = { left: 34, right: 12, top: 12, bottom: 22 };

/** 固定的骨架高度序列，避免在渲染期使用随机数导致每次重渲染闪烁 */
const SKELETON_HEIGHTS = [22, 38, 30, 52, 44, 60, 48, 70, 55, 62, 40, 50, 34, 28];

export default function TrendChart({
  data,
  title,
  color = 'var(--admin-info)',
  loading = false,
  height = 180,
}: TrendChartProps) {
  if (loading) {
    return (
      <div className="admin-chart">
        <div className="admin-chart-title">
          <Skeleton width={80} height={13} />
        </div>
        <div style={{ height, display: 'flex', alignItems: 'flex-end', gap: 'var(--spacing-1)' }} aria-hidden="true">
          {SKELETON_HEIGHTS.map((value, index) => (
            <div key={index} className="admin-skeleton" style={{ flex: 1, height: `${value}%` }} />
          ))}
        </div>
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <div className="admin-chart">
        <div className="admin-chart-title">{title}</div>
        <EmptyState compact title="暂无数据" />
      </div>
    );
  }

  const values = data.map((item) => item.value);
  const maxValue = Math.max(...values, 1);
  const width = Math.max(data.length * 30, 240);
  const plotWidth = width - CHART_PADDING.left - CHART_PADDING.right;
  const plotHeight = height - CHART_PADDING.top - CHART_PADDING.bottom;
  const total = data.reduce((sum, item) => sum + item.value, 0);

  const xFor = (index: number) =>
    data.length === 1
      ? CHART_PADDING.left + plotWidth / 2
      : CHART_PADDING.left + (index / (data.length - 1)) * plotWidth;
  const yFor = (value: number) =>
    CHART_PADDING.top + plotHeight - (value / maxValue) * plotHeight;

  const yTicks = [0, maxValue / 2, maxValue];
  const polylinePoints = data.map((item, index) => `${xFor(index)},${yFor(item.value)}`).join(' ');
  const areaPoints = `${CHART_PADDING.left},${CHART_PADDING.top + plotHeight} ${polylinePoints} ${xFor(data.length - 1)},${CHART_PADDING.top + plotHeight}`;

  return (
    <div className="admin-chart">
      <div className="admin-chart-header">
        <span className="admin-chart-title">{title}</span>
        <span className="admin-chart-total">合计 {total.toLocaleString('zh-CN')}</span>
      </div>
      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${title}趋势图，合计 ${total}`}
        style={{ overflow: 'visible' }}
      >
        {yTicks.map((tick, index) => {
          const y = yFor(tick);
          return (
            <g key={index}>
              <line
                x1={CHART_PADDING.left}
                y1={y}
                x2={width - CHART_PADDING.right}
                y2={y}
                stroke="var(--admin-border)"
                strokeWidth="1"
                strokeDasharray={index === 0 ? undefined : '3 3'}
              />
              <text
                x={CHART_PADDING.left - 6}
                y={y + 3}
                textAnchor="end"
                fill="var(--admin-text-tertiary)"
                fontSize="10"
              >
                {Math.round(tick)}
              </text>
            </g>
          );
        })}

        {data.length > 1 && (
          <>
            <polygon points={areaPoints} fill={color} opacity="0.1" />
            <polyline
              points={polylinePoints}
              fill="none"
              stroke={color}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </>
        )}

        {data.map((item, index) => (
          <circle
            key={index}
            cx={xFor(index)}
            cy={yFor(item.value)}
            r="3"
            fill={color}
            stroke="var(--admin-surface)"
            strokeWidth="1.5"
          >
            <title>
              {item.date}: {item.value}
            </title>
          </circle>
        ))}

        {data.map((item, index) => {
          const showLabel =
            data.length <= 10 || index === 0 || index === data.length - 1 || index % Math.ceil(data.length / 6) === 0;
          if (!showLabel) return null;
          return (
            <text
              key={`label-${index}`}
              x={xFor(index)}
              y={height - 6}
              textAnchor="middle"
              fill="var(--admin-text-tertiary)"
              fontSize="9"
            >
              {item.date.length > 5 ? item.date.slice(5) : item.date}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
