import { useEffect, useRef } from 'react';
import type { ContaminationReport, FlightFrame, PortId } from '../../../shared/document';
import type { Vec } from '../../../shared/geometry';
import { add, scale } from '../../../shared/geometry';
import { FIELD_HEIGHT, FIELD_WIDTH, stars } from '../lib/field';
import { portState } from '../lib/ephemeris';
import { PORTS } from '../model/ports';
import {
  WING_CHORD, WING_HALF_SPAN, SEGMENT_LENGTH, wingPose,
} from '../../contamination/model/wing';
import { heatAt, sweepFlash } from '../../contamination/lib/plume';

interface Props {
  time: number;
  target: PortId | null;
  ship: FlightFrame;
  trail: readonly FlightFrame[];
  forecast: boolean;
  contamination?: ContaminationReport | null;
  /** 计划预览：翼段显示 projected 终态污量，喷流以虚线ghost呈现 */
  contamProjected?: boolean;
}

const MINT: [number, number, number] = [136, 226, 184];
const AMBER: [number, number, number] = [233, 184, 104];
const RED: [number, number, number] = [255, 106, 94];

function mixColor(a: [number, number, number], b: [number, number, number], t: number): string {
  const k = Math.min(1, Math.max(0, t));
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `rgb(${r},${g},${bl})`;
}

function dirtFill(value: number, limit: number): string {
  const t = value / limit;
  if (t >= 1) return 'rgba(255,92,80,0.42)';
  if (t > 0.55) return mixColor(AMBER, RED, (t - 0.55) / 0.45).replace('rgb', 'rgba').replace(')', ',0.34)');
  return mixColor(MINT, AMBER, t / 0.55).replace('rgb', 'rgba').replace(')', ',0.22)');
}

function dirtStroke(value: number, limit: number): string {
  const t = value / limit;
  if (t >= 1) return '#ff6a5e';
  if (t > 0.55) return mixColor(AMBER, RED, (t - 0.55) / 0.45);
  return mixColor(MINT, AMBER, t / 0.55);
}

function traceSegment(ctx: CanvasRenderingContext2D, center: Vec, eu: Vec, ev: Vec, u: number) {
  const c = add(center, scale(eu, u));
  const hl = SEGMENT_LENGTH / 2;
  const hc = WING_CHORD / 2;
  const corners = [
    add(add(c, scale(eu, -hl)), scale(ev, -hc)),
    add(add(c, scale(eu, hl)), scale(ev, -hc)),
    add(add(c, scale(eu, hl)), scale(ev, hc)),
    add(add(c, scale(eu, -hl)), scale(ev, hc)),
  ];
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < corners.length; i += 1) ctx.lineTo(corners[i].x, corners[i].y);
  ctx.closePath();
}

function drawWingArray(
  ctx: CanvasRenderingContext2D,
  report: ContaminationReport | null,
  heat: number[],
  poseTime: number,
) {
  const pose = wingPose(poseTime);
  const limit = report?.limit ?? 100;
  report?.segments.forEach((segment, index) => {
    const value = heat[index] ?? 0;
    const over = report !== null && value > limit + 1e-9;
    traceSegment(ctx, pose.center, pose.eu, pose.ev, segment.u);
    ctx.fillStyle = report
      ? dirtFill(value, limit)
      : 'rgba(136,226,184,0.2)';
    ctx.fill();
    ctx.lineWidth = over ? 2.6 : report ? 1 : 1.3;
    ctx.strokeStyle = over
      ? '#ff7a6e'
      : report ? dirtStroke(value, limit) : 'rgba(150,232,198,0.9)';
    if (over) {
      ctx.shadowColor = 'rgba(255,90,80,0.9)';
      ctx.shadowBlur = 13;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  });

  // 翼展主梁
  ctx.beginPath();
  ctx.moveTo(pose.center.x - pose.eu.x * (WING_HALF_SPAN + 1), pose.center.y - pose.eu.y * (WING_HALF_SPAN + 1));
  ctx.lineTo(pose.center.x + pose.eu.x * (WING_HALF_SPAN + 1), pose.center.y + pose.eu.y * (WING_HALF_SPAN + 1));
  ctx.strokeStyle = report ? 'rgba(216,245,230,0.5)' : 'rgba(180,240,214,0.7)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 站体枢纽
  ctx.beginPath();
  ctx.arc(pose.center.x, pose.center.y, 3.6, 0, 2 * Math.PI);
  ctx.fillStyle = '#d8f5e6';
  ctx.fill();
  ctx.strokeStyle = '#88e2b8';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

/** 超限翼段的红色警示 chip（在喷流锥之后绘制，避免被锥覆盖） */
function drawOverLabels(
  ctx: CanvasRenderingContext2D,
  report: ContaminationReport,
  heat: number[],
  poseTime: number,
) {
  const pose = wingPose(poseTime);
  report.segments.forEach((segment, index) => {
    const value = heat[index] ?? report.cumulative[index] ?? 0;
    if (value <= report.limit + 1e-9) return;
    const center = add(pose.center, scale(pose.eu, segment.u));
    // 沿翼弦方向错开标注，并用引线连到翼段
    const chip = add(center, scale(pose.ev, 18));
    ctx.strokeStyle = 'rgba(255,106,94,0.85)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(center.x, center.y);
    ctx.lineTo(chip.x, chip.y);
    ctx.stroke();
    const label = `${segment.id} 超限 ${value.toFixed(0)}`;
    ctx.font = '700 10px system-ui';
    const width = ctx.measureText(label).width + 10;
    ctx.fillStyle = 'rgba(46,16,14,0.94)';
    ctx.strokeStyle = '#ff6a5e';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(chip.x - width / 2, chip.y - 9, width, 17, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ff9a8f';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, chip.x, chip.y + 0.5);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  });
}

function drawSweepCone(
  ctx: CanvasRenderingContext2D,
  hub: Vec, axis: Vec, phi: number, alpha: number,
  color: string, fillAlpha: number, dashed: boolean,
) {
  const angle = Math.atan2(axis.y, axis.x);
  const length = WING_HALF_SPAN + 12;
  ctx.save();
  if (dashed) ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(hub.x, hub.y);
  ctx.lineTo(hub.x + Math.cos(angle - alpha) * length, hub.y + Math.sin(angle - alpha) * length);
  ctx.arc(hub.x, hub.y, length, angle - alpha, angle + alpha);
  ctx.closePath();
  ctx.fillStyle = color.replace('ALPHA', String(fillAlpha));
  ctx.fill();
  ctx.strokeStyle = color.replace('ALPHA', String(Math.min(1, fillAlpha + 0.25)));
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  // 翼展方向参考线（淡）
  ctx.beginPath();
  ctx.moveTo(hub.x - Math.cos(phi) * (WING_HALF_SPAN + 4), hub.y - Math.sin(phi) * (WING_HALF_SPAN + 4));
  ctx.lineTo(hub.x + Math.cos(phi) * (WING_HALF_SPAN + 4), hub.y + Math.sin(phi) * (WING_HALF_SPAN + 4));
  ctx.strokeStyle = 'rgba(136,226,184,0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

export function OrbitCanvas({ time, target, ship, trail, forecast, contamination, contamProjected = false }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current!;
    const ctx = node.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.fillStyle = '#0b1317';
    ctx.fillRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT);
    for (const star of stars) {
      ctx.fillStyle = 'rgba(183,210,220,' + star.alpha + ')';
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }
    ctx.save();
    ctx.translate(FIELD_WIDTH / 2, FIELD_HEIGHT / 2);
    ctx.strokeStyle = '#203039';
    ctx.setLineDash([3, 6]);
    for (const item of PORTS) {
      ctx.beginPath();
      ctx.arc(0, 0, item.radius, 0, 2 * Math.PI);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.fillStyle = '#e8be78';
    ctx.shadowColor = '#e8be78';
    ctx.shadowBlur = 23;
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, 2 * Math.PI);
    ctx.fill();
    ctx.shadowBlur = 0;

    if (trail.length > 1) {
      ctx.strokeStyle = forecast ? '#94e0b8' : '#6dbad6';
      ctx.lineWidth = 1.5;
      ctx.setLineDash(forecast ? [5, 6] : []);
      ctx.beginPath();
      for (const [index, point] of trail.entries()) {
        if (index === 0) ctx.moveTo(point.position.x, point.position.y);
        else ctx.lineTo(point.position.x, point.position.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
    }

    for (const item of PORTS) {
      const { position: { x, y } } = portState(item.id, time);
      ctx.fillStyle = item.color;
      ctx.strokeStyle = item.color;
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, 2 * Math.PI);
      ctx.fill();
      if (target === item.id) {
        ctx.beginPath();
        ctx.arc(x, y, item.captureRadius + 6, 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.font = '600 12px system-ui';
      ctx.fillText(item.name, x + 12, y - 10);
    }

    // ---- 翡翠站太阳翼 + 污染结算层 ----
    if (contamination) {
      if (contamProjected) {
        const lastPlume = contamination.plumes[contamination.plumes.length - 1];
        const poseTime = lastPlume.passageTime;
        // 计划预览：翼阵画在末次扫掠时刻的位姿，颜色为最终累计污量
        drawWingArray(ctx, contamination, contamination.cumulative, poseTime);
        for (const plume of contamination.plumes) {
          const color = plume.role === 'brake' ? 'rgba(237,196,118,ALPHA)' : 'rgba(148,224,184,ALPHA)';
          drawSweepCone(ctx, plume.hub, plume.axis, plume.phi, 0.36, color, 0.05, true);
          // 标签放在锥尖外侧，避免压住翼段与超限 chip
          const angle = Math.atan2(plume.axis.y, plume.axis.x);
          const labelX = plume.hub.x + Math.cos(angle) * (WING_HALF_SPAN + 20);
          const labelY = plume.hub.y + Math.sin(angle) * (WING_HALF_SPAN + 20);
          ctx.font = '600 9px system-ui';
          ctx.textAlign = 'center';
          ctx.fillStyle = plume.role === 'brake' ? 'rgba(237,196,118,0.9)' : 'rgba(148,224,184,0.9)';
          ctx.fillText(`${plume.label}扫掠 T+${plume.passageTime.toFixed(1)}`, labelX, labelY);
          ctx.textAlign = 'left';
        }
        drawOverLabels(ctx, contamination, contamination.cumulative, poseTime);
      } else {
        const heat = heatAt(contamination, time);
        drawWingArray(ctx, contamination, heat, time);
        for (const plume of contamination.plumes) {
          // 翼面扫掠锥（回放中在扫掠时刻闪光）
          const flash = sweepFlash(plume, time);
          if (flash > 0.05) {
            const color = plume.role === 'brake' ? 'rgba(237,196,118,ALPHA)' : 'rgba(148,224,184,ALPHA)';
            drawSweepCone(ctx, plume.hub, plume.axis, plume.phi, 0.36, color, 0.16 * flash, false);
          }
          // 点火点的实际喷流锥（随时间扩散淡出）
          const age = time - plume.time;
          if (age >= 0 && age <= 10) {
            const expansion = Math.min(1, age / 5);
            const alpha = Math.max(0, 1 - age / 10);
            const angle = Math.atan2(plume.axis.y, plume.axis.x);
            const length = 12 + expansion * 42;
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(plume.origin.x, plume.origin.y);
            ctx.lineTo(plume.origin.x + Math.cos(angle - 0.36) * length, plume.origin.y + Math.sin(angle - 0.36) * length);
            ctx.arc(plume.origin.x, plume.origin.y, length, angle - 0.36, angle + 0.36);
            ctx.closePath();
            ctx.fillStyle = `rgba(255,240,214,${0.16 * alpha})`;
            ctx.fill();
            ctx.strokeStyle = `rgba(255,222,176,${0.5 * alpha})`;
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.restore();
          }
        }
        drawOverLabels(ctx, contamination, heat, time);
      }
    } else {
      // 无污染报告时仍画出翡翠站的标准太阳翼（清洁态）
      drawWingArray(ctx, null, WING_SEGMENTS_ZERO, time);
    }

    const { x, y } = ship.position;
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(ship.velocity.y, ship.velocity.x));
    ctx.fillStyle = '#fff3d8';
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-6, 5);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, -5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }, [time, target, ship, trail, forecast, contamination, contamProjected]);
  return <canvas ref={canvas} width={FIELD_WIDTH * 2} height={FIELD_HEIGHT * 2} role="img" aria-label="实时星图、飞船航迹与翡翠站翼面污染" />;
}

const WING_SEGMENTS_ZERO = [0, 0, 0, 0, 0, 0, 0, 0];
