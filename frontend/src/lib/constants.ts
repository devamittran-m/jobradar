export const OPPORTUNITY_TYPES: { value: string; label: string }[] = [
  { value: "full_time", label: "Full-time" },
  { value: "part_time", label: "Part-time" },
  { value: "internship", label: "Internship" },
  { value: "live_project", label: "Live project" },
  { value: "apprenticeship", label: "Apprenticeship" },
  { value: "graduate_programme", label: "Graduate programme" },
  { value: "research", label: "Research" },
  { value: "contract", label: "Contract" },
];
export const typeLabel = (v?: string | null) => OPPORTUNITY_TYPES.find((t) => t.value === v)?.label ?? v ?? "—";

export const EXPERIENCE_LEVELS = [
  { value: "fresher", label: "Fresher" },
  { value: "entry", label: "Entry level" },
  { value: "experienced", label: "Experienced" },
  { value: "not_specified", label: "Not specified" },
];
export const experienceLabel = (v?: string | null) => EXPERIENCE_LEVELS.find((t) => t.value === v)?.label ?? "Not specified";

export const APPLICATION_STATUSES: { value: string; label: string; color: string }[] = [
  { value: "discovered", label: "Discovered", color: "#94a3b8" },
  { value: "saved", label: "Saved", color: "#64748b" },
  { value: "shortlisted", label: "Shortlisted", color: "#8b5cf6" },
  { value: "prepared", label: "Application prepared", color: "#6366f1" },
  { value: "applied", label: "Applied", color: "#0ea5e9" },
  { value: "assessment", label: "Assessment", color: "#f59e0b" },
  { value: "interview_scheduled", label: "Interview scheduled", color: "#14b8a6" },
  { value: "interview_completed", label: "Interview completed", color: "#0d9488" },
  { value: "offer", label: "Offer received", color: "#16a34a" },
  { value: "rejected", label: "Rejected", color: "#ef4444" },
  { value: "withdrawn", label: "Withdrawn", color: "#a8a29e" },
  { value: "no_response", label: "No response", color: "#cbd5e1" },
];
export const statusLabel = (v?: string | null) => APPLICATION_STATUSES.find((s) => s.value === v)?.label ?? v ?? "—";
export const statusColor = (v?: string | null) => APPLICATION_STATUSES.find((s) => s.value === v)?.color ?? "#94a3b8";

export const SOURCE_LABELS: Record<string, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  workable: "Workable",
  smartrecruiters: "SmartRecruiters",
  recruitee: "Recruitee",
  remotive: "Remotive",
  remoteok: "Remote OK",
  himalayas: "Himalayas",
  jobicy: "Jobicy",
  arbeitnow: "Arbeitnow",
  brave: "Brave Search",
  tavily: "Tavily",
  manual: "Manual",
};
export const sourceLabel = (v?: string | null) => (v ? SOURCE_LABELS[v] ?? v : "—");

export const REGIONS = [
  { value: "india", label: "India" },
  { value: "international", label: "International" },
  { value: "remote", label: "Remote" },
];

export const POSTED_WITHIN = [
  { value: 1, label: "Last 24 hours" },
  { value: 3, label: "Last 3 days" },
  { value: 7, label: "Last 7 days" },
  { value: 14, label: "Last 14 days" },
  { value: 30, label: "Last 30 days" },
];

export const PAY_OPTIONS = [
  { value: "disclosed", label: "Salary / stipend disclosed" },
  { value: "paid", label: "Paid" },
  { value: "unpaid", label: "Unpaid" },
];
