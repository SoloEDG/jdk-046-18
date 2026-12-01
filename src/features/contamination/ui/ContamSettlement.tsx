import { AlertTriangle, ShieldCheck } from 'lucide-react';
import type { Voyage } from '../../../shared/document';
import { WING_SEGMENTS } from '../model/wing';

/** 回放面板中的污染实际结算卡：列出超限翼段与逐股沉积、末次核验结论 */
export function ContamSettlement({ voyage }: { voyage: Voyage | null }) {
  const report = voyage?.contamination ?? null;
  if (!report) return null;
  const rejected = report.rejected;
  return <div className={'contam-settlement ' + (rejected ? 'is-rejected' : 'is-clean')}>
    <div className="contam-settlement-head">
      {rejected ? <AlertTriangle size={15} /> : <ShieldCheck size={15} />}
      <strong>{rejected ? '污染结算 · 翡翠站拒收' : '污染结算 · 翼面合规'}</strong>
      <span className="numeric">上限 {report.limit}</span>
    </div>

    <div className="wing-heat-strip" aria-label="八段翼面累计污量">
      {WING_SEGMENTS.map((segment, index) => {
        const value = report.cumulative[index];
        const over = value > report.limit + 1e-9;
        return <div key={segment.id} className={'wing-cell ' + (over ? 'over' : value / report.limit > 0.6 ? 'warm' : '')}
          title={`${segment.label}：累计 ${value.toFixed(1)}`}>
          <span>{segment.id}</span>
          <i style={{ height: Math.min(100, (value / report.limit) * 100) + '%' }} />
        </div>;
      })}
    </div>

    {rejected && report.decisive ? (
      <div className="contam-rows">
        <div className="contam-row contam-row-over">
          <span>超限翼段 <b>{report.decisive.segmentId}</b>（{report.decisive.segmentLabel}）</span>
          <strong>{report.decisive.total.toFixed(1)} / {report.limit}</strong>
        </div>
        <div className="contam-row">
          <span>转移喷流沉积（历史累计）</span>
          <span className="numeric">{report.decisive.transfer.toFixed(1)}</span>
        </div>
        <div className="contam-row">
          <span>末次制动喷流沉积</span>
          <span className="numeric">{report.decisive.brake.toFixed(1)}</span>
        </div>
        <div className="contam-row naive">
          <span>只看末次点火的核验</span>
          <span className={report.lastBurnPassed ? 'verdict-pass' : 'verdict-fail'}>
            峰值 {report.maxLastBurn.toFixed(1)} ≤ {report.limit} · {report.lastBurnPassed ? '放行' : '不放行'}
          </span>
        </div>
        <p className="contam-note">
          末次制动喷流本身未超限，但同一片翼段先承接了转移喷流；两股沉积叠加后越过上限，按累计规则拒收交付。
        </p>
      </div>
    ) : (
      <div className="contam-rows">
        <div className="contam-row">
          <span>全翼段累计峰值</span>
          <span className="numeric">{report.maxCumulative.toFixed(1)} / {report.limit}</span>
        </div>
        <div className="contam-row">
          <span>末次点火峰值</span>
          <span className="numeric">{report.maxLastBurn.toFixed(1)}</span>
        </div>
        <p className="contam-note">两次点火的沉积均在各翼段上限以内，翡翠站同意交会卸货。</p>
      </div>
    )}
  </div>;
}
