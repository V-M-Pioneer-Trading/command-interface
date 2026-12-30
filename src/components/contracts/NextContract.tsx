import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { automationService } from "../../api/automationService";
import { useAlerts } from "../../context/AlertContext";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../../context/OperatorContext";
import { queryKeys } from "../../hooks/queryKeys";
import { autopilotHref } from "../../routing/route";
import { ActionButton } from "./ContractCard";
import { askErrorWords, type NextContractLine } from "./nextContractWords";

const UNANSWERED_REASON = "The request is not answered yet";

/**
 * What the autopilot does about the next contract, in place of the empty list (meta#512), with Assign where a press would
 * send the request. One press is one call and may spend a game request: closed until the answer and the fresh reads are
 * in. The pending press is read from the mutation cache, so a remount still sees it.
 */
export function NextContract({ line }: { line: NextContractLine }) {
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const operator = useOperator();
  const gate = gateReason(operator, SCOPE_FLEET_CONTROL);
  // Refetched, not just invalidated: a read already in flight began before the press and must not answer for it.
  const readAgain = () =>
    Promise.all([
      queryClient.refetchQueries({ queryKey: queryKeys.contractDecisions() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.contracts() }),
    ]);
  const ask = useMutation({
    mutationKey: queryKeys.contractAsk(),
    mutationFn: async ({ shipSymbol, stamp }: { shipSymbol: string; stamp: string }) =>
      automationService.askForContract(shipSymbol, stamp, await operator.getToken()),
    onSuccess: readAgain,
    onError: (err: Error) => {
      pushAlert(askErrorWords(err));
      return readAgain();
    },
  });
  const pending = useMutationState({
    filters: { mutationKey: queryKeys.contractAsk() },
    select: (m) => m.state.status === "pending",
  }).some(Boolean);
  const { assign } = line;
  return (
    <>
      <p className="lcars-contracts__next">
        {line.text}
        {line.knobs && (
          <>
            {" "}
            <a className="lcars-contracts__link" href={autopilotHref("knobs")}>
              Change in Knobs ›
            </a>
          </>
        )}
      </p>
      {assign && (
        <ActionButton
          accent="green"
          label="Assign"
          disabled={gate !== undefined || pending}
          reason={gate ?? (pending ? UNANSWERED_REASON : undefined)}
          onClick={() => {
            if (queryClient.isMutating({ mutationKey: queryKeys.contractAsk() }) > 0) return;
            ask.mutate(assign);
          }}
        />
      )}
    </>
  );
}
