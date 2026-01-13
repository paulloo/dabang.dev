import {
  Activity,
  BarChart3,
  Building2,
  FileText,
  FolderKanban,
  Home,
  Mail,
  Settings,
  Share2,
  Shield,
  Target,
  Users,
} from "lucide-react";

export const sidebarItems = [
  { icon: Home, label: "Dashboard", to: "/" },
  { icon: Activity, label: "Analytics", to: "/analytics" },
  {
    icon: Building2,
    label: "Landing Company",
    to: "/landing-company",
    superAdminOnly: true,
  },
  {
    icon: Target,
    label: "Landing Focus",
    to: "/landing-focus-areas",
    superAdminOnly: true,
  },
  {
    icon: Share2,
    label: "Landing Social",
    to: "/landing-social-channels",
    superAdminOnly: true,
  },
  {
    icon: FolderKanban,
    label: "Landing Projects",
    to: "/landing-projects",
    superAdminOnly: true,
  },
  {
    icon: BarChart3,
    label: "Landing Metrics",
    to: "/landing-metrics",
    superAdminOnly: true,
  },
  {
    icon: Mail,
    label: "Landing Subs",
    to: "/landing-subscriptions",
    superAdminOnly: true,
  },
  { icon: Users, label: "Users", to: "/users", superAdminOnly: true },
  { icon: Shield, label: "Super Admin", to: "/super-admin", superAdminOnly: true },
  { icon: FileText, label: "Reports", to: "/reports" },
  { icon: Settings, label: "Settings", to: "/settings" },
];
