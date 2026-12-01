import type { ActiveOrder, FlightEvent, FlightFrame, FlightPlan, FlightResult, Voyage } from '../../../shared/document';
import { add, scale } from '../../../shared/geometry';
import { HULL_MASS, loadMass, shipMass } from '../../cargo';
import { assessContamination } from '../../contamination/lib/plume';
import { DEPOSIT_RAMP } from '../../contamination/model/wing';
import { portState } from '../../orbits';
import { settleDock } from '../../orders';
import { fuelFor, makeBurns } from '../lib/burns';
import { canDock } from '../lib/capture';
import { ARRIVAL_TAIL, STEP } from './constants';

interface Input {
  id: number;
  order: ActiveOrder;
  plan: FlightPlan;
  cargoIds: readonly string[];
  time: number;
  fuel: number;
}

export function simulateVoyage({ id, order, plan, cargoIds, time, fuel }: Input): Voyage {
  const burns = makeBurns(order, plan, time);
  const contamination = assessContamination(order.target, burns);
  const launch = burns[0].time;
  const limit = launch + plan.coast + ARRIVAL_TAIL;
  let frame: FlightFrame = { time, ...portState(order.origin, time), fuel, mass: shipMass(cargoIds) };
  const frames = [frame];
  const events: FlightEvent[] = [];
  let result: FlightResult = 'missed';
  let reward = 0;
  let dockedAt: number | null = null;

  for (let next = time; next <= limit + STEP; ) {
    const dt = next - frame.time;
    const state = next <= launch ? portState(order.origin, next)
      : { position: add(frame.position, scale(frame.velocity, dt)), velocity: frame.velocity };
    frame = { ...frame, ...state, time: next };
    const burn = burns.find(item => Math.abs(item.time - next) < 1e-7);
    if (burn) {
      const cost = fuelFor(burn, frame.mass);
      if (cost > frame.fuel + 1e-7) {
        result = 'outOfFuel';
        events.push({ time: next, kind: 'miss', label: '点火失败 · 燃料不足' });
        frames.push(frame);
        break;
      }
      frame = { ...frame, fuel: Math.max(0, frame.fuel - cost), velocity: add(frame.velocity, burn.delta) };
      events.push({ time: next, kind: burn === burns[0] ? 'launch' : 'burn', label: burn.label });
    }
    if (next > launch && canDock(frame, order.target)) {
      dockedAt = next;
      ({ result, reward } = settleDock(order, cargoIds, next));
      const baseDelivered = result === 'delivered';
      const contaminated = baseDelivered && contamination?.rejected === true;
      if (contaminated && contamination?.decisive) {
        const hit = contamination.decisive;
        result = 'contaminated';
        reward = 0;
        events.push({
          time: next, kind: 'dock',
          label: `交会 · 污染拒收（${hit.segmentId} 段累计 ${hit.total.toFixed(1)} > ${hit.limit}）`,
        });
      } else {
        const delivered = baseDelivered;
        if (delivered) frame = { ...frame, mass: Math.max(HULL_MASS, frame.mass - loadMass(order.cargoIds)) };
        events.push({ time: next, kind: 'dock', label: baseDelivered ? '交会 · 已卸货' : '交会 · 未交付' });
      }
      frames.push(frame);
      break;
    }
    if (next >= limit) {
      events.push({ time: next, kind: 'miss', label: '错过交会 · 拖船返航' });
      frames.push(frame);
      break;
    }
    frames.push(frame);
    const upcoming = burns.find(item => item.time > next + 1e-7);
    next = Math.min(next + STEP, upcoming?.time ?? Infinity, limit);
  }

  // 喷流扫过翼阵的污染事件（按扫掠时刻插入回放事件流）
  if (contamination) {
    for (const plume of contamination.plumes) {
      events.push({
        time: plume.passageTime,
        kind: 'contam',
        label: `${plume.label}喷流扫过 · ${plume.topSegmentId} 段 +${plume.topDeposit.toFixed(1)}`,
      });
    }
    events.sort((a, b) => a.time - b.time);
  }

  // 回放末帧覆盖最后一股喷流扫过翼阵并完成沉积的时刻，
  // 使回放终点的星图翼段颜色与最终污染结算一致；已交会的飞船随站停靠，
  // 末帧位置取翡翠站在该时刻的星历位置，避免船与翼阵错位。
  if (dockedAt !== null && contamination) {
    const settleTime = Math.max(...contamination.plumes.map(plume => plume.passageTime)) + DEPOSIT_RAMP;
    const lastFrame = frames[frames.length - 1]!;
    if (settleTime > lastFrame.time + 1e-7) {
      const dockedState = portState(order.target, settleTime);
      frames.push({
        ...lastFrame,
        time: settleTime,
        position: dockedState.position,
        velocity: dockedState.velocity,
      });
    }
  }

  return { id, origin: order.origin, order, frames, events, burns, contamination, result, reward };
}
