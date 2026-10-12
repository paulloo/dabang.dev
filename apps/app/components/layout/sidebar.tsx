import { UserMenu } from "@/components/user-menu";
import { sidebarItems } from "./constants";
import { SidebarNav } from "./sidebar-nav";

interface SidebarProps {
  isOpen: boolean;
  isSuperAdmin: boolean;
}

export function Sidebar({ isOpen, isSuperAdmin }: SidebarProps) {
  const items = sidebarItems.filter(
    (item) => !item.superAdminOnly || isSuperAdmin,
  );

  return (
    <aside
      id="console-sidebar"
      className={`${
        isOpen ? "w-64" : "w-0"
      } fixed inset-y-0 left-0 z-30 md:static shrink-0 transition-all duration-300 ease-in-out bg-background border-r overflow-hidden`}
    >
      <div className="h-full flex flex-col">
        <div className="h-14 flex items-center px-4 border-b">
          <h2 className="font-semibold text-lg">Console</h2>
        </div>
        <SidebarNav items={items} />
        <UserMenu />
      </div>
    </aside>
  );
}
