import { PlansOverview } from "@/components/plans/PlansOverview";

/** Plans tab. Never locked: it works on every subscription and on a shared plan. */
export default function PlansScreen() {
  return <PlansOverview variant="tab" />;
}
