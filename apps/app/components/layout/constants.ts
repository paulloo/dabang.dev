import {
  BarChart3,
  Building2,
  FolderKanban,
  Home,
  Mail,
  Share2,
  Shield,
  Target,
} from "lucide-react";

export const sidebarItems = [
  { icon: Home, label: "Shop Assistant", to: "/" },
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
  {
    icon: Shield,
    label: "Super Admin",
    to: "/super-admin",
    superAdminOnly: true,
  },
];
