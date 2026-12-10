import { OpportunityBrowser } from "@/components/opportunities/browser";

export default function InternshipsPage() {
  return (
    <OpportunityBrowser
      title="Internships"
      description="Internships discovered across company career boards and public job feeds."
      types={["internship"]}
      emptyHint="Search for e.g. “Product Intern”, “Data Science Internship” or “Management Intern” on the Discover page. Note: Internshala and the AICTE portal offer no public API, so add those manually in My Applications."
    />
  );
}
