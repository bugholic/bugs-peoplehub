"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { authClient, signOut } from "@/lib/auth-client";
import { Building2, CalendarDays, ChevronsUpDown, Clock, History, LayoutDashboard, LogOut, Network, PartyPopper, Settings2, Shield, Smartphone, UserRound, Users, type LucideIcon } from "lucide-react";
import type { Session } from "@/lib/session";
import type { Permission } from "@/lib/permissions";
import type { ModuleKey } from "@/lib/plans";
import { cn } from "@/lib/utils";
import { ANDROID_APK_URL } from "@/lib/mobile-app";
import { Avatar } from "@/components/ui";
import { ThemeToggle } from "@/components/theme-toggle";
import { NotificationBell } from "@/components/notification-bell";
import { Separator } from "@/components/ui/separator";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";

type NavLink = { href: string; label: string; icon: LucideIcon };

const LINKS: NavLink[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/events", label: "Events", icon: PartyPopper },
  { href: "/employees", label: "Employees", icon: Users },
  { href: "/org-chart", label: "Organization Chart", icon: Network },
  { href: "/leave", label: "Leave", icon: CalendarDays },
  { href: "/attendance", label: "Attendance", icon: Clock },
];

/** Which plan module a nav link needs; absent = always shown. */
const LINK_MODULE: Record<string, ModuleKey> = {
  "/employees": "employees",
  "/org-chart": "org_chart",
  "/leave": "leave",
  "/attendance": "attendance",
  "/configure-peoplehub": "settings",
  "/organization": "members",
  "/organization-management": "settings",
  "/roles": "roles",
};

// Shown only to people allowed to use them (pages and APIs enforce it too; this just hides the links).
// `perm: "ADMIN"` = organization admins only.
const ADMIN_LINKS: (NavLink & { perm: Permission | "ADMIN" })[] = [
  { href: "/organization-management", label: "Organization management", icon: Building2, perm: "org.structure" },
  { href: "/organization", label: "Members", icon: UserRound, perm: "org.members" },
  { href: "/roles", label: "Roles & permissions", icon: Shield, perm: "ADMIN" },
  { href: "/activity", label: "Activity log", icon: History, perm: "ADMIN" },
  { href: "/configure-peoplehub", label: "Configure PeopleHub", icon: Settings2, perm: "org.structure" },
];

const ROLE_LABEL = { ADMIN: "Admin", MANAGER: "Manager", EMPLOYEE: "Employee" } as const;

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/**
 * PeopleHub brand: the text-free mark plus a live "PeopleHub" wordmark that fills the available width.
 * One flat blue: `mark-light` (#0080cc) is for light surfaces, `mark-dark` (#3da9f5) for dark ones.
 * tone="auto" follows the theme (`dark:` variant); tone="on-dark" is for surfaces that are dark in both themes.
 * The wordmark is hidden when `compact` or when the sidebar rail is collapsed (`group-data-[collapsible=icon]`), leaving the mark.
 */
export function Logo({ className, compact, tone = "auto" }: { className?: string; compact?: boolean; tone?: "auto" | "on-dark" }) {
  const onDark = tone === "on-dark";
  // Static brand art at fixed heights; next/image adds nothing here.
  /* eslint-disable @next/next/no-img-element */
  return (
    <div className={cn("flex w-full items-center gap-3", className)}>
      <img src="/brand/mark-light.svg" alt="" width={92} height={76} className={cn("h-9 w-auto shrink-0 group-data-[collapsible=icon]:h-6", onDark ? "hidden" : "dark:hidden")} />
      <img src="/brand/mark-dark.svg" alt="" width={92} height={76} className={cn("h-9 w-auto shrink-0 group-data-[collapsible=icon]:h-6", onDark ? "" : "hidden dark:block")} />
      <span className={cn("min-w-0 flex-1 truncate text-2xl font-bold leading-none tracking-tight", onDark && "text-white", compact ? "hidden" : "group-data-[collapsible=icon]:hidden")}>
        People<span className={onDark ? "text-[#3da9f5]" : "text-[#0080cc] dark:text-[#3da9f5]"}>Hub</span>
      </span>
    </div>
  );
  /* eslint-enable @next/next/no-img-element */
}

function NavGroup({ label, links, pathname }: { label: string; links: NavLink[]; pathname: string }) {
  const { isMobile, setOpenMobile } = useSidebar();
  if (links.length === 0) return null;
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {links.map(({ href, label: text, icon: Icon }) => (
            <SidebarMenuItem key={href}>
              <SidebarMenuButton asChild isActive={isActive(pathname, href)} tooltip={text}>
                {/* Close the mobile drawer after navigating. */}
                <Link href={href} onClick={() => isMobile && setOpenMobile(false)}>
                  <Icon />
                  <span>{text}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/**
 * Org logos are made for the dark theme (light marks on transparent). On the light theme invert them so
 * they show on white; hue-rotate-180 puts colours back to their own hue, so only lightness flips.
 */
function OrgMark({ name, logo }: { name: string; logo?: string | null }) {
  return logo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logo} alt="" className="size-6 rounded object-contain invert hue-rotate-180 dark:invert-0 dark:hue-rotate-0" />
  ) : (
    <Avatar name={name} size="sm" className="size-6 rounded" />
  );
}

/**
 * Shows the active organization. It is a dropdown that switches organization only when the user belongs to
 * at least two; otherwise a plain, non-interactive label.
 * Organizations are created on /select-org, not here.
 */
function OrgSwitcher() {
  const { data: organizations } = authClient.useListOrganizations();
  const { data: active } = authClient.useActiveOrganization();
  const { isMobile } = useSidebar();
  const name = active?.name ?? "Organization";

  if (!organizations || organizations.length < 2) {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton asChild tooltip={name} className="cursor-default hover:bg-transparent hover:text-sidebar-foreground active:bg-transparent active:text-sidebar-foreground">
            <div>
              <OrgMark name={name} logo={active?.logo} />
              <span className="truncate font-medium">{name}</span>
            </div>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }

  async function select(organizationId: string) {
    const { error } = await authClient.organization.setActive({ organizationId });
    // Full load: every page and client cache belongs to the previous organization.
    if (!error) window.location.assign("/dashboard");
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton tooltip={name}>
              <OrgMark name={name} logo={active?.logo} />
              <span className="truncate font-medium">{name}</span>
              <ChevronsUpDown className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-56" side={isMobile ? "bottom" : "right"} align="start" sideOffset={4}>
            <DropdownMenuGroup>
              {organizations.map((o) => (
                <DropdownMenuItem key={o.id} disabled={o.id === active?.id} onSelect={() => select(o.id)}>
                  <OrgMark name={o.name} logo={o.logo} />
                  <span className="truncate">{o.name}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function UserMenu({ session }: { session: Session }) {
  const { isMobile } = useSidebar();
  const roleLabel = session.designation ?? session.accessRole?.name ?? ROLE_LABEL[session.role];
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground">
              <Avatar name={session.name} size="sm" className="rounded-lg" />
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{session.name}</span>
                <span className="truncate text-xs text-muted-foreground">{roleLabel}</span>
              </div>
              <ChevronsUpDown className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-(--radix-dropdown-menu-trigger-width) min-w-56" side={isMobile ? "bottom" : "right"} align="end" sideOffset={4}>
            <DropdownMenuLabel className="font-normal">
              <p className="truncate text-sm font-medium">{session.name}</p>
              <p className="truncate text-xs text-muted-foreground">{roleLabel}</p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <Link href={`/employees/${session.employeeId}`}>
                  <UserRound /> My profile
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/account">
                  <Settings2 /> Account
                </Link>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => void signOut()}>
              <LogOut /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

export function AppSidebar({ session }: { session: Session }) {
  const pathname = usePathname();
  const allowed = (href: string) => {
    const mod = LINK_MODULE[href];
    return !mod || session.plan.modules.includes(mod);
  };
  const links = LINKS.filter((l) => allowed(l.href));
  const admin = ADMIN_LINKS.filter((l) => (l.perm === "ADMIN" ? session.role === "ADMIN" : session.permissions.includes(l.perm))).filter((l) => allowed(l.href));

  return (
    <Sidebar collapsible="icon" variant="inset">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem className="hidden group-data-[collapsible=icon]:block">
            <SidebarMenuButton size="lg" asChild tooltip="PeopleHub home" className="h-12 justify-center">
              <Link href="/dashboard" aria-label="PeopleHub home">
                <Logo compact className="justify-center" />
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <OrgSwitcher />
      </SidebarHeader>
      <SidebarContent>
        <NavGroup label="Workspace" links={links} pathname={pathname} />
        <NavGroup label="Admin" links={admin} pathname={pathname} />
      </SidebarContent>
      <SidebarFooter>
        {ANDROID_APK_URL && (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip="Download the mobile app">
                <a href={ANDROID_APK_URL} target="_blank" rel="noopener noreferrer">
                  <Smartphone />
                  <span>Mobile app</span>
                </a>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        )}
        <UserMenu session={session} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

/** Sticky top bar inside the inset: sidebar toggle, current section, theme switch. */
export function SiteHeader() {
  const pathname = usePathname();
  const current = [...LINKS, ...ADMIN_LINKS].find((l) => isActive(pathname, l.href));
  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 rounded-t-xl border-b bg-background/85 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
      <span className="truncate text-sm font-medium">{current?.label ?? "PeopleHub"}</span>
      <div className="ml-auto flex items-center gap-1">
        <NotificationBell />
        <ThemeToggle />
      </div>
    </header>
  );
}
