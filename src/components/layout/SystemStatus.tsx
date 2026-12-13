import { MONITORED_SERVICES } from "../../api/healthService";
import { useSystemHealthQuery } from "../../hooks/queries";
import { BandMenu } from "../common/BandMenu";
import { CopyReconcile } from "./CopyReconcile";
import { summarizeServices } from "./serviceSummary";
import "./SystemStatus.css";

/** The band's services button (a dot and "n/n services", red naming the first failing one) and, on a click, every service with its state. */
export function SystemStatus() {
  const { data: services } = useSystemHealthQuery();
  const { tone, label } = summarizeServices(services, MONITORED_SERVICES.length);

  return (
    <BandMenu
      className={`lcars-system-status lcars-system-status--${tone}`}
      triggerClassName="lcars-system-status__trigger"
      trigger={
        <>
          <span className="lcars-system-status__dot" />
          {label}
        </>
      }
    >
      {() => (
        <>
        <ul className="lcars-system-status__list">
          {MONITORED_SERVICES.map(({ key, label: name }) => {
            const status = services?.find((s) => s.key === key)?.status;
            return (
              <li key={key} className={`lcars-system-status__item${status ? ` lcars-system-status__item--${status}` : ""}`}>
                <span className="lcars-system-status__dot" />
                <span className="lcars-system-status__name">{name}</span>
                <span className="lcars-system-status__state">{status === "up" ? "Up" : status === "down" ? "Down" : "–"}</span>
              </li>
            );
          })}
        </ul>
        <CopyReconcile />
        </>
      )}
    </BandMenu>
  );
}
