import React from 'react';
import { JERRY_GOLD, JERRY_INK } from '../../components/ui/jerry/jerryArt';
import { LEFT, RIGHT, splitAtZero, WIDTH } from './runwayGeometry';

const TOP = 26;
const RED = '#C42B2B';

const Coin = ({ x, y }) => (
  <g stroke={JERRY_INK}>
    <circle cx={x} cy={y} r="9" fill={JERRY_GOLD} strokeWidth="2.2" />
    <circle cx={x} cy={y} r="4.5" fill="none" strokeWidth="1.4" />
  </g>
);

/**
 * Đường tiền vẽ bằng nét mực. `marker`: { day, date, name } của khoản định kỳ ghi ngay trên hình;
 * `endLabel`: số cuối tháng, chỉ ghi khi đường kết thúc dưới 0.
 */
export function RunwayChart({ mode, points, days, marker, endLabel, todayLabel, zeroLabel, lastLabel, label }) {
  const flat = mode === 'empty' || mode === 'last';
  const balances = points.map((point) => point.balance);
  const max = Math.max(0, ...balances);
  const min = Math.min(0, ...balances);
  const bottom = flat ? 78 : 144;
  const height = flat ? 100 : min < 0 ? 172 : 150;
  const floor = flat ? bottom : min < 0 ? bottom : 120;
  const x = (day) => LEFT + (day / Math.max(1, days)) * (RIGHT - LEFT);
  const y = (balance) => (max === min ? floor : TOP + ((max - balance) / (max - min)) * (floor - TOP));
  const zero = flat ? floor : y(0);
  const path = (run) => run.map((point, index) => `${index ? 'L' : 'M'}${x(point.day).toFixed(1)} ${y(point.balance).toFixed(1)}`).join('');
  const runs = flat ? [] : splitAtZero(points);
  const end = points[points.length - 1];
  const markerTop = marker && Math.min(...points.filter((point) => point.day === marker.day).map((point) => y(point.balance)));

  return (
    <svg className="forecast-slip__chart" viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label={label}>
      <defs>
        <pattern id="forecast-slip-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0V6" stroke={RED} strokeWidth="1.4" opacity=".45" />
        </pattern>
      </defs>
      <path d={`M4 ${zero}H${WIDTH - 4}`} stroke={JERRY_INK} strokeWidth="2" strokeLinecap="round" />
      {!flat && Array.from({ length: days + 1 }, (_, day) => (
        <path key={day} d={`M${x(day)} ${zero}v${day === 0 || day === days || day === marker?.day ? 6 : 3}`} stroke={JERRY_INK} strokeWidth="1.5" />
      ))}
      <text x="6" y={zero + 17}>{zeroLabel}</text>

      {mode === 'empty' && <path d={`M${LEFT} ${TOP}H${RIGHT}`} className="forecast-slip__line" strokeDasharray="1 8" />}
      {mode === 'last' && <path d={`M${LEFT} ${TOP}L${RIGHT} ${TOP + 14}`} className="forecast-slip__line" opacity=".28" />}
      {runs.map((run, index) => run.below ? (
        <g key={index}>
          <path d={`${path(run.points)}L${x(run.points[run.points.length - 1].day)} ${zero}L${x(run.points[0].day)} ${zero}Z`} fill="url(#forecast-slip-hatch)" />
          <path d={path(run.points)} className="forecast-slip__line is-below" />
        </g>
      ) : <path key={index} d={path(run.points)} className="forecast-slip__line" />)}

      {mode === 'last' ? (
        <>
          <Coin x={RIGHT} y={TOP + 14} />
          <text x={WIDTH - 4} y="20" textAnchor="end" className="is-strong">{lastLabel}</text>
        </>
      ) : (
        <>
          <Coin x={LEFT} y={flat ? TOP : y(points[0].balance)} />
          <text x="30" y={(flat ? TOP : y(points[0].balance)) - 8} className="is-strong">{todayLabel}</text>
        </>
      )}
      {(mode === 'ok' || mode === 'scheduled') && <Coin x={x(days)} y={y(end.balance)} />}
      {marker && (
        <>
          <text x={x(marker.day) + 5} y={markerTop - 19} className="is-strong">{marker.date}</text>
          <text x={x(marker.day) + 5} y={markerTop - 5}>{marker.name}</text>
        </>
      )}
      {endLabel && <text x={RIGHT + 4} y={y(end.balance) + 20} textAnchor="end" className="is-strong is-below">{endLabel}</text>}
    </svg>
  );
}
