import { OpportunityBrowser } from "@/components/opportunities/browser";

export default function LiveProjectsPage() {
  return (
    <OpportunityBrowser
      title="Live Projects"
      description="Project-based and short-term opportunities (live projects, project internships, freelance projects)."
      types={["live_project"]}
      emptyHint="Few public job APIs publish live projects. Try searching “Live Projects” or “Freelance Project” on the Discover page; for portals like Unstop or Internshala, add opportunities manually from My Applications → Add application."
    />
  );
}
