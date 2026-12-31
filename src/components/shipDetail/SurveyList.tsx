import { Fragment } from "react";
import { GoodName } from "../common/GoodName";
import "./ShipLists.css";
import { useCountdown } from "../../hooks/useCountdown";
import { formatCountdown } from "../../utils/spaceTraders";
import { PillButton } from "../common/PillButton";
import type { ShipSurvey } from "../../api/fleetService";

interface SurveyActions {
  disabled: boolean;
  /** Why `disabled` is on, for the Extract buttons' `title` (an expired survey says so itself). */
  reason?: string | undefined;
  onExtract: (survey: ShipSurvey) => void;
}

function SurveyCard({ survey, disabled, reason, onExtract }: SurveyActions & { survey: ShipSurvey }) {
  const remaining = useCountdown(survey.expiration);
  const expired = remaining <= 0;

  return (
    <li className={`lcars-survey-card ${expired ? "is-expired" : ""}`}>
      <div className="lcars-survey-card__deposits">
        {survey.deposits.map((d, i) => (
          <Fragment key={i}>
            {i > 0 && ", "}
            <GoodName symbol={d.symbol} size={24} />
          </Fragment>
        ))}
      </div>
      <div className="lcars-survey-card__meta">
        <span>{survey.size}</span>
        <span>{expired ? "EXPIRED" : formatCountdown(remaining)}</span>
      </div>
      <PillButton
        accent="tan"
        disabled={disabled || expired}
        title={disabled ? reason : expired ? "This survey has expired" : undefined}
        onClick={() => { onExtract(survey); }}
      >
        Extract
      </PillButton>
    </li>
  );
}

export function SurveyList({
  surveys,
  disabled,
  reason,
  onExtract,
}: SurveyActions & { surveys: ShipSurvey[] | undefined }) {
  if (!surveys || surveys.length === 0) return null;

  return (
    <ul className="lcars-survey-list">
      {surveys.map((survey) => (
        <SurveyCard
          key={survey.signature}
          survey={survey}
          disabled={disabled}
          reason={reason}
          onExtract={onExtract}
        />
      ))}
    </ul>
  );
}
