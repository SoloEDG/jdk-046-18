import { Droplets } from 'lucide-react';
import type { FlightEvent } from '../../../shared/document';
import { formatTime } from '../../../shared/time';

export function FlightEvents({ events, time, onSeek }: {
  events: readonly FlightEvent[]; time: number; onSeek: (time: number) => void;
}) {
  return <div className="event-list">
    {events.map((event, index) => <button className={
      'event ' + (Math.abs(time - event.time) < .05 ? 'event selected' : '') + (event.kind === 'contam' ? ' event-contam' : '')
      + (event.kind === 'dock' && event.label.includes('污染拒收') ? ' event-reject' : '')
    } key={index} onClick={() => onSeek(event.time)}>
      <span>{formatTime(event.time)}</span>
      {event.kind === 'contam' && <Droplets size={12} className="event-icon" />}
      {event.label}
    </button>)}
  </div>;
}
