import { ArrowRight, Building2, Crown, Flag, MapPin, ScrollText } from "lucide-react";
import type { HistoryEvent } from "./simulation-lesson";
import styles from "./history-exhibit.module.css";

export function HistoryExhibit({ event, demonstrated }: { event: HistoryEvent; demonstrated: boolean }) {
  const [actor, counterpart] = event.actors;
  const territory = { name: event.place, role: "Territory reached", icon: MapPin };
  const ruler = { name: actor, role: "Ruler", icon: Crown };
  const layouts = {
    subordination: [
      { name: actor, role: "Subordinate", icon: Flag },
      { name: counterpart, role: "Overlord", icon: Crown },
    ],
    transfer: [
      { name: counterpart, role: "Former ruler", icon: Flag },
      { name: actor, role: "New ruler", icon: Flag },
    ],
    founding: [
      { name: actor, role: "Founder", icon: Flag },
      { name: event.detail ?? event.place ?? "New kingdom", role: "Founded", icon: Building2 },
    ],
    expansion: [ruler, territory],
    contest: event.actors.map((name) => ({ name, role: "Rival power", icon: Flag })),
    recognition: [ruler, { name: event.detail, role: /\britual\b/i.test(event.quote) ? "Ritual" : "Title", icon: ScrollText }],
  };
  const actors = layouts[event.action];
  const isContest = event.action === "contest";
  const isTransfer = event.action === "transfer";
  const place = event.action === "expansion" ? null : event.place;

  return <span className={styles.board} aria-hidden data-history-action={event.action} data-demonstrated={demonstrated}>
    {place && <span className={styles.place}><MapPin size={13} /> {place}</span>}
    <span className={styles.actors}>
      {actors.map(({ name, role, icon: Icon }, index) => <span className={styles.actor} key={`${name}-${index}`}>
        <span className={styles.actorBadge}><Icon strokeWidth={1.65} /></span>
        <span className={styles.actorName}>{name}</span>
        <span className={styles.actorRole}>{role}</span>
      </span>)}
    </span>
    {isTransfer ? <span className={styles.controlTrack}>
      <span className={styles.controlToken}><Crown size={13} /> Control</span>
    </span> : isContest ? <span className={styles.disputedTrack}>Contested</span> :
      <span className={styles.relation}><ArrowRight size={19} /></span>}
  </span>;
}
