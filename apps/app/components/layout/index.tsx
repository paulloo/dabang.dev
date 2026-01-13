import { useEffect, useState } from "react";
import { Header } from "./header";
import { Sidebar } from "./sidebar";
import { fetchSuperAdminStatus } from "@/lib/super-admin";

interface LayoutProps {
  children: React.ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  useEffect(() => {
    let active = true;
    fetchSuperAdminStatus()
      .then((status) => {
        if (!active) return;
        setIsSuperAdmin(Boolean(status.allowed));
      })
      .catch(() => {
        if (!active) return;
        setIsSuperAdmin(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="h-screen flex bg-background">
      <Sidebar isOpen={sidebarOpen} isSuperAdmin={isSuperAdmin} />

      <div className="flex-1 flex flex-col overflow-hidden">
        <Header
          isSidebarOpen={sidebarOpen}
          onMenuToggle={() => setSidebarOpen(!sidebarOpen)}
        />

        <main className="flex-1 overflow-auto">
          <div className="h-full">{children}</div>
        </main>
      </div>
    </div>
  );
}
