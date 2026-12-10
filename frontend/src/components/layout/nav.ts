import {
  LayoutDashboard, Radar, Briefcase, GraduationCap, Rocket, Building2, Bookmark, KanbanSquare, History, FileText, Settings,
} from "lucide-react";

export const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/discover", label: "Discover Opportunities", icon: Radar },
  { href: "/jobs", label: "Jobs", icon: Briefcase },
  { href: "/internships", label: "Internships", icon: GraduationCap },
  { href: "/live-projects", label: "Live Projects", icon: Rocket },
  { href: "/companies", label: "Companies", icon: Building2 },
  { href: "/saved", label: "Saved Opportunities", icon: Bookmark },
  { href: "/applications", label: "My Applications", icon: KanbanSquare },
  { href: "/history", label: "Search History", icon: History },
  { href: "/resumes", label: "Resume Library", icon: FileText },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;
