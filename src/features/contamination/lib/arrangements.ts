import type { ActiveOrder, FlightPlan } from '../../../shared/document';
import { length, scale } from '../../../shared/geometry';
import { shipMass } from '../../cargo';
import { port } from '../../orbits/model/ports';
import { CONTRACTS } from '../../orders/model/contracts';
import { fuelFor, makeBurns } from '../../maneuvers/lib/burns';
import { assessContamination } from './plume';
import { WING_LIMIT } from '../model/wing';
import type { ContaminationReport } from '../../../shared/document';

/** 同一交付：翡翠医疗补给（曙光港 → 翡翠站，时限 56） */
export const JADE_DRILL_CONTRACT = CONTRACTS.find(contract => contract.id === 'med')!;

export type ArrangementKind = 'trap' | 'timing' | 'direction' | 'late';

export interface Arrangement {
  id: string;
  kind: ArrangementKind;
  name: string;
  /** 改变的是方向还是时机 */
  lever: string;
  summary: string;
  detail: string;
  plan: FlightPlan;
}

/**
 * 为同一趟翡翠交付准备的四种点火安排。
 * 所有方案都保持交会制动开启（末速可收敛到翡翠站允许值 2.7 以内），
 * 区别只在等待/转移时长（时机）与修正向量（点火方向）。
 *
 * 数值由 contamination 引擎按同一套几何实时结算，下面的方案参数是在
 * 全参数空间中筛出的、叙事与合规性都确定的一组。
 */
export const ARRANGEMENTS: readonly Arrangement[] = [
  {
    id: 'standard-window',
    kind: 'trap',
    name: '标准窗口',
    lever: '默认方向 · 默认时机',
    summary: '等待 10 · 转移 38 · 零修正',
    detail: '与游戏初始计划一致。转移喷流先铺满左翼外段，制动喷流又落在同一 L3 段；末次点火单独核验达标，累计却越过上限。',
    plan: { wait: 10, coast: 38, correction: { x: 0, y: 0 }, guidedBrake: true },
  },
  {
    id: 'timing-shift',
    kind: 'timing',
    name: '错时转窗',
    lever: '改变时机',
    summary: '等待 22 · 转移 30 · 零修正',
    detail: '把发射窗口后移，喷流扫过翼阵时云台朝向已错开，两股喷流都只擦过左翼内段，L3 不再被叠加。',
    plan: { wait: 22, coast: 30, correction: { x: 0, y: 0 }, guidedBrake: true },
  },
  {
    id: 'direction-trim',
    kind: 'direction',
    name: '偏航修正',
    lever: '改变方向',
    summary: '等待 24 · 转移 28 · 修正 +0.1 / −0.1',
    detail: '用 X/Y 修正改变两次点火的推力反向，喷流锥从 L3 段移开；抵站偏移 4.0，仍在翡翠站捕获半径内。',
    plan: { wait: 24, coast: 28, correction: { x: 0.1, y: -0.1 }, guidedBrake: true },
  },
  {
    id: 'late-short',
    kind: 'late',
    name: '晚窗快接',
    lever: '时机 + 短转移',
    summary: '等待 26 · 转移 26 · 零修正',
    detail: '更晚发射、更短转移弧，翼阵朝向与喷流轴近乎正交，沉积集中在翼根 L1 且远低于上限，油耗也从容。',
    plan: { wait: 26, coast: 26, correction: { x: 0, y: 0 }, guidedBrake: true },
  },
];

export interface ArrangementEvaluation {
  arrangement: Arrangement;
  report: ContaminationReport;
  fuel: number;
  arrivalDistance: number;
  arrivalSpeed: number;
  dockable: boolean;
  onTime: boolean;
  deadline: number;
  dockTime: number;
}

/** 按演练合同在时刻 0（接单即 T+0）结算一个安排 */
export function evaluateArrangement(arrangement: Arrangement, time = 0): ArrangementEvaluation {
  const order = JADE_DRILL_CONTRACT as ActiveOrder;
  const burns = makeBurns(order, arrangement.plan, time);
  const report = assessContamination(order.target, burns)!;
  const mass = shipMass(JADE_DRILL_CONTRACT.cargoIds);
  const fuel = burns.reduce((sum, burn) => sum + fuelFor(burn, mass), 0);
  const arrivalDistance = length(scale(arrangement.plan.correction, arrangement.plan.coast));
  // 开启交会制动时，制动点火后飞船速度收敛到目标站速度
  const arrivalSpeed = arrangement.plan.guidedBrake ? 0 : 99;
  const dockTime = time + arrangement.plan.wait + arrangement.plan.coast;
  const deadline = time + JADE_DRILL_CONTRACT.duration;
  return {
    arrangement,
    report,
    fuel,
    arrivalDistance,
    arrivalSpeed,
    dockable: arrivalDistance <= 5 && arrivalSpeed <= 2.7,
    onTime: dockTime <= deadline,
    deadline,
    dockTime,
  };
}

export function evaluateAllArrangements(time = 0): ArrangementEvaluation[] {
  return ARRANGEMENTS.map(arrangement => evaluateArrangement(arrangement, time));
}

/**
 * 污染约束下的油耗最优方案搜索：在时限与捕获半径内，挑选累计污量留有
 * 10% 余量（峰值 ≤ 0.9 上限）的最省油计划。非翡翠目标返回 null，
 * 由调用方回退到普通的油耗推荐。
 */
export function findCompliantPlan(order: ActiveOrder, time: number, mass: number): FlightPlan | null {
  if (order.target !== 'jade') return null;
  const captureRadius = port('jade').captureRadius;
  const maxWait = 44;
  const maxCoast = 92;
  let best: { plan: FlightPlan; cost: number } | null = null;
  for (let wait = 0; wait <= maxWait; wait += 1) {
    for (let coast = 12; coast <= maxCoast; coast += 1) {
      if (time + wait + coast > order.deadline) break;
      for (const correction of [{ x: 0, y: 0 }, { x: 0.1, y: -0.1 }, { x: -0.1, y: 0.1 }]) {
        const plan: FlightPlan = { wait, coast, correction, guidedBrake: true };
        if (length(scale(correction, coast)) > captureRadius - 0.4) continue;
        const burns = makeBurns(order, plan, time);
        const report: ContaminationReport | null = assessContamination(order.target, burns);
        if (!report || report.maxCumulative > WING_LIMIT * 0.9) continue;
        const cost = burns.reduce((sum, burn) => sum + fuelFor(burn, mass), 0);
        if (!best || cost < best.cost) best = { plan, cost };
      }
    }
  }
  return best?.plan ?? null;
}
