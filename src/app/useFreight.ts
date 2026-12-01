import { useEffect, useMemo, useState } from 'react';
import type { Contract, FlightPlan, Voyage } from '../shared/document';
import { shipMass } from '../features/cargo';
import { ARRANGEMENTS, findCompliantPlan } from '../features/contamination';
import { CONTRACTS, acceptOrder } from '../features/orders';
import { choosePlan, simulateVoyage } from '../features/maneuvers';
import { endTime, playbackTime, startTime } from '../features/replay';
import { bookOrder, changeCargo, dockAndSettle, initialSession, refuel } from './operations';

export function useFreight() {
  const [session, setSession] = useState(initialSession);
  const [flight, setFlight] = useState<Voyage | null>(null);
  const [clock, setClock] = useState(0);
  const [cursor, setCursor] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const mass = shipMass(session.cargoIds);
  const forecast = useMemo(() => session.order ? simulateVoyage({
    id: session.voyages + 1, order: session.order, plan: session.plan,
    cargoIds: session.cargoIds, time: session.time, fuel: session.ship.fuel,
  }) : null, [session]);

  useEffect(() => {
    if (!flight) return;
    const start = performance.now();
    let animation = 0;
    const advance = (now: number) => {
      const time = playbackTime(flight, startTime(flight) + (now - start) * .025);
      setClock(time);
      if (time < endTime(flight)) animation = requestAnimationFrame(advance);
      else {
        setSession(current => dockAndSettle(current, flight));
        setFlight(null);
        // 污染拒收的航程停在回放终帧，让星图直接给出超限翼段与结算
        if (flight.result === 'contaminated') {
          setPlaying(false);
          setCursor(endTime(flight));
        }
      }
    };
    animation = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(animation);
  }, [flight]);

  useEffect(() => {
    const archive = session.archive;
    if (!playing || !archive) return;
    let previous = performance.now();
    let animation = 0;
    const advance = (now: number) => {
      const elapsed = (now - previous) * .016;
      previous = now;
      setCursor(value => playbackTime(archive, (value ?? startTime(archive)) + elapsed));
      animation = requestAnimationFrame(advance);
    };
    animation = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(animation);
  }, [playing, session.archive]);

  useEffect(() => {
    if (session.archive && cursor !== null && cursor >= endTime(session.archive)) setPlaying(false);
  }, [cursor, session.archive]);

  const seek = (value: number | null) => {
    setPlaying(false);
    setCursor(value);
  };

  const edit = (action: (current: typeof session) => typeof session) => {
    if (flight) return;
    seek(null);
    setSession(action);
  };

  /** 采用污染面板中的安排；若当前没有翡翠交付且飞船在曙光港，则先接「翡翠医疗补给」 */
  const applyArrangement = (plan: FlightPlan) => edit(current => {
    let next = current;
    if (!current.order || current.order.target !== 'jade') {
      const med = CONTRACTS.find(contract => contract.id === 'med')!;
      if (current.ship.port === med.origin) next = bookOrder(current, med);
    }
    return { ...next, plan };
  });

  /** 一键载入陷阱路线的完整演练回放：接单 + 装货 + 模拟 + 停在终帧 */
  const drillReplay = (arrangementId: string) => {
    if (flight) return;
    const arrangement = ARRANGEMENTS.find(item => item.id === arrangementId) ?? ARRANGEMENTS[0];
    const contract: Contract = CONTRACTS.find(item => item.id === 'med')!;
    const order = acceptOrder(contract, 0);
    const drill = simulateVoyage({
      id: 901, order, plan: arrangement.plan, cargoIds: [...contract.cargoIds],
      time: 0, fuel: 95,
    });
    setPlaying(false);
    setCursor(endTime(drill));
    setSession(current => ({
      ...current,
      order,
      plan: arrangement.plan,
      cargoIds: [...contract.cargoIds],
      archive: drill,
    }));
  };

  return {
    session, flight, clock, cursor, playing, forecast, mass,
    accept: (contract: Contract) => edit(current => bookOrder(current, contract)),
    cancel: () => edit(current => ({ ...current, order: null })),
    cargo: (id: string) => edit(current => changeCargo(current, id)),
    plan: (plan: FlightPlan) => edit(current => ({ ...current, plan })),
    applyArrangement,
    drillReplay,
    suggest: () => edit(current => {
      if (!current.order) return current;
      const mass = shipMass(current.cargoIds);
      // 翡翠交付的推荐必须同时满足减速交会与累计污染约束
      const compliant = current.order.target === 'jade'
        ? findCompliantPlan(current.order, current.time, mass) : null;
      return { ...current, plan: compliant ?? choosePlan(current.order, current.time, mass) };
    }),
    fuel: () => edit(refuel),
    reset: () => edit(() => initialSession),
    launch: () => {
      if (!forecast || flight) return;
      seek(null);
      setClock(startTime(forecast));
      setFlight(forecast);
    },
    seek,
    play: () => {
      if (!session.archive || flight) return;
      if (cursor === null || cursor >= endTime(session.archive)) setCursor(startTime(session.archive));
      setPlaying(!playing);
    },
  };
}
