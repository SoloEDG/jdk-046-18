import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Play, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import type { ActiveOrder, FlightPlan, Voyage } from '../../../shared/document';
import { round } from '../../../shared/geometry';
import {
  ARRANGEMENTS, evaluateAllArrangements, type ArrangementEvaluation,
} from '../lib/arrangements';
import { WING_SEGMENTS } from '../model/wing';

interface Props {
  order: ActiveOrder | null;
  plan: FlightPlan;
  forecast: Voyage | null;
  locked: boolean;
  onApply: (plan: FlightPlan) => void;
  onDrillReplay: (arrangementId: string) => void;
}

const KIND_BADGE: Record<string, { text: string; cls: string }> = {
  trap: { text: '陷阱路线', cls: 'kind-trap' },
  timing: { text: '改时机', cls: 'kind-safe' },
  direction: { text: '改方向', cls: 'kind-safe' },
  late: { text: '时机+短转移', cls: 'kind-safe' },
};

function Gate({ pass, label, value }: { pass: boolean; label: string; value: string }) {
  return <span className={'gate ' + (pass ? 'gate-pass' : 'gate-fail')}>
    {pass ? <Check size={11} /> : <AlertTriangle size={11} />}{label} <b>{value}</b>
  </span>;
}

function WingLedger({ evaluation }: { evaluation: ArrangementEvaluation }) {
  const { report } = evaluation;
  const transfer = report.plumes.find(p => p.role === 'transfer') ?? report.plumes[0];
  const brake = report.plumes.filter(p => p.role === 'brake').at(-1) ?? report.plumes.at(-1)!;
  return <div className="wing-ledger">
    <div className="ledger-head">
      <strong>翼段沉积台账 · {evaluation.arrangement.name}</strong>
      <span className="meta">上限 {report.limit} · 单位 污染指数</span>
    </div>
    <div className="ledger-rows">
      {WING_SEGMENTS.map((segment, index) => {
        const total = report.cumulative[index];
        const over = total > report.limit + 1e-9;
        const tPart = transfer.deposits[index] ?? 0;
        const bPart = brake.deposits[index] ?? 0;
        const scaleMax = report.limit * 1.25;
        const tWidth = (tPart / scaleMax) * 100;
        const bWidth = (bPart / scaleMax) * 100;
        return <div key={segment.id} className={'ledger-row ' + (over ? 'over' : '')}>
          <span className="ledger-seg" title={segment.label}>{segment.id}</span>
          <div className="ledger-track">
            <i className="ledger-transfer" style={{ width: tWidth + '%' }} />
            <i className="ledger-brake" style={{ left: tWidth + '%', width: bWidth + '%' }} />
            <em className="ledger-limit" style={{ left: (report.limit / scaleMax) * 100 + '%' }} />
          </div>
          <span className={'ledger-value numeric ' + (over ? 'text-danger' : total > report.limit * 0.85 ? 'text-warn' : '')}>
            {round(total)}
          </span>
        </div>;
      })}
    </div>
    <div className="ledger-legend">
      <span><i className="dot-transfer" />转移喷流</span>
      <span><i className="dot-brake" />制动喷流</span>
      <span><i className="dot-limit" />拒收线 {report.limit}</span>
    </div>
    {evaluation.arrangement.kind === 'trap' && <div className="trap-callout">
      <AlertTriangle size={14} />
      <span>
        末次点火单独核验：全翼段峰值 <b>{round(report.maxLastBurn)}</b> ≤ {report.limit}，会被放行；
        但 <b>{report.overIds.join('、')}</b> 累计达 <b>{round(report.maxCumulative)}</b>，
        转移 + 制动历史叠加后超限 → 实际结算为<b>污染拒收</b>。
      </span>
    </div>}
  </div>;
}

export function ContaminationPanel({ order, plan, forecast, locked, onApply, onDrillReplay }: Props) {
  const [selectedId, setSelectedId] = useState(ARRANGEMENTS[0].id);
  const evaluations = useMemo(() => evaluateAllArrangements(0), []);
  const selected = evaluations.find(item => item.arrangement.id === selectedId) ?? evaluations[0];
  const liveReport = forecast?.contamination ?? null;
  const liveIsJade = Boolean(order && order.target === 'jade' && liveReport);
  const planMatches = (candidate: FlightPlan) =>
    plan.wait === candidate.wait && plan.coast === candidate.coast
    && plan.correction.x === candidate.correction.x && plan.correction.y === candidate.correction.y
    && plan.guidedBrake === candidate.guidedBrake;

  return <section className="panel contamination-panel" aria-label="翼面污染约束">
    <div className="panel-head">
      <h2><ShieldAlert size={16} /> 翼面污染约束</h2>
      <span className="meta">翡翠站 · JADE 太阳翼 8 段</span>
    </div>
    <div className="panel-body">
      <p className="contam-rule">
        每次点火的喷流沿<b>推力反向</b>扩散；命中的翼段与沉积量取决于喷流扫过时的<b>站翼朝向</b>。
        污量按翼段跨点火累计，任一翼段超过 <b>100</b> 即拒收。
      </p>

      <div className="arrangement-list">
        {evaluations.map((evaluation) => {
          const { arrangement, report } = evaluation;
          const badge = KIND_BADGE[arrangement.kind];
          const active = arrangement.id === selectedId;
          const applied = planMatches(arrangement.plan);
          return <div key={arrangement.id}
            className={'arrangement-card ' + (active ? 'selected' : '') + (arrangement.kind === 'trap' ? ' trap' : '')}
            onClick={() => setSelectedId(arrangement.id)}>
            <div className="arrangement-top">
              <strong>{arrangement.name}</strong>
              <span className={'kind-badge ' + badge.cls}>{badge.text}</span>
              {applied && <span className="applied-tag"><Check size={11} />当前方案</span>}
            </div>
            <div className="arrangement-lever">{arrangement.lever} · {arrangement.summary}</div>
            <p className="arrangement-detail">{arrangement.detail}</p>
            <div className="arrangement-metrics">
              <span>耗油 <b>{round(evaluation.fuel)} u</b></span>
              <span>抵站距离 <b className={evaluation.dockable ? '' : 'text-danger'}>{round(evaluation.arrivalDistance)} / 5</b></span>
              <span>末速 <b>0.0 / 2.7</b></span>
              <span>到港 <b>T+{evaluation.dockTime}</b> / 时限 {evaluation.deadline}</span>
            </div>
            <div className="gate-row">
              <Gate pass={report.lastBurnPassed} label="末次核验" value={round(report.maxLastBurn)} />
              <Gate pass={report.cumulativePassed} label="累计结算" value={round(report.maxCumulative)} />
            </div>
            <div className="arrangement-actions">
              <button type="button" className="arr-apply" disabled={locked}
                onClick={() => { setSelectedId(arrangement.id); onApply(arrangement.plan); }}>
                <Sparkles size={13} /> 采用此安排
              </button>
              {arrangement.kind === 'trap' && <button type="button" className="arr-drill" disabled={locked}
                onClick={() => { setSelectedId(arrangement.id); onDrillReplay(arrangement.id); }}>
                <Play size={13} /> 回放陷阱路线
              </button>}
            </div>
          </div>;
        })}
      </div>

      <WingLedger evaluation={selected} />

      <div className={'live-plan-verdict ' + (liveIsJade ? (liveReport!.rejected ? 'is-reject' : 'is-ok') : 'is-idle')}>
        {liveIsJade ? <>
          {liveReport!.rejected ? <AlertTriangle size={15} /> : <ShieldCheck size={15} />}
          <span>
            当前机动方案（左侧滑块可实时改方向/时机）：
            {liveReport!.rejected
              ? <>累计超限翼段 <b className="text-danger">{liveReport!.overIds.join('、')}</b>，执行将被污染拒收</>
              : <>累计峰值 <b>{round(liveReport!.maxCumulative)}</b>，污染约束通过</>}
          </span>
        </> : <span className="live-idle">
          上方四种安排均针对同一交付「翡翠医疗补给（曙光港 → 翡翠站）」在 T+0 结算；点击「采用」会接单并载入安排，或直接「回放陷阱路线」查看星图结算。
        </span>}
      </div>
    </div>
  </section>;
}
