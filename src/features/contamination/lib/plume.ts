import type {
  Burn, ContaminationReport, ContaminationRejection, PlumeImpact, PortId,
} from '../../../shared/document';
import type { Vec } from '../../../shared/geometry';
import { cross, dot, length, normalize, sub } from '../../../shared/geometry';
import {
  BRAKE_DEPOSIT_FACTOR, DEPOSIT_RAMP, DEPOSIT_SCALE, PLUME_HALF_ANGLE,
  PLUME_PASS_DELAY, PLUME_SHARPNESS, SAMPLE_GRID, WING_LIMIT, WING_SEGMENTS,
  segmentSamplePoints, wingPose,
} from '../model/wing';

/**
 * 喷流沉积结算。
 *
 * 每次点火的喷流沿推力反向（axis = normalize(-delta)）呈锥状扩散；在喷流
 * 扫过翡翠站翼阵的时刻（点火后 PLUME_PASS_DELAY），用同一时刻的翼阵朝向
 * 把锥与 8 个翼段矩形求交，得到各段沉积量。沉积随点火逐股累加，任何翼段
 * 累计超过 WING_LIMIT 即形成污染拒收。
 */

function segmentDeposits(axis: Vec, strength: number, passageTime: number, roleFactor: number): number[] {
  const pose = wingPose(passageTime);
  const coneTan = Math.tan(PLUME_HALF_ANGLE);
  return WING_SEGMENTS.map((segment) => {
    let accumulated = 0;
    for (const point of segmentSamplePoints(segment, pose)) {
      const relative = sub(point, pose.center);
      const forward = dot(relative, axis);
      if (forward <= 0.2) continue; // 锥顶后方不受喷流
      const lateral = Math.abs(cross(axis, relative));
      const coneRadius = forward * coneTan + 0.8;
      const angular = Math.exp(-PLUME_SHARPNESS * (lateral * lateral) / (coneRadius * coneRadius));
      const spread = Math.exp(-((forward / 34) ** 2));
      accumulated += strength * DEPOSIT_SCALE * roleFactor * angular * spread;
    }
    // 对 SAMPLE_GRID^2 个采样取均值，等价于翼段面积上的平均沉积密度
    return accumulated / (SAMPLE_GRID * SAMPLE_GRID);
  });
}

function roleOf(burn: Burn, index: number): PlumeImpact['role'] {
  if (burn.label.includes('制动')) return 'brake';
  if (burn.label.includes('转移') || index === 0) return 'transfer';
  return 'other';
}

/** 对一趟以翡翠站为目标的航程做完整污染结算；其他站点暂无翼阵模型 */
export function assessContamination(target: PortId, burns: readonly Burn[]): ContaminationReport | null {
  if (target !== 'jade' || burns.length === 0) return null;

  const plumes: PlumeImpact[] = burns.map((burn, burnIndex) => {
    const role = roleOf(burn, burnIndex);
    const axis = normalize({ x: -burn.delta.x, y: -burn.delta.y });
    const passageTime = burn.time + PLUME_PASS_DELAY;
    const roleFactor = role === 'brake' ? BRAKE_DEPOSIT_FACTOR : 1;
    const deposits = segmentDeposits(axis, length(burn.delta), passageTime, roleFactor);
    let topSegmentId = WING_SEGMENTS[0].id;
    let topDeposit = -1;
    deposits.forEach((value, index) => {
      if (value > topDeposit) {
        topDeposit = value;
        topSegmentId = WING_SEGMENTS[index].id;
      }
    });
    const pose = wingPose(passageTime);
    return {
      burnIndex,
      label: burn.label,
      role,
      time: burn.time,
      passageTime,
      origin: burn.position ?? pose.center,
      magnitude: length(burn.delta),
      axis,
      hub: pose.center,
      phi: pose.phi,
      deposits,
      topSegmentId,
      topDeposit: Math.max(0, topDeposit),
    };
  });

  const cumulative = WING_SEGMENTS.map((_, segmentIndex) =>
    plumes.reduce((sum, plume) => sum + plume.deposits[segmentIndex], 0));
  const lastBurn = plumes[plumes.length - 1].deposits.slice();
  const maxCumulative = Math.max(...cumulative);
  const maxLastBurn = Math.max(...lastBurn);
  const overIds = WING_SEGMENTS.filter((_, index) => cumulative[index] > WING_LIMIT + 1e-9)
    .map(segment => segment.id);

  const decisiveIndex = cumulative.indexOf(maxCumulative);
  const decisiveSegment = WING_SEGMENTS[decisiveIndex];
  const transferPlume = plumes.find(plume => plume.role === 'transfer') ?? plumes[0];
  const brakePlume = plumes.filter(plume => plume.role === 'brake').at(-1) ?? plumes.at(-1)!;
  const rejected = maxCumulative > WING_LIMIT + 1e-9;
  const decisive: ContaminationRejection | null = rejected
    ? {
        segmentId: decisiveSegment.id,
        segmentLabel: decisiveSegment.label,
        transfer: transferPlume.deposits[decisiveIndex],
        brake: brakePlume.deposits[decisiveIndex],
        total: cumulative[decisiveIndex],
        limit: WING_LIMIT,
      }
    : null;

  return {
    station: 'jade',
    limit: WING_LIMIT,
    segments: WING_SEGMENTS,
    plumes,
    cumulative,
    lastBurn,
    maxCumulative,
    maxLastBurn,
    overIds,
    lastBurnPassed: maxLastBurn <= WING_LIMIT + 1e-9,
    cumulativePassed: !rejected,
    rejected,
    decisive,
  };
}

/**
 * 回放时刻 t 的翼段污量（在喷流扫过时刻后用短 ramp 长出，便于星图动画）。
 * 返回与 WING_SEGMENTS 同序的当前污量。
 */
export function heatAt(report: ContaminationReport, time: number): number[] {
  return WING_SEGMENTS.map((_, segmentIndex) =>
    report.plumes.reduce((sum, plume) => {
      const since = time - plume.passageTime;
      if (since < 0) return sum;
      const ramp = Math.min(1, since / DEPOSIT_RAMP);
      return sum + plume.deposits[segmentIndex] * ramp;
    }, 0));
}

/** 某股喷流在时刻 t 的扫掠闪光强度 0..1（星图锥叠加用） */
export function sweepFlash(plume: PlumeImpact, time: number): number {
  const delta = Math.abs(time - plume.passageTime);
  return Math.exp(-((delta / 2.4) ** 2));
}

/** 点火后喷流锥在点火点的扩散/淡出强度（星图点火锥用） */
export function exhaustPuff(plume: PlumeImpact, time: number): { expansion: number; alpha: number } {
  const age = time - plume.time;
  if (age < 0 || age > 10) return { expansion: 0, alpha: 0 };
  const expansion = Math.min(1, age / 5);
  const alpha = Math.max(0, 1 - age / 10);
  return { expansion, alpha };
}
