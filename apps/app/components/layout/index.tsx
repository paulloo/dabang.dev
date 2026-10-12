import { useEffect, useState } from "react";
import { Header } from "./header";
import { Sidebar } from "./sidebar";
import { fetchSuperAdminStatus } from "@/lib/super-admin";

interface LayoutProps {
  children: React.ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 768px)").matches,
  );
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const change = () => setSidebarOpen(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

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
      {sidebarOpen && (
        <button
          aria-label="关闭导航遮罩"
          className="fixed inset-0 z-20 bg-black/30 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <Sidebar isOpen={sidebarOpen} isSuperAdmin={isSuperAdmin} />

      <div className="min-w-0 flex-1 flex flex-col overflow-hidden">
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
