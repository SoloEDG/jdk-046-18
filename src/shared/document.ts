import type { Vec } from './geometry';

export type PortId = 'dawn' | 'jade' | 'ember';

export interface Contract {
  id: string;
  title: string;
  origin: PortId;
  target: PortId;
  cargoIds: readonly string[];
  duration: number;
  reward: number;
}

export interface ActiveOrder extends Contract {
  deadline: number;
}

export interface FlightPlan {
  wait: number;
  coast: number;
  correction: Vec;
  guidedBrake: boolean;
}

export interface Burn {
  time: number;
  delta: Vec;
  label: string;
  /** 点火瞬间飞船在星图坐标系中的位置，用于绘制喷流锥 */
  position?: Vec;
}

export interface FlightFrame {
  time: number;
  position: Vec;
  velocity: Vec;
  fuel: number;
  mass: number;
}

export type FlightEventKind = 'launch' | 'burn' | 'dock' | 'miss' | 'contam';

export interface FlightEvent {
  time: number;
  kind: FlightEventKind;
  label: string;
}

export type FlightResult = 'delivered' | 'late' | 'missed' | 'outOfFuel' | 'incomplete' | 'contaminated';

/** 翡翠站太阳翼的单个翼段（左翼/右翼各四段） */
export interface WingSegmentInfo {
  id: string;
  label: string;
  side: 'left' | 'right';
  /** 从翼根向翼尖的序号，0 起 */
  index: number;
  /** 沿翼展方向相对站心的局部坐标（负值为左翼） */
  u: number;
}

/** 单次点火的喷流对翼阵的沉积结算 */
export interface PlumeImpact {
  burnIndex: number;
  label: string;
  role: 'transfer' | 'brake' | 'other';
  time: number;
  /** 喷流扫过翼阵的时刻（点火 + 传播时延），此时翼朝向才是结算朝向 */
  passageTime: number;
  /** 点火点（飞船位置），用于星图上绘制喷流锥 */
  origin: Vec;
  magnitude: number;
  /** 喷流轴单位向量，取推力反向 */
  axis: Vec;
  /** 喷流扫过时翼阵中心（翡翠站）位置 */
  hub: Vec;
  /** 喷流扫过时翼展轴的世界角（弧度） */
  phi: number;
  /** 每个翼段的沉积量，顺序与 WING_SEGMENTS 一致 */
  deposits: number[];
  topSegmentId: string;
  topDeposit: number;
}

export interface ContaminationRejection {
  segmentId: string;
  segmentLabel: string;
  /** 转移喷流在该段的沉积 */
  transfer: number;
  /** 末次（制动）喷流在该段的沉积 */
  brake: number;
  total: number;
  limit: number;
}

export interface ContaminationReport {
  station: PortId;
  limit: number;
  segments: readonly WingSegmentInfo[];
  plumes: readonly PlumeImpact[];
  /** 各翼段跨全部点火的累计污量 */
  cumulative: number[];
  /** 只看末次点火时各翼段的污量 */
  lastBurn: number[];
  maxCumulative: number;
  maxLastBurn: number;
  /** 累计超限的翼段 id */
  overIds: string[];
  /** 只按末次点火核验是否放行 */
  lastBurnPassed: boolean;
  /** 按历史累计结算是否合规 */
  cumulativePassed: boolean;
  rejected: boolean;
  decisive: ContaminationRejection | null;
}

export interface Voyage {
  id: number;
  origin: PortId;
  order: ActiveOrder;
  frames: readonly FlightFrame[];
  events: readonly FlightEvent[];
  burns: readonly Burn[];
  contamination: ContaminationReport | null;
  result: FlightResult;
  reward: number;
}

export interface Ship {
  port: PortId;
  fuel: number;
}
