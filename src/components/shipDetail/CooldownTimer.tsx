import { useCountdown } from "../../hooks/useCountdown";
import { formatCountdown } from "../../utils/spaceTraders";
import type { Ship } from "../../api/agentService";

export function CooldownTimer({ cooldown }: { cooldown: Ship["cooldown"] | undefined }) {
  const remaining = useCountdown(cooldown?.expiration);
  if (!cooldown || remaining <= 0) return null;

  return (
    <div className="lcars-cooldown">
      COOLDOWN <strong>{formatCountdown(remaining)}</strong>
    </div>
  );
}
