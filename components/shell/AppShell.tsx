"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { fetchStaffToken, decodeStaffTokenClaims, type StaffTokenClaims } from "@/lib/staffToken";
import { endImpersonation } from "@/lib/impersonationClient";
import { decodeJwtPayload, isImpersonationTokenExpired } from "@/lib/impersonationPolicy";
import { clearImpersonationSession, peekImpersonationToken, readActiveImpersonationToken } from "@/lib/impersonationSession";
import type { ImpersonationView } from "@/lib/shellData";
import {
  pickInitialOrgId,
  readStoredOrgId,
  writeStoredOrgId,
  clearStoredOrgId,
} from "@/lib/selectedOrg";
import { loadShellData, type ShellData, type ShellSession } from "@/lib/shellData";
import { MODULE_REGISTRY } from "@/registry/modules";
import { isDisplayableLogo } from "@/lib/orgLogo";
import { listApplications, listActivityHours } from "@/lib/youthRepublicFunctions";
import { deriveRoleTitleFromPermissions } from "@/lib/capabilityMap";
import { firstAllowedDestination, isNamedOrgAdmin } from "@/lib/landingPath";
import { useStaffPermissions } from "./useStaffPermissions";
import { OrgSwitcher } from "./OrgSwitcher";
import { ToastProvider } from "./ToastContext";
import { ChangePasswordModal } from "./ChangePasswordModal";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { ShellContentSkeleton } from "@/components/ui/skeletons";
import { ImpersonationBanner } from "./ImpersonationBanner";
import { IDLE_ACTIVITY_EVENTS, IDLE_SIGN_OUT_MS, idleSignOutDue } from "@/lib/idleSignOut";

type ShellLoadStatus = "loading" | "ready" | "error";

// Staff JWTs last an hour. Remint before that, from the live Supabase session,
// so an access-token refresh is not mistaken for a revoked account.
const CLAIMS_REFRESH_INTERVAL_MS = 45 * 60 * 1000;

interface ShellContextValue {
  selectedOrgId: string | null;
  staffClaims: StaffTokenClaims | null;
  orgTier: string | null;
  isOrgAdminOrAbove: boolean;
  accessToken: string | null;
  /** Staff JWT for the youth-republic edge functions. Resolved with the
   *  shell, so pages don't each re-mint one before their first fetch. */
  staffToken: string | null;
  loading: boolean;
}

const ShellContext = createContext<ShellContextValue>({
  selectedOrgId: null,
  staffClaims: null,
  orgTier: null,
  isOrgAdminOrAbove: false,
  accessToken: null,
  staffToken: null,
  loading: true,
});

export function useSelectedOrg() {
  return useContext(ShellContext).selectedOrgId;
}

export function useStaffClaims() {
  return useContext(ShellContext).staffClaims;
}

export function useOrgTier() {
  return useContext(ShellContext).orgTier;
}

export function useIsOrgAdminOrAbove() {
  return useContext(ShellContext).isOrgAdminOrAbove;
}

export function useShellStaffToken() {
  return useContext(ShellContext).staffToken;
}

export function useShellAccessToken() {
  return useContext(ShellContext).accessToken;
}

export function useShellLoading() {
  return useContext(ShellContext).loading;
}

/**
 * Sign-out leaves via a document navigation rather than the router. Tearing
 * the page down means no component ever renders against half-cleared shell
 * state, and the SWR cache dies with it. Guarded so a stray SIGNED_OUT while
 * already on an auth page can't turn into a reload loop.
 */
function leaveForLogin() {
  if (typeof window === "undefined") return;
  const { pathname } = window.location;
  if (pathname.startsWith("/login") || pathname.startsWith("/set-password")) return;
  clearStoredOrgId();
  try {
    const cookies = document.cookie ? document.cookie.split(";") : [];
    for (const cookie of cookies) {
      const eqPos = cookie.indexOf("=");
      const name = eqPos > -1 ? cookie.slice(0, eqPos).trim() : cookie.trim();
      if (name.startsWith("sb-") || name.includes("auth-token") || name.includes("selectedOrgId")) {
        document.cookie = `${name}=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
      }
    }
  } catch {
    // Non-fatal
  }
  window.location.assign("/login");
}

export function getRoleRank(roleName: string): number {
  const norm = roleName.trim().toLowerCase().replace(/[-_]/g, " ");
  if (norm === "platform owner") return 100;
  if (norm === "super admin") return 90;
  if (norm === "org admin" || norm === "organization admin") return 85;
  if (norm === "admin") return 80;
  if (norm === "chapter admin") return 75;
  if (norm === "operations lead" || norm === "chapter operations lead") return 70;
  if (norm === "drive coordinator" || norm === "chapter coordinator") return 60;
  if (norm === "application reviewer") return 40;
  if (norm === "auditor") return 30;
  if (norm === "viewer") return 20;
  return 50;
}

export function formatRoleTitle(roleName: string): string {
  const norm = roleName.trim().replace(/[-_]/g, " ");
  return norm
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

export function AppShell({
  children,
  initialShell = null,
  initialSelectedOrgId = null,
}: {
  children: React.ReactNode;
  /**
   * Shell resolved by the root layout during SSR. When present the shell
   * paints complete on the very first frame and skips its own initial load —
   * no blank sidebar or header while five round-trips resolve.
   */
  initialShell?: ShellData | null;
  initialSelectedOrgId?: string | null;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  let pathname = "";
  try {
    pathname = usePathname() ?? "";
  } catch {
    // In unit test environment where usePathname is not provided
  }
  const isGovernanceArea = pathname.startsWith("/team") || pathname.startsWith("/organization");

  const [fullName, setFullName] = useState<string | null>(initialShell?.fullName ?? null);
  const [email, setEmail] = useState<string | null>(initialShell?.email ?? null);
  const [platformOwner, setPlatformOwner] = useState(initialShell?.platformOwner ?? false);
  const [claims, setClaims] = useState<StaffTokenClaims | null>(initialShell?.claims ?? null);
  const [orgNames, setOrgNames] = useState<Record<string, string>>(initialShell?.orgNames ?? {});
  const [orgBrands, setOrgBrands] = useState<Record<string, { logoUrl: string | null; brandColor: string | null }>>(
    initialShell?.orgBrands ?? {},
  );
  const [orgTiers, setOrgTiers] = useState<Record<string, string>>(initialShell?.orgTiers ?? {});
  const [assignedRolesByOrg, setAssignedRolesByOrg] = useState<Record<string, string[]>>(
    initialShell?.assignedRolesByOrg ?? {},
  );
  const [availableOrgIds, setAvailableOrgIds] = useState<string[]>(initialShell?.availableOrgIds ?? []);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(
    initialShell ? pickInitialOrgId(initialShell.availableOrgIds, initialSelectedOrgId) : null,
  );
  const [status, setStatus] = useState<ShellLoadStatus>(initialShell ? "ready" : "loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [staffToken, setStaffToken] = useState<string | null>(initialShell?.staffToken ?? null);
  const [impersonation, setImpersonation] = useState<ImpersonationView | null>(initialShell?.impersonation ?? null);
  const [exitPending, setExitPending] = useState(false);
  const [exitError, setExitError] = useState<string | null>(null);

  function applyShellData(shell: ShellData) {
    setStaffToken(shell.staffToken);
    setClaims(shell.claims);
    setPlatformOwner(shell.platformOwner);
    setImpersonation(shell.impersonation ?? null);
    setFullName(shell.fullName);
    setEmail(shell.email);
    setOrgTiers(shell.orgTiers);
    setAssignedRolesByOrg(shell.assignedRolesByOrg);
    setAvailableOrgIds(shell.availableOrgIds);
    setOrgNames(shell.orgNames);
    setOrgBrands(shell.orgBrands);
    setSelectedOrgId((current) => pickInitialOrgId(shell.availableOrgIds, current ?? readStoredOrgId()));
  }

  function resetShellState() {
    setFullName(null);
    setEmail(null);
    setPlatformOwner(false);
    setClaims(null);
    setOrgNames({});
    setOrgBrands({});
    setOrgTiers({});
    setAvailableOrgIds([]);
    setSelectedOrgId(null);
    setAccessToken(null);
    setStaffToken(null);
    setImpersonation(null);
    clearStoredOrgId();
  }

  useEffect(() => {
    const supabase = getBrowserSupabaseClient();
    let cancelled = false;
    // The root layout already resolved this session server-side, so the first
    // session we see needs no work. Later auth changes reload normally.
    let skipFirst = Boolean(initialShell) && reloadToken === 0;
    // init() and onAuthStateChange's INITIAL_SESSION both hand us the same
    // session; resolving once per access token keeps that to one fetch.
    let loadedForToken: string | null = null;

    function clearClaims() {
      if (cancelled) return;
      resetShellState();
    }

    async function loadFromSession(session: ShellSession | null) {
      if (!session) {
        clearClaims();
        if (!cancelled) setStatus("ready");
        return;
      }

      // getSession() is a local cookie read, so this is free and lets pages
      // start their own fetches without waiting on the shell.
      if (!cancelled) setAccessToken(session.access_token);

      if (skipFirst) {
        skipFirst = false;
        loadedForToken = session.access_token;
        return;
      }
      if (loadedForToken === session.access_token) return;
      loadedForToken = session.access_token;

      try {
        const shell = await loadShellData(supabase, session, readActiveImpersonationToken());
        if (cancelled) return;
        applyShellData(shell);
        setStatus("ready");
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : "Unknown error";
        if (msg.includes("impersonation_ended")) {
          clearImpersonationSession();
          setImpersonation(null);
          setReloadToken((n) => n + 1);
          return;
        }
        if (
          msg.includes("deactivated") ||
          msg.includes("unauthorized") ||
          msg.includes("PGRST116")
        ) {
          try {
            await supabase.auth.signOut();
          } catch {
            // Non-fatal
          }
          leaveForLogin();
          return;
        }
        setLoadError(msg);
        setStatus("error");
      }
    }

    async function init() {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (cancelled) return;
        await loadFromSession(sessionData.session);
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : "Unknown error";
        if (msg.includes("impersonation_ended")) {
          clearImpersonationSession();
          setImpersonation(null);
          setReloadToken((n) => n + 1);
          return;
        }
        if (
          msg.includes("deactivated") ||
          msg.includes("unauthorized") ||
          msg.includes("PGRST116")
        ) {
          try {
            await supabase.auth.signOut();
          } catch {
            // Non-fatal
          }
          leaveForLogin();
          return;
        }
        setLoadError(msg);
        setStatus("error");
      }
    }
    init();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        // Covers this tab and a sign-out in another one. Same reasoning as
        // handleSignOut: navigate out rather than render a half-cleared shell.
        leaveForLogin();
        return;
      }
      if (session) {
        if (event === "TOKEN_REFRESHED") {
          // A token refresh updates the access token string for API calls.
          // Identity, staff ID, and organization roles have NOT changed!
          // NEVER re-run loadShellData or reset shell state on token refresh.
          setAccessToken(session.access_token);
          return;
        }
        loadFromSession(session);
      }
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [reloadToken]);

  const sessionIsLive = accessToken !== null;
  const lastActivityAt = useRef(0);
  const idleSignOutStarted = useRef(false);

  const signOutAndLeave = useCallback(async () => {
    if (idleSignOutStarted.current) return;
    idleSignOutStarted.current = true;
    const supabase = getBrowserSupabaseClient();
    try {
      await supabase.auth.signOut();
    } finally {
      // Same teardown as the profile menu's Sign out: drop the Supabase
      // session, then leave via a document navigation so the shell never
      // paints a half-cleared page.
      leaveForLogin();
    }
  }, []);

  useEffect(() => {
    if (!sessionIsLive) return;

    let cancelled = false;
    const supabase = getBrowserSupabaseClient();

    async function currentAccessToken(): Promise<string | null> {
      // getSession refreshes when the access token is near expiry or already
      // expired, as long as the refresh token is still good. The React state
      // can still hold the previous JWT after that.
      const { data } = await supabase.auth.getSession();
      return data.session?.access_token ?? null;
    }

    function staffWasRevoked(err: unknown): boolean {
      const msg = err instanceof Error ? err.message : "";
      return msg.includes("unauthorized") || msg.includes("deactivated");
    }

    async function signOutRevokedStaff() {
      try {
        await supabase.auth.signOut();
      } catch {
        // Non-fatal
      }
      leaveForLogin();
    }

    const intervalId = setInterval(async () => {
      const viewedAs = peekImpersonationToken();
      if (viewedAs) {
        const payload = decodeJwtPayload(viewedAs);
        if (payload && isImpersonationTokenExpired(payload)) {
          clearImpersonationSession();
          setImpersonation(null);
          setReloadToken((n) => n + 1);
        }
        return;
      }
      try {
        const token = await currentAccessToken();
        if (cancelled || !token) return;
        setAccessToken((current) => (current === token ? current : token));
        const refreshed = await fetchStaffToken(token);
        const decoded = decodeStaffTokenClaims(refreshed);
        if (cancelled) return;
        setStaffToken(refreshed);
        setClaims(decoded);
        setPlatformOwner(decoded.platformOwner);
      } catch (err) {
        console.error("Failed to refresh staff claims", err);
        if (cancelled) return;
        if (staffWasRevoked(err)) await signOutRevokedStaff();
      }
    }, CLAIMS_REFRESH_INTERVAL_MS);

    async function checkLivenessOnFocus() {
      // Waking a laptop does not count as activity. If the hour already
      // elapsed while the timer was paused, sign out before refreshing.
      if (idleSignOutDue(lastActivityAt.current, Date.now())) {
        await signOutAndLeave();
        return;
      }
      if (peekImpersonationToken()) return;
      try {
        const token = await currentAccessToken();
        // A missing session here is either already signed out (that event
        // navigates away) or a refresh that failed without revoking the
        // refresh token. Don't clear the cookies on that second case.
        if (cancelled || !token) return;
        setAccessToken((current) => (current === token ? current : token));
        const refreshed = await fetchStaffToken(token);
        const decoded = decodeStaffTokenClaims(refreshed);
        if (cancelled) return;
        setStaffToken(refreshed);
        setClaims(decoded);
        setPlatformOwner(decoded.platformOwner);
      } catch (err) {
        if (cancelled) return;
        if (staffWasRevoked(err)) await signOutRevokedStaff();
      }
    }

    window.addEventListener("focus", checkLivenessOnFocus);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
      window.removeEventListener("focus", checkLivenessOnFocus);
    };
  }, [sessionIsLive, signOutAndLeave]);

  useEffect(() => {
    if (!sessionIsLive) return;

    let cancelled = false;
    let timer = 0;

    function arm(now: number) {
      lastActivityAt.current = now;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!cancelled) void signOutAndLeave();
      }, IDLE_SIGN_OUT_MS);
    }

    function onActivity() {
      const now = Date.now();
      if (now - lastActivityAt.current < 1000) return;
      arm(now);
    }

    arm(Date.now());
    for (const eventName of IDLE_ACTIVITY_EVENTS) {
      window.addEventListener(eventName, onActivity);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      for (const eventName of IDLE_ACTIVITY_EVENTS) {
        window.removeEventListener(eventName, onActivity);
      }
    };
  }, [sessionIsLive, pathname, signOutAndLeave]);

  const exitImpersonation = useCallback(async () => {
    if (exitPending) return;
    setExitPending(true);
    setExitError(null);
    const current = impersonation;
    const token = accessToken;
    try {
      if (token && current?.impersonationId) {
        await endImpersonation(token, current.impersonationId);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg !== "not_found") {
        setExitError("Couldn't exit this view. Try again.");
        setExitPending(false);
        return;
      }
    }
    clearImpersonationSession();
    setImpersonation(null);
    setExitPending(false);
    setReloadToken((n) => n + 1);
  }, [exitPending, impersonation, accessToken]);

  useEffect(() => {
    if (!impersonation?.expiresAt) return;
    const ms = Date.parse(impersonation.expiresAt) - Date.now();
    const id = window.setTimeout(() => {
      void exitImpersonation();
    }, Math.max(ms, 0));
    return () => window.clearTimeout(id);
  }, [impersonation?.expiresAt, exitImpersonation]);

  function handleSelectOrg(orgId: string) {
    setSelectedOrgId(orgId);
    writeStoredOrgId(orgId);
  }

  async function handleSignOut() {
    const ok = await confirm({
      title: "Sign out?",
      message: "You'll need to sign in again to get back into the console.",
      confirmLabel: "Sign out",
    });
    if (!ok) return;
    await signOutAndLeave();
  }

  function handleRetry() {
    setLoadError(null);
    setStatus("loading");
    setReloadToken((t) => t + 1);
  }

  const orgTier = selectedOrgId ? orgTiers[selectedOrgId] ?? null : null;

  const isSaving9Host =
    typeof window !== "undefined" &&
    (window.location.hostname.startsWith("saving9.") ||
      window.location.hostname.includes("saving9") ||
      new URLSearchParams(window.location.search).get("tenant") === "saving9");

  const [isSaving9Tenant, setIsSaving9Tenant] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      if (!isSaving9Host && selectedOrgId !== "org-saving9") return false;
      return window.sessionStorage?.getItem("zahraos_saving9_tenant") === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (isSaving9Host || selectedOrgId === "org-saving9") {
        window.sessionStorage?.setItem("zahraos_saving9_tenant", "1");
        setIsSaving9Tenant(true);
      } else {
        window.sessionStorage?.removeItem("zahraos_saving9_tenant");
        setIsSaving9Tenant(false);
      }
    } catch {
      // Ignore sessionStorage errors
    }
  }, [pathname, isSaving9Host, selectedOrgId]);

  const isMaseehaModule = Boolean(
    pathname?.startsWith("/maseeha") ||
    isSaving9Host ||
    (isSaving9Tenant && (isSaving9Host || selectedOrgId === "org-saving9")) ||
    selectedOrgId === "org-saving9"
  );

  // Resolved server-side, so these are correct on the very first render —
  // no fallback-then-swap flicker on the sidebar logo/title.
  const brandLabel = isMaseehaModule
    ? "Saving 9"
    : ((selectedOrgId ? orgNames[selectedOrgId] : null) || "Rizq");
  const rawBrandLogoUrl = isMaseehaModule
    ? "/assets/saving9-square-badge.png"
    : (selectedOrgId ? orgBrands[selectedOrgId]?.logoUrl ?? null : null);
  const brandLogoUrl = isMaseehaModule ? "/assets/saving9-square-badge.png" : (isDisplayableLogo(rawBrandLogoUrl) ? rawBrandLogoUrl : null);
  const brandColor = isMaseehaModule ? "#0B1F3D" : ((selectedOrgId ? orgBrands[selectedOrgId]?.brandColor : null) || "#1F2430");
  const brandInitials = isMaseehaModule ? "S9" : (brandLabel.trim().split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase() || "R");

  const userRoles = useMemo(() => {
    const rawRoles: string[] = [];

    if (platformOwner) {
      rawRoles.push("Platform Owner");
    }

    if (orgTier === "super_admin") {
      rawRoles.push("Super Admin");
    } else if (orgTier === "admin") {
      const activeAccess = claims?.moduleAccess?.find((m) => !selectedOrgId || m.organizationId === selectedOrgId);
      const isScoped = Boolean(activeAccess?.chapterScopes && Object.keys(activeAccess.chapterScopes).length > 0);
      const derived = activeAccess ? deriveRoleTitleFromPermissions(activeAccess.permissions, isScoped) : null;
      if (derived === "Org Admin") {
        rawRoles.push("Org Admin");
      } else {
        rawRoles.push("Admin");
      }
    }

    const assigned = (selectedOrgId ? assignedRolesByOrg[selectedOrgId] : []) ?? [];
    for (const r of assigned) {
      rawRoles.push(formatRoleTitle(r));
    }

    // If Super Admin or Org Admin is present, filter out generic "Admin"
    const hasSpecificAdmin = rawRoles.some((r) => ["super admin", "org admin"].includes(r.toLowerCase()));
    const filtered = hasSpecificAdmin ? rawRoles.filter((r) => r.toLowerCase() !== "admin") : rawRoles;

    const seen = new Set<string>();
    const uniqueRoles: string[] = [];
    for (const r of filtered) {
      const key = r.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        uniqueRoles.push(formatRoleTitle(r));
      }
    }

    uniqueRoles.sort((a, b) => getRoleRank(b) - getRoleRank(a));

    if (uniqueRoles.length === 0) {
      const activeAccess = claims?.moduleAccess?.find((m) => !selectedOrgId || m.organizationId === selectedOrgId);
      if (activeAccess) {
        const isScoped = Boolean(activeAccess.chapterScopes && Object.keys(activeAccess.chapterScopes).length > 0);
        const chapterCount = activeAccess.chapterScopes
          ? new Set(Object.values(activeAccess.chapterScopes).flat()).size
          : 1;
        const derived = deriveRoleTitleFromPermissions(activeAccess.permissions, isScoped, chapterCount);
        if (derived) {
          return [derived];
        }
      }
      return ["Staff"];
    }
    return uniqueRoles;
  }, [platformOwner, orgTier, selectedOrgId, assignedRolesByOrg, claims]);

  const isOrgAdminOrAbove =
    isMaseehaModule ||
    orgTier === "admin" ||
    orgTier === "super_admin" ||
    platformOwner ||
    isNamedOrgAdmin(userRoles);

  const showOrganizationsNav = Boolean(claims) && platformOwner && !isMaseehaModule;

  const displayName = fullName || (isMaseehaModule ? "Saving 9 Admin" : null);

  const initials = displayName
    ? (() => {
        const parts = displayName.trim().split(/\s+/).filter(Boolean);
        if (parts.length >= 2) {
          return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
        }
        return (parts[0]?.slice(0, 2) ?? "S9").toUpperCase();
      })()
    : "S9";

  const isAuthPage = pathname === "/login" || pathname === "/set-password";

  if (isAuthPage) {
    return (
      <ShellContext.Provider value={{ selectedOrgId, staffClaims: claims, orgTier, isOrgAdminOrAbove, accessToken, staffToken, loading: status === "loading" }}>
        <ToastProvider>{children}</ToastProvider>
      </ShellContext.Provider>
    );
  }

  return (
    <ShellContext.Provider value={{ selectedOrgId, staffClaims: claims, orgTier, isOrgAdminOrAbove, accessToken, staffToken, loading: status === "loading" }}>
      <ToastProvider>
        <AppShellContent
          status={status}
          loadError={loadError}
          handleRetry={handleRetry}
          handleSignOut={handleSignOut}
          brandLabel={brandLabel}
          brandLogoUrl={brandLogoUrl}
          brandColor={brandColor}
          brandInitials={brandInitials}
          displayName={displayName}
          initials={initials}
          email={email}
          userRoles={userRoles}
          showOrganizationsNav={showOrganizationsNav}
          availableOrgIds={availableOrgIds}
          orgNames={orgNames}
          handleSelectOrg={handleSelectOrg}
          pathname={pathname}
          isGovernanceArea={isGovernanceArea}
          isMaseehaModule={isMaseehaModule}
          setAssignedRolesByOrg={setAssignedRolesByOrg}
          impersonation={impersonation}
          exitPending={exitPending}
          exitError={exitError}
          onExitImpersonation={() => { void exitImpersonation(); }}
        >
          {children}
        </AppShellContent>
      </ToastProvider>
    </ShellContext.Provider>
  );
}
interface AppShellContentProps {
  children: React.ReactNode;
  status: ShellLoadStatus;
  loadError: string | null;
  handleRetry: () => void;
  handleSignOut: () => Promise<void>;
  brandLabel: string;
  brandLogoUrl: string | null;
  brandColor: string;
  brandInitials: string;
  displayName: string | null;
  initials: string;
  email: string | null;
  userRoles: string[];
  showOrganizationsNav: boolean;
  availableOrgIds: string[];
  orgNames: Record<string, string>;
  handleSelectOrg: (orgId: string) => void;
  pathname: string;
  isGovernanceArea: boolean;
  isMaseehaModule: boolean;
  setAssignedRolesByOrg: React.Dispatch<React.SetStateAction<Record<string, string[]>>>;
  impersonation: ImpersonationView | null;
  exitPending: boolean;
  exitError: string | null;
  onExitImpersonation: () => void;
}

function AppShellContent({
  children,
  status,
  loadError,
  handleRetry,
  handleSignOut,
  brandLabel,
  brandLogoUrl,
  brandColor,
  brandInitials,
  displayName,
  initials,
  email,
  userRoles,
  showOrganizationsNav,
  availableOrgIds,
  orgNames,
  handleSelectOrg,
  pathname,
  isGovernanceArea,
  isMaseehaModule,
  setAssignedRolesByOrg,
  impersonation,
  exitPending,
  exitError,
  onExitImpersonation,
}: AppShellContentProps) {
  const router = useRouter();
  const perms = useStaffPermissions();
  const isOrgAdminOrAbove = useIsOrgAdminOrAbove();
  const selectedOrgId = useSelectedOrg();
  const accessToken = useShellAccessToken();
  const shellStaffToken = useShellStaffToken();
  const claims = useStaffClaims();

  // UI states
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const sp = new URLSearchParams(window.location.search);
        if (sp.has("collapsed")) return true;
        return window.localStorage?.getItem("zahraos_sidebar_collapsed") === "1";
      } catch {
        return false;
      }
    }
    return false;
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const sp = new URLSearchParams(window.location.search);
        if (sp.has("collapsed") || window.localStorage?.getItem("zahraos_sidebar_collapsed") === "1") {
          setSidebarCollapsed(true);
        }
      } catch {}
    }
  }, []);

  // Badge counts
  const [pendingApplicationsCount, setPendingApplicationsCount] = useState<number | null>(null);
  const [pendingHoursCount, setPendingHoursCount] = useState<number | null>(null);
  const [activeTeamCount, setActiveTeamCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!selectedOrgId || !accessToken) {
      setPendingApplicationsCount(null);
      setPendingHoursCount(null);
      setActiveTeamCount(null);
      return;
    }

    async function loadBadges() {
      try {
        const staffToken = shellStaffToken || (await fetchStaffToken(accessToken!));
        if (cancelled) return;

        const appsPromise = perms.canViewApplications
          ? listApplications({ organizationId: selectedOrgId!, limit: 100 }, staffToken)
          : null;
        const hoursPromise = perms.canViewHours
          ? listActivityHours({ organizationId: selectedOrgId!, limit: 100 }, staffToken)
          : null;

        const [appsRes, hoursRes] = await Promise.allSettled([
          appsPromise ?? Promise.resolve(null),
          hoursPromise ?? Promise.resolve(null),
        ]);

        if (!cancelled) {
          if (appsPromise && appsRes.status === "fulfilled" && appsRes.value) {
            const count = appsRes.value.applications.filter(
              (a) => a.status === "pending_review" || a.status === "submitted" || a.status === "under_review"
            ).length;
            setPendingApplicationsCount(count);
          } else if (!appsPromise) {
            setPendingApplicationsCount(null);
          }

          if (hoursPromise && hoursRes.status === "fulfilled" && hoursRes.value) {
            const count = hoursRes.value.activity.filter(
              (h) => h.verificationStatus === "pending"
            ).length;
            setPendingHoursCount(count);
          } else if (!hoursPromise) {
            setPendingHoursCount(null);
          }
        }

        if (perms.canManageTeam) {
          const supabase = getBrowserSupabaseClient();
          const { data: assignmentRows } = await supabase
            .from("staff_role_assignments")
            .select("staff_id")
            .eq("organization_id", selectedOrgId);

          if (cancelled) return;
          const staffIds = Array.from(
            new Set((assignmentRows ?? []).map((a: { staff_id: string }) => a.staff_id))
          );
          if (staffIds.length > 0) {
            const { data: staffRows } = await supabase
              .from("staff")
              .select("id")
              .in("id", staffIds)
              .eq("status", "active");
            if (!cancelled) {
              setActiveTeamCount((staffRows ?? []).length);
            }
          } else {
            if (!cancelled) {
              setActiveTeamCount(0);
            }
          }
        } else {
          if (!cancelled) {
            setActiveTeamCount(null);
          }
        }

        if (selectedOrgId && claims?.staffId) {
          try {
            const supabase = getBrowserSupabaseClient();
            const { data: userAssignments } = await supabase
              .from("staff_role_assignments")
              .select("organization_id, roles(name)")
              .eq("staff_id", claims.staffId);
            if (userAssignments && !cancelled) {
              const map: Record<string, string[]> = {};
              for (const a of userAssignments as any[]) {
                const rName = Array.isArray(a.roles) ? a.roles[0]?.name : a.roles?.name;
                if (rName && a.organization_id) {
                  const list = map[a.organization_id] ?? [];
                  if (!list.includes(rName)) list.push(rName);
                  map[a.organization_id] = list;
                }
              }
              setAssignedRolesByOrg((prev) => ({ ...prev, ...map }));
            }
          } catch {
            // Silently catch
          }
        }
      } catch {
        // Silently catch so shell loading is unaffected
      }
    }

    loadBadges();

    return () => {
      cancelled = true;
    };
  }, [selectedOrgId, accessToken, shellStaffToken, perms.canViewApplications, perms.canViewHours, perms.canManageTeam, claims?.staffId]);

  const [isNavigating, setIsNavigating] = useState(false);

  useEffect(() => {
    setIsNavigating(false);
  }, [pathname]);

  useEffect(() => {
    function handleAnchorClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (
        href &&
        href.startsWith("/") &&
        !href.startsWith("//") &&
        !anchor.getAttribute("target") &&
        !anchor.hasAttribute("download") &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.altKey &&
        e.button === 0
      ) {
        try {
          const url = new URL(href, window.location.href);
          if (url.pathname !== window.location.pathname) {
            setIsNavigating(true);
          }
        } catch {
          // ignore malformed URLs
        }
      }
    }

    document.addEventListener("click", handleAnchorClick, { capture: true });
    return () => document.removeEventListener("click", handleAnchorClick, { capture: true });
  }, []);

  useEffect(() => {
    function handleClickOutside() {
      setUserDropdownOpen(false);
    }
    if (userDropdownOpen) {
      window.addEventListener("click", handleClickOutside);
      return () => window.removeEventListener("click", handleClickOutside);
    }
  }, [userDropdownOpen]);

  const hasAnyYouthRepublicNav =
    perms.canAccessDashboard ||
    perms.canViewDrives ||
    perms.canViewApplications ||
    perms.canViewHours ||
    perms.canViewVolunteers ||
    perms.canVerifyIdentity ||
    Boolean(perms.canVerifyIdentityPhysical);
  const showGovernanceNav =
    perms.canManageTeam ||
    perms.canViewOrganization ||
    perms.canViewInquiries ||
    isOrgAdminOrAbove ||
    isMaseehaModule;
  // A divider and extra top margin only belong between groups. Custom roles
  // whose first visible group is governance or organizations should sit under
  // the logo the same way Youth Republic does for a full admin.
  const hasNavBeforeGovernance = isMaseehaModule || hasAnyYouthRepublicNav;
  const hasNavBeforeOrganizations = hasNavBeforeGovernance || showGovernanceNav;

  return (
    <>
      {isNavigating && (
        <div className="nav-progress-bar" role="progressbar" aria-label="Loading page">
          <div className="nav-progress-indicator" />
        </div>
      )}
      {impersonation && (
        <ImpersonationBanner
          targetName={impersonation.targetName}
          pending={exitPending}
          error={exitError}
          onExit={onExitImpersonation}
        />
      )}
      <div className={`app-shell ${impersonation ? "is-impersonating" : ""} ${isMaseehaModule ? "theme-saving9" : ""}`}>
        <div
          className={`sidebar-backdrop ${mobileSidebarOpen ? "open" : ""}`}
          onClick={() => setMobileSidebarOpen(false)}
        />

        {/* Left Collapsible Sidebar */}
        <aside
          className={`app-sidebar ${sidebarCollapsed ? "collapsed" : ""} ${mobileSidebarOpen ? "open" : ""}`}
          onClick={(e) => {
            if (sidebarCollapsed) {
              const target = e.target as HTMLElement;
              const clickedInteractive = target.closest("a, button, input, [role='button'], .sidebar-nav-item, .sidebar-toggle-btn, .sidebar-logo-btn");
              if (!clickedInteractive) {
                setSidebarCollapsed(false);
              }
            }
          }}
        >
          <div className="sidebar-scroll-region">
            <div className="sidebar-header">
              <div
                className="sidebar-brand-left"
                onClick={() => {
                  if (sidebarCollapsed) {
                    setSidebarCollapsed(false);
                  } else {
                    const home = isMaseehaModule
                      ? "/maseeha/dashboard"
                      : firstAllowedDestination(perms)?.href;
                    if (home) router.push(home);
                    setMobileSidebarOpen(false);
                  }
                }}
              >
                <button
                  type="button"
                  className="sidebar-logo-btn"
                  title={sidebarCollapsed ? "Expand Sidebar" : brandLabel}
                  aria-label={sidebarCollapsed ? "Expand Sidebar" : brandLabel}
                  onClick={(e) => {
                    if (sidebarCollapsed) {
                      e.stopPropagation();
                      setSidebarCollapsed(false);
                    }
                  }}
                >
                  {isMaseehaModule ? (
                    <div
                      className="sidebar-brand-card"
                      style={{
                        width: 32,
                        height: 32,
                        minWidth: 32,
                        minHeight: 32,
                        borderRadius: 8,
                        background: "#FFFFFF",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        padding: 3,
                        boxSizing: "border-box",
                        flexShrink: 0,
                        overflow: "hidden",
                        boxShadow: "0 1px 4px rgba(0, 0, 0, 0.25)",
                      }}
                    >
                      <img
                        src="/assets/saving9-square-badge.png"
                        alt={`${brandLabel} logo`}
                        className="sidebar-logo-img"
                        style={{
                          width: "100%",
                          height: "100%",
                          maxWidth: 24,
                          maxHeight: 24,
                          objectFit: "contain",
                          display: "block",
                        }}
                        loading="eager"
                        decoding="sync"
                      />
                    </div>
                  ) : brandLogoUrl ? (
                    <img
                      src={brandLogoUrl}
                      alt={`${brandLabel} logo`}
                      className="sidebar-logo-img"
                      /* No background: a transparent logo sits on the sidebar itself; a
                         logo with its own coloured background fills the rounded square. */
                      style={{ width: 22, height: 22, borderRadius: 5, objectFit: "contain", overflow: "hidden", flexShrink: 0 }}
                    />
                  ) : (
                    <span
                      className="sidebar-logo-img"
                      aria-hidden="true"
                      style={{
                        width: 22, height: 22, borderRadius: 5, background: brandColor, color: "#fff",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: 11, fontWeight: 700, lineHeight: 1, flexShrink: 0,
                      }}
                    >
                      {brandInitials}
                    </span>
                  )}
                  <span className="collapsed-hover-icon" title="Expand Sidebar">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect width="18" height="18" x="3" y="3" rx="3" />
                      <path d="M9 3v18" />
                    </svg>
                  </span>
                </button>
                <span className="sidebar-title">{brandLabel}</span>
              </div>
              <button
                type="button"
                className="sidebar-toggle-btn"
                onClick={() => {
                  // On mobile the sidebar is a drawer — the toggle dismisses
                  // it. On desktop it collapses to the icon rail.
                  const isMobile =
                    typeof window !== "undefined" &&
                    typeof window.matchMedia === "function" &&
                    window.matchMedia("(max-width: 992px)").matches;
                  if (isMobile) {
                    setMobileSidebarOpen(false);
                  } else {
                    setSidebarCollapsed((v) => {
                      const next = !v;
                      try {
                        window.localStorage?.setItem("zahraos_sidebar_collapsed", next ? "1" : "0");
                      } catch {}
                      return next;
                    });
                  }
                }}
                title={sidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
                aria-label="Toggle Sidebar"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect width="18" height="18" x="3" y="3" rx="3" />
                  <path d="M9 3v18" />
                </svg>
              </button>
            </div>

            <nav className="sidebar-nav">
              {isMaseehaModule ? (
                <>
                  <div className="nav-group-label">Maseeha Emergency Network</div>

                  <Link
                    href="/maseeha/dashboard"
                    prefetch={false}
                    aria-label="Dashboard"
                    className={`sidebar-nav-item ${pathname === "/maseeha" || pathname === "/maseeha/dashboard" ? "active" : ""}`}
                    onClick={() => setMobileSidebarOpen(false)}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                      <rect x="3" y="3" width="7" height="7" />
                      <rect x="14" y="3" width="7" height="7" />
                      <rect x="14" y="14" width="7" height="7" />
                      <rect x="3" y="14" width="7" height="7" />
                    </svg>
                    <span className="nav-label">Dashboard</span>
                  </Link>

                  <Link
                    href="/maseeha/cases"
                    prefetch={false}
                    aria-label="Emergency Cases"
                    className={`sidebar-nav-item ${pathname?.startsWith("/maseeha/cases") ? "active" : ""}`}
                    onClick={() => setMobileSidebarOpen(false)}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                      <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
                      <path d="M9 14h6" />
                      <path d="M12 11v6" />
                    </svg>
                    <span className="nav-label">Emergency Cases</span>
                    <span className="side-badge">12</span>
                  </Link>

                  <Link
                    href="/maseeha/zakat"
                    prefetch={false}
                    aria-label="Zakat Relief Audit"
                    className={`sidebar-nav-item ${pathname?.startsWith("/maseeha/zakat") ? "active" : ""}`}
                    onClick={() => setMobileSidebarOpen(false)}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                      <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
                      <path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
                      <path d="M7 21h10" /><path d="M12 3v18" /><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" />
                    </svg>
                    <span className="nav-label">Zakat Relief Audit</span>
                    <span className="side-badge">4</span>
                  </Link>

                  <Link
                    href="/maseeha/fleet"
                    prefetch={false}
                    aria-label="Ambulance Fleet"
                    className={`sidebar-nav-item ${pathname?.startsWith("/maseeha/fleet") ? "active" : ""}`}
                    onClick={() => setMobileSidebarOpen(false)}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                      <path d="M10 17h4V5H2v12h3" />
                      <path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h2" />
                      <circle cx="7.5" cy="17.5" r="2.5" />
                      <circle cx="17.5" cy="17.5" r="2.5" />
                    </svg>
                    <span className="nav-label">Ambulance Fleet</span>
                  </Link>

                  <Link
                    href="/maseeha/supplies"
                    prefetch={false}
                    aria-label="Medical Supplies"
                    className={`sidebar-nav-item ${pathname?.startsWith("/maseeha/supplies") ? "active" : ""}`}
                    onClick={() => setMobileSidebarOpen(false)}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                      <path d="m7.5 4.27 9 5.15" />
                      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                      <path d="m3.3 7 8.7 5 8.7-5" /><path d="M12 22V12" />
                    </svg>
                    <span className="nav-label">Medical Supplies</span>
                  </Link>
                </>
              ) : (
                <>
                  {hasAnyYouthRepublicNav && (
                    <div className="nav-group-label">Youth Republic</div>
                  )}

                  {perms.canAccessDashboard && (
                    <Link
                      href="/youth-republic/dashboard"
                      prefetch={false}
                      aria-label="Dashboard"
                      className={`sidebar-nav-item ${pathname?.includes("/dashboard") ? "active" : ""}`}
                      onClick={() => setMobileSidebarOpen(false)}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                        <rect x="3" y="3" width="7" height="7" />
                        <rect x="14" y="3" width="7" height="7" />
                        <rect x="14" y="14" width="7" height="7" />
                        <rect x="3" y="14" width="7" height="7" />
                      </svg>
                      <span className="nav-label">Dashboard</span>
                    </Link>
                  )}

                  {perms.canViewDrives && (
                    <Link
                      href="/youth-republic/drives"
                      prefetch={false}
                      aria-label="Drives"
                      className={`sidebar-nav-item ${pathname?.includes("/drives") ? "active" : ""}`}
                      onClick={() => setMobileSidebarOpen(false)}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                      </svg>
                      <span className="nav-label">Drives</span>
                    </Link>
                  )}

                  {perms.canViewApplications && (
                    <Link
                      href="/youth-republic/applications"
                      prefetch={false}
                      aria-label="Applications"
                      className={`sidebar-nav-item ${pathname?.includes("/applications") ? "active" : ""}`}
                      onClick={() => setMobileSidebarOpen(false)}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                      </svg>
                      <span className="nav-label">Applications</span>
                      {pendingApplicationsCount !== null && pendingApplicationsCount > 0 && (
                        <span className="side-badge" id="side-badge-apps">{pendingApplicationsCount}</span>
                      )}
                    </Link>
                  )}

                  {perms.canViewHours && (
                    <Link
                      href="/youth-republic/hours"
                      prefetch={false}
                      aria-label="Hours"
                      className={`sidebar-nav-item ${pathname?.includes("/hours") ? "active" : ""}`}
                      onClick={() => setMobileSidebarOpen(false)}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                        <circle cx="12" cy="12" r="10" />
                        <polyline points="12 6 12 12 16 14" />
                      </svg>
                      <span className="nav-label">Hours Verification</span>
                      {pendingHoursCount !== null && pendingHoursCount > 0 && (
                        <span className="side-badge" id="side-badge-hours">{pendingHoursCount}</span>
                      )}
                    </Link>
                  )}

                  {perms.canViewVolunteers && (
                    <Link
                      href="/youth-republic/volunteers"
                      prefetch={false}
                      aria-label="Volunteers"
                      className={`sidebar-nav-item ${pathname?.includes("/volunteers") ? "active" : ""}`}
                      onClick={() => setMobileSidebarOpen(false)}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                        <circle cx="9" cy="7" r="4" />
                        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                      </svg>
                      <span className="nav-label">Volunteers</span>
                    </Link>
                  )}

                  {(perms.canVerifyIdentity || perms.canVerifyIdentityPhysical) && (
                    <Link
                      href="/youth-republic/identity"
                      prefetch={false}
                      aria-label="Identity Verification"
                      className={`sidebar-nav-item ${pathname?.startsWith("/youth-republic/identity") ? "active" : ""}`}
                      onClick={() => setMobileSidebarOpen(false)}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                        <rect x="3" y="4" width="18" height="16" rx="2" />
                        <circle cx="9" cy="10" r="2" />
                        <path d="M15 8h3" />
                        <path d="M15 12h3" />
                        <path d="M7 16h10" />
                      </svg>
                      <span className="nav-label">Identity Verification</span>
                    </Link>
                  )}
                </>
              )}

              {showGovernanceNav && (
                <>
                  {hasNavBeforeGovernance && (
                    <div className="sidebar-module-divider" role="separator" aria-hidden="true" />
                  )}
                  <div className={`nav-group-label${hasNavBeforeGovernance ? " nav-group-follow" : ""}`}>Team & Governance</div>
                  {(perms.canViewOrganization || perms.canManageTeam || isOrgAdminOrAbove || isMaseehaModule) && (
                    <Link
                      href="/team/organization"
                      prefetch={false}
                      aria-label="Organization"
                      className={`sidebar-nav-item ${pathname === "/team/organization" || pathname === "/organization" ? "active" : ""}`}
                      onClick={() => setMobileSidebarOpen(false)}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                        <path d="M3 21h18" /><path d="M5 21V7l8-4v18" /><path d="M19 21V11l-6-4" />
                        <path d="M9 9v.01" /><path d="M9 12v.01" /><path d="M9 15v.01" /><path d="M9 18v.01" />
                      </svg>
                      <span className="nav-label">Organization</span>
                    </Link>
                  )}
                  {(perms.canViewInquiries || isMaseehaModule) && (
                    <Link
                      href="/team/organization/inquiries"
                      prefetch={false}
                      aria-label="Partner Inquiries"
                      className={`sidebar-nav-item ${pathname?.startsWith("/team/organization/inquiries") || pathname?.startsWith("/organization/inquiries") ? "active" : ""}`}
                      onClick={() => setMobileSidebarOpen(false)}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                      </svg>
                      <span className="nav-label">Partner Inquiries</span>
                    </Link>
                  )}
                  {(perms.canManageTeam || isOrgAdminOrAbove || isMaseehaModule) && (
                    <>
                      <Link href="/team/members" prefetch={false} aria-label="Team Members"
                        className={`sidebar-nav-item ${pathname === "/team/members" ? "active" : ""}`}
                        onClick={() => setMobileSidebarOpen(false)}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                          <path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
                        </svg>
                        <span className="nav-label">Team Members</span>
                        {((activeTeamCount !== null && activeTeamCount > 0) || isMaseehaModule) && (
                          <span className="side-badge" id="side-badge-team">{activeTeamCount ?? 6}</span>
                        )}
                      </Link>
                      <Link href="/team/roles" prefetch={false} aria-label="Roles & Permissions"
                        className={`sidebar-nav-item ${pathname === "/team/roles" ? "active" : ""}`}
                        onClick={() => setMobileSidebarOpen(false)}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                        <span className="nav-label">Roles &amp; Permissions</span>
                      </Link>
                      <Link href="/team/audit" prefetch={false} aria-label="Audit Log"
                        className={`sidebar-nav-item ${pathname === "/team/audit" ? "active" : ""}`}
                        onClick={() => setMobileSidebarOpen(false)}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                          <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
                        </svg>
                        <span className="nav-label">Audit Log</span>
                      </Link>
                      <div
                        className="sidebar-nav-item coming-soon-nav-item cursor-not-allowed opacity-65"
                        title="Data Controls (Coming Soon)"
                        aria-label="Data Controls"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                          <ellipse cx="12" cy="5" rx="9" ry="3" />
                          <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
                          <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
                        </svg>
                        <span className="nav-label">Data Controls</span>
                        <span className="coming-soon-badge">Coming Soon</span>
                      </div>
                    </>
                  )}
                </>
              )}

              {showOrganizationsNav && (
                <>
                  {hasNavBeforeOrganizations && (
                    <div className="sidebar-module-divider" role="separator" aria-hidden="true" />
                  )}
                  <Link
                    href="/organizations"
                    prefetch={false}
                    aria-label="Organizations"
                    className={`sidebar-nav-item ${pathname === "/organizations" ? "active" : ""}`}
                    onClick={() => setMobileSidebarOpen(false)}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="icon-svg flex-shrink-0" aria-hidden="true">
                      <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                      <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                    </svg>
                    <span className="nav-label">Organizations</span>
                  </Link>
                </>
              )}
            </nav>
          </div>

          <div className="sidebar-footer">
            <div className="sidebar-credit">
              <div className="sidebar-copy">ZahraOS &copy; 2026</div>
              <div className="sidebar-project">
                <a
                  href="https://themohsinproject.org"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sidebar-project-link"
                >
                  A free software by The Mohsin Project
                </a>
                <img
                  src="/assets/mohsin-project-white-bird.png"
                  alt="The Mohsin Project"
                  className="mohsin-white-bird-img"
                  loading="lazy"
                  decoding="async"
                />
              </div>
            </div>
            <div className="sidebar-credit-collapsed" title="Copyright ZahraOS · The Mohsin Project">
              <img
                src="/assets/mohsin-project-white-bird.png"
                alt=""
                aria-hidden="true"
                className="mohsin-white-bird-img"
                style={{ height: 16, width: "auto", margin: "0 auto", display: "inline-block" }}
                loading="lazy"
                decoding="async"
              />
            </div>
          </div>
        </aside>

        {/* App Main Layout Canvas */}
        <div className="app-main-layout">
          {/* Top Fixed Header */}
          <header className="admin-header">
            <div className="header-main">
              <div className="header-left">
                <button
                  type="button"
                  className="mobile-menu-btn"
                  onClick={() => {
                    setSidebarCollapsed(false);
                    setMobileSidebarOpen(true);
                  }}
                  aria-label="Open navigation menu"
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect width="18" height="18" x="3" y="3" rx="3" />
                    <path d="M9 3v18" />
                  </svg>
                </button>

                <div
                  className="brand-name-lockup"
                  onClick={() => {
                    const home = isMaseehaModule
                      ? "/maseeha/dashboard"
                      : firstAllowedDestination(perms)?.href;
                    if (home) router.push(home);
                  }}
                >
                  <span className="brand-title">
                    {isMaseehaModule
                      ? "Maseeha"
                      : isGovernanceArea ||
                          (status !== "loading" &&
                            pathname.startsWith("/youth-republic") &&
                            !(
                              perms.canAccessDashboard ||
                              perms.canViewDrives ||
                              perms.canViewApplications ||
                              perms.canViewHours ||
                              perms.canViewVolunteers ||
                              perms.canVerifyIdentity ||
                              perms.canVerifyIdentityPhysical
                            ))
                        ? "Team & Governance"
                        : "Youth Republic"}
                  </span>
                </div>
              </div>

              <div className="header-actions">
                {selectedOrgId && (
                  <OrgSwitcher
                    orgIds={availableOrgIds}
                    selectedOrgId={selectedOrgId}
                    orgNames={orgNames}
                    onSelect={handleSelectOrg}
                  />
                )}

                {/* Profile Pill */}
                <div
                  className="user-pill"
                  onClick={(e) => {
                    e.stopPropagation();
                    setUserDropdownOpen(!userDropdownOpen);
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label="User Profile Menu"
                >
                  <div className="avatar">{initials}</div>
                </div>

                {/* User Profile Dropdown Menu */}
                {userDropdownOpen && (
                  <div
                    className="user-dropdown-menu open"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="user-dropdown-profile">
                      <div className="avatar-large">{initials}</div>
                      <div style={{ overflow: "hidden" }}>
                        <div style={{ fontWeight: 600, fontSize: "var(--text-base)", color: "var(--ink)", lineHeight: 1.2 }}>
                          {displayName ?? "Admin Staff"}
                        </div>
                        {email && (
                          <div style={{ fontSize: "var(--text-xs)", color: "var(--ink-2)", marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {email}
                          </div>
                        )}
                        <div style={{ display: "flex", flexWrap: "wrap", gap: ".35rem", marginTop: ".45rem", alignItems: "center" }}>
                          {userRoles.map((role) => (
                            <span
                              key={role}
                              className="badge badge-pos"
                              style={{
                                fontSize: "var(--text-2xs)",
                                padding: ".15rem .45rem",
                                fontWeight: 500,
                                textTransform: "none",
                                letterSpacing: "normal",
                              }}
                            >
                              {role}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="user-dropdown-items">
                      <button
                        type="button"
                        className="user-dropdown-item"
                        onClick={() => {
                          setUserDropdownOpen(false);
                          setPasswordModalOpen(true);
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: ".6rem" }}>
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                          </svg>
                          <span>Change Password</span>
                        </div>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: "var(--ink-3)" }}>
                          <polyline points="9 18 15 12 9 6" />
                        </svg>
                      </button>

                      <div style={{ height: "1px", background: "var(--line-subtle)", margin: ".2rem 0" }} />

                      <button
                        type="button"
                        className="user-dropdown-item danger"
                        onClick={() => {
                          setUserDropdownOpen(false);
                          handleSignOut();
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: ".6rem" }}>
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                            <polyline points="16 17 21 12 16 7" />
                            <line x1="21" y1="12" x2="9" y2="12" />
                          </svg>
                          <span>Sign Out</span>
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Main Application Container */}
          <main className="app-wrap">
            {status === "error" && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                <p className="font-semibold">We could not load your account. {loadError}</p>
                <button type="button" onClick={handleRetry} className="mt-2 font-medium underline">
                  Retry
                </button>
              </div>
            )}
            {/* Hold the page back until the account (and its selected org) is
                resolved, so no screen flashes a "select an organization"
                empty state during hydration. */}
            {status === "loading" ? <ShellContentSkeleton /> : children}
          </main>
        </div>
      </div>

      {/* Change Password Modal */}
      <ChangePasswordModal
        isOpen={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
      />
    </>
  );
}
