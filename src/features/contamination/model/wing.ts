import type { WingSegmentInfo } from '../../../shared/document';
import type { Vec } from '../../../shared/geometry';
import { add, scale, vec } from '../../../shared/geometry';
import { portState } from '../../orbits';

/**
 * 翡翠站（jade）太阳翼污染模型。
 *
 * 星图是轨道平面的俯视示意：翡翠站携带左右两片太阳翼，每片再分 4 个
 * 可独立结算的翼段，共 8 段。翼展轴相对世界坐标的朝向随星系时钟变化
 * （轨道方位 + 太阳跟踪云台的慢摆），因此同一喷流在不同点火时机扫到的
 * 翼段并不相同。
 */

export const WING_STATION = 'jade' as const;

/** 单段累计污量上限（污染指数），超过即拒收交付 */
export const WING_LIMIT = 100;

export const SEGMENTS_PER_SIDE = 4;
/** 单侧翼展长度（星图坐标单位），左右翼各从站心向外延伸 */
export const WING_HALF_SPAN = 26;
/** 翼板弦宽 */
export const WING_CHORD = 7;
export const SEGMENT_LENGTH = WING_HALF_SPAN / SEGMENTS_PER_SIDE;

/** 喷流锥半角（弧度） */
export const PLUME_HALF_ANGLE = 0.36;
/** 锥内沉积的角向锐度 */
export const PLUME_SHARPNESS = 2.6;
/** 沉积量整体刻度 */
export const DEPOSIT_SCALE = 15.2;
/** 交会制动属于较小的姿控喷流，单股沉积权重低于主转移喷流 */
export const BRAKE_DEPOSIT_FACTOR = 0.6;
/** 点火到喷流扫过翼阵的传播时延（星系时钟 tick） */
export const PLUME_PASS_DELAY = 2.5;
/** 翼阵云台慢摆参数：幅度 / 周期 / 初相 */
export const GIMBAL_AMPLITUDE = 0.5;
export const GIMBAL_PERIOD = 47;
export const GIMBAL_PHASE = 1.1;
/** 翼段矩形采样网格密度 */
export const SAMPLE_GRID = 9;
/** 回放时沉积从 0 长到结算值的 ramp 时长 */
export const DEPOSIT_RAMP = 1.6;

const TAU = Math.PI * 2;

function buildSegments(): readonly WingSegmentInfo[] {
  const list: WingSegmentInfo[] = [];
  for (const side of [
    { id: 'left', code: 'L', name: '左翼', sign: -1 },
    { id: 'right', code: 'R', name: '右翼', sign: 1 },
  ] as const) {
    for (let i = 0; i < SEGMENTS_PER_SIDE; i += 1) {
      // i=0 为靠近站心的内段，i=3 为翼尖段
      const u = side.sign * (i + 0.5) * SEGMENT_LENGTH;
      list.push({
        id: `${side.code}${i + 1}`,
        label: `${side.name} ${i + 1} 段`,
        side: side.id,
        index: i,
        u,
      });
    }
  }
  return list;
}

export const WING_SEGMENTS: readonly WingSegmentInfo[] = buildSegments();

export interface WingPose {
  center: Vec;
  /** 翼展轴世界角（弧度） */
  phi: number;
  /** 翼展方向单位向量 */
  eu: Vec;
  /** 翼弦方向单位向量 */
  ev: Vec;
}

/** 翡翠站翼展轴在时刻 t 的世界朝向 */
export function wingSpanAngle(time: number): number {
  const station = portState(WING_STATION, time);
  const orbitAngle = Math.atan2(station.position.y, station.position.x);
  return orbitAngle + Math.PI / 2
    + GIMBAL_AMPLITUDE * Math.sin((TAU * time) / GIMBAL_PERIOD + GIMBAL_PHASE);
}

/** 时刻 t 的翼阵位姿（站心位置 + 翼展/翼弦基向量） */
export function wingPose(time: number): WingPose {
  const center = portState(WING_STATION, time).position;
  const phi = wingSpanAngle(time);
  return {
    center,
    phi,
    eu: vec(Math.cos(phi), Math.sin(phi)),
    ev: vec(-Math.sin(phi), Math.cos(phi)),
  };
}

/** 翼段 k 矩形四个角附近的采样点（含中心网格），用于锥-段求交 */
export function segmentSamplePoints(segment: WingSegmentInfo, pose: WingPose): Vec[] {
  const points: Vec[] = [];
  const mid = (SAMPLE_GRID - 1) / 2;
  for (let i = 0; i < SAMPLE_GRID; i += 1) {
    for (let j = 0; j < SAMPLE_GRID; j += 1) {
      const along = ((i - mid) / mid) * 0.5; // -0.5..0.5 倍段长
      const chord = ((j - mid) / mid) * 0.5; // -0.5..0.5 倍弦宽
      points.push(add(
        pose.center,
        add(
          scale(pose.eu, segment.u + along * SEGMENT_LENGTH),
          scale(pose.ev, chord * WING_CHORD),
        ),
      ));
    }
  }
  return points;
}
