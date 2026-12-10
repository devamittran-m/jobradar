import { OpportunityBrowser } from "@/components/opportunities/browser";

const TYPES = ["full_time", "part_time", "contract", "graduate_programme", "apprenticeship", "research"];

export default function JobsPage() {
  return <OpportunityBrowser title="Jobs" description="Full-time, part-time, contract, graduate, apprenticeship and research roles discovered so far." types={TYPES} />;
}
