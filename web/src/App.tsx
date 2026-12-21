import { useEffect as useSeoEffect } from 'react';
import { useLocation as useSeoLocation } from 'react-router-dom';
import { applyClientSeo } from './lib/clientSeo';
import { BRAND_TITLE, publicPage } from './lib/publicSeo';
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { PageLoading } from './components/PageLoading';
import { AppProvider, useApp } from './context/AppContext';
import { AdultCatalogProvider } from './context/AdultCatalogContext';
import { SiteAssetsProvider } from './context/SiteAssetsContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppShell } from './components/AppShell';
import { ProfileCompletionGate } from './components/ProfileCompletionGate';
import { ToastProvider } from './components/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { createErrorReporter, notifyError, setErrorReporter } from './lib/errors';
import { getSupabase } from './lib/supabase';
import { warmupCaptcha } from './lib/captcha';
import { HomePage } from './pages/HomePage';

/**
 * Route-level code splitting: home stays eager; discover/work and the rest load on visit.
 */
function lazyPage<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  return lazy(() => load().then((m) => ({ default: m[name] as unknown as ComponentType })));
}
const SearchPage = lazyPage(() => import('./pages/SearchPage'), 'SearchPage');
const SeriesPage = lazyPage(() => import('./pages/SeriesPage'), 'SeriesPage');
const ReadNovelPage = lazyPage(() => import('./pages/ReadNovelPage'), 'ReadNovelPage');
const ReadMangaPage = lazyPage(() => import('./pages/ReadMangaPage'), 'ReadMangaPage');
const NotFoundPage = lazyPage(() => import('./pages/NotFoundPage'), 'NotFoundPage');
const LoginPage = lazyPage(() => import('./pages/LoginPage'), 'LoginPage');
const SignupPage = lazyPage(() => import('./pages/SignupPage'), 'SignupPage');
const TopupPage = lazyPage(() => import('./pages/TopupPage'), 'TopupPage');
const PayResultPage = lazyPage(() => import('./pages/PayResultPage'), 'PayResultPage');
const WalletPage = lazyPage(() => import('./pages/WalletPage'), 'WalletPage');
const LibraryPage = lazyPage(() => import('./pages/LibraryPage'), 'LibraryPage');
const HistoryPage = lazyPage(() => import('./pages/HistoryPage'), 'HistoryPage');
const NotificationsPage = lazyPage(() => import('./pages/NotificationsPage'), 'NotificationsPage');
const RankingPage = lazyPage(() => import('./pages/RankingPage'), 'RankingPage');
const MePage = lazyPage(() => import('./pages/MePage'), 'MePage');
const ProfilePage = lazyPage(() => import('./pages/ProfilePage'), 'ProfilePage');
const LegalTosPage = lazyPage(() => import('./pages/LegalTosPage'), 'LegalTosPage');
const LegalPrivacyPage = lazyPage(() => import('./pages/LegalPrivacyPage'), 'LegalPrivacyPage');
const LegalCoinsPage = lazyPage(() => import('./pages/LegalCoinsPage'), 'LegalCoinsPage');
const GuidePage = lazyPage(() => import('./pages/GuidePage'), 'GuidePage');
const LegalTakedownPage = lazyPage(() => import('./pages/LegalTakedownPage'), 'LegalTakedownPage');
const HelpPage = lazyPage(() => import('./pages/HelpPage'), 'HelpPage');
const NewsPage = lazyPage(() => import('./pages/NewsPage'), 'NewsPage');
const ReportPage = lazyPage(() => import('./pages/ReportPage'), 'ReportPage');
const SettingsPage = lazyPage(() => import('./pages/SettingsPage'), 'SettingsPage');
const DevicesPage = lazyPage(() => import('./pages/DevicesPage'), 'DevicesPage');
const DeleteAccountPage = lazyPage(() => import('./pages/DeleteAccountPage'), 'DeleteAccountPage');
const ForgotPasswordPage = lazyPage(() => import('./pages/ForgotPasswordPage'), 'ForgotPasswordPage');
const ResetPasswordPage = lazyPage(() => import('./pages/ResetPasswordPage'), 'ResetPasswordPage');
const VerifyEmailPage = lazyPage(() => import('./pages/VerifyEmailPage'), 'VerifyEmailPage');
const AuthorPage = lazyPage(() => import('./pages/AuthorPage'), 'AuthorPage');
const WriterLayout = lazyPage(() => import('./pages/writer/WriterLayout'), 'WriterLayout');
const WriterDashboard = lazyPage(() => import('./pages/writer/WriterDashboard'), 'WriterDashboard');
const WriterNewsPage = lazyPage(() => import('./pages/writer/WriterNewsPage'), 'WriterNewsPage');
const WriterLearnPage = lazyPage(() => import('./pages/writer/WriterLearnPage'), 'WriterLearnPage');
const WriterWorksPage = lazyPage(() => import('./pages/writer/WriterWorksPage'), 'WriterWorksPage');
const WriterWorkDetailPage = lazyPage(() => import('./pages/writer/WriterWorkDetailPage'), 'WriterWorkDetailPage');
const WriterWorkForm = lazyPage(() => import('./pages/writer/WriterWorkForm'), 'WriterWorkForm');
const WriterChapterForm = lazyPage(() => import('./pages/writer/WriterChapterForm'), 'WriterChapterForm');
const WriterPayoutPage = lazyPage(() => import('./pages/writer/WriterPayoutPage'), 'WriterPayoutPage');
const WriterRegisterPage = lazyPage(() => import('./pages/writer/WriterRegisterPage'), 'WriterRegisterPage');
const WriterCommissionPage = lazyPage(() => import('./pages/writer/WriterCommissionPage'), 'WriterCommissionPage');
const WriterReportsPage = lazyPage(() => import('./pages/writer/WriterReportsPage'), 'WriterReportsPage');
const WriterCommentsPage = lazyPage(() => import('./pages/writer/WriterCommentsPage'), 'WriterCommentsPage');
const WriterNotificationsPage = lazyPage(() => import('./pages/writer/WriterNotificationsPage'), 'WriterNotificationsPage');
const WriterTermsPage = lazyPage(() => import('./pages/writer/WriterTermsPage'), 'WriterTermsPage');
const AdminLayout = lazyPage(() => import('./pages/admin/AdminLayout'), 'AdminLayout');
const AdminDashboard = lazyPage(() => import('./pages/admin/AdminDashboard'), 'AdminDashboard');
const AdminCreatorNewsPage = lazyPage(() => import('./pages/admin/AdminCreatorNewsPage'), 'AdminCreatorNewsPage');
const AdminCreatorLearnPage = lazyPage(() => import('./pages/admin/AdminCreatorLearnPage'), 'AdminCreatorLearnPage');
const AdminAuthorsPage = lazyPage(() => import('./pages/admin/AdminAuthorsPage'), 'AdminAuthorsPage');
const AdminWorksPage = lazyPage(() => import('./pages/admin/AdminWorksPage'), 'AdminWorksPage');
const AdminReportsPage = lazyPage(() => import('./pages/admin/AdminReportsPage'), 'AdminReportsPage');
const AdminCommentsPage = lazyPage(() => import('./pages/admin/AdminCommentsPage'), 'AdminCommentsPage');
const AdminTakedownsPage = lazyPage(() => import('./pages/admin/AdminTakedownsPage'), 'AdminTakedownsPage');
const AdminLedgerPage = lazyPage(() => import('./pages/admin/AdminLedgerPage'), 'AdminLedgerPage');
const AdminPayoutsPage = lazyPage(() => import('./pages/admin/AdminPayoutsPage'), 'AdminPayoutsPage');
const AdminRefundsPage = lazyPage(() => import('./pages/admin/AdminRefundsPage'), 'AdminRefundsPage');
const AdminFreeCoinsPage = lazyPage(() => import('./pages/admin/AdminFreeCoinsPage'), 'AdminFreeCoinsPage');
const AdminEmailsPage = lazyPage(() => import('./pages/admin/AdminEmailsPage'), 'AdminEmailsPage');
const AdminLinePage = lazyPage(() => import('./pages/admin/AdminLinePage'), 'AdminLinePage');
const LineAccountPage = lazyPage(() => import('./pages/LineAccountPage'), 'LineAccountPage');
const LineCallbackPage = lazyPage(() => import('./pages/LineCallbackPage'), 'LineCallbackPage');
const LineCompletePage = lazyPage(() => import('./pages/LineCompletePage'), 'LineCompletePage');
const GoogleCallbackPage = lazyPage(() => import('./pages/GoogleCallbackPage'), 'GoogleCallbackPage');
const AdminCategoriesPage = lazyPage(() => import('./pages/admin/AdminCategoriesPage'), 'AdminCategoriesPage');
const AdminWorkTypesPage = lazyPage(() => import('./pages/admin/AdminWorkTypesPage'), 'AdminWorkTypesPage');
const AdminBannersPage = lazyPage(() => import('./pages/admin/AdminBannersPage'), 'AdminBannersPage');
const AdminAssetsPage = lazyPage(() => import('./pages/admin/AdminAssetsPage'), 'AdminAssetsPage');
const AdminAuthorDetailPage = lazyPage(() => import('./pages/admin/AdminAuthorDetailPage'), 'AdminAuthorDetailPage');
const AdminActivityPage = lazyPage(() => import('./pages/admin/AdminActivityPage'), 'AdminActivityPage');
const AdminUsersPage = lazyPage(() => import('./pages/admin/AdminUsersPage'), 'AdminUsersPage');
const AdminGoldCodesPage = lazyPage(() => import('./pages/admin/AdminGoldCodesPage'), 'AdminGoldCodesPage');
const AdminCoinPacksPage = lazyPage(() => import('./pages/admin/AdminCoinPacksPage'), 'AdminCoinPacksPage');
const AdminTiersPage = lazyPage(() => import('./pages/admin/AdminTiersPage'), 'AdminTiersPage');
const AdminReaderRanksPage = lazyPage(() => import('./pages/admin/AdminReaderRanksPage'), 'AdminReaderRanksPage');
const AdminTopupCyclePage = lazyPage(() => import('./pages/admin/AdminTopupCyclePage'), 'AdminTopupCyclePage');
const AdminLegalPagesPage = lazyPage(() => import('./pages/admin/AdminLegalPagesPage'), 'AdminLegalPagesPage');
const AdminContactLinksPage = lazyPage(() => import('./pages/admin/AdminContactLinksPage'), 'AdminContactLinksPage');
// TWILIGHT_COLLECTION_HIDDEN — restore these page imports (as lazyPage) when un-hiding routes below
// import { MyCollectionPage } from './pages/collection/MyCollectionPage';
// import { ProfileCollectionPickerPage } from './pages/collection/ProfileCollectionPickerPage';
// import { ReaderStatsPage } from './pages/collection/ReaderStatsPage';
// import { MyAchievementsPage } from './pages/collection/MyAchievementsPage';
// import { DiscoverCollectionPage } from './pages/collection/DiscoverCollectionPage';
// import { IdentityCardPage } from './pages/collection/IdentityCardPage';
// import { ReadingWrappedPage } from './pages/collection/ReadingWrappedPage';
// import { PublicIdentitySharePage } from './pages/collection/PublicIdentitySharePage';
// import { EventsPage } from './pages/EventsPage';
// import { EventDetailPage } from './pages/EventDetailPage';
// import { WriterYearlySummaryPage } from './pages/writer/WriterYearlySummaryPage';

/**
 * Keep every route unmounted until the first session read finishes.
 * Otherwise guards see `user === null` and send a still-signed-in reader to login.
 */
function AuthHydrationGate({ children }: { children: ReactNode }) {
  const { loading, user } = useApp();
  const { pathname } = useLocation();
  // Signed-out visitors may log in soon: fetch the Turnstile script once the page is idle,
  // so the login form does not wait on the CDN. Solving still starts on the auth pages.
  useSeoEffect(() => {
    if (loading || user) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(warmupCaptcha, { timeout: 5000 });
    else window.setTimeout(warmupCaptcha, 3000);
  }, [loading, user]);
  // Password-reset / OAuth callbacks must paint immediately — do not wait on
  // the main session hydrate (which also skips consuming the recovery hash).
  if (loading && !pathname.startsWith('/auth/')) {
    return <PageLoading variant="full" label="กำลังตรวจสอบเซสชัน…" />;
  }
  return children;
}

/** Preserve ?next= and other query params when aliasing short auth paths. */
function RedirectKeepSearch({ to }: { to: string }) {
  const { search } = useLocation();
  return <Navigate to={`${to}${search}`} replace />;
}

// รายงาน error ไป log (ไม่ผูกกับ React) — ไม่มี Supabase (mock) จะข้ามเงียบ ๆ
setErrorReporter(createErrorReporter({
  rpc: async (fn, args) => {
    const sb = getSupabase();
    if (!sb) return { error: null };
    return sb.rpc(fn, args);
  },
  route: () => window.location.pathname,
  appVersion: import.meta.env.VITE_APP_VERSION ?? 'dev',
}));
window.addEventListener('unhandledrejection', (ev) => { notifyError(ev.reason, { scope: 'unhandled' }); });

function RouteSeo() {
  const { pathname } = useSeoLocation();
  useSeoEffect(() => {
    const p = pathname.replace(/\/+$/, '') || '/';
    const page = publicPage(p === '/search' ? '/discover' : p);
    if (page) applyClientSeo(page[0], page[1], p === '/search' ? '/discover' : p);
    else if (!/^\/(?:works|authors)\/[^/]+$/.test(p)) applyClientSeo(BRAND_TITLE, '', undefined, true);
    else applyClientSeo(BRAND_TITLE, '', undefined);
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <ThemeProvider>
    <AppProvider>
    <SiteAssetsProvider>
    <ToastProvider>
      <ErrorBoundary>
      <BrowserRouter>
        <RouteSeo />
        <AuthHydrationGate>
        <ProfileCompletionGate>
        <AdultCatalogProvider>
        <Suspense fallback={<PageLoading variant="full" label="กำลังโหลด…" />}>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<HomePage />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="discover" element={<SearchPage />} />
            <Route path="ranking" element={<RankingPage />} />
            <Route path="check-in" element={<Navigate to="/" replace />} />
            <Route path="referral" element={<Navigate to="/" replace />} />
            <Route path="works/:slug" element={<SeriesPage />} />
            <Route path="read/novel/:workId/:chapterId" element={<ReadNovelPage />} />
            <Route path="read/manga/:workId/:chapterId" element={<ReadMangaPage />} />
            <Route path="login" element={<RedirectKeepSearch to="/auth/login" />} />
            <Route path="signup" element={<RedirectKeepSearch to="/auth/signup" />} />
            <Route path="auth/login" element={<LoginPage />} />
            <Route path="auth/signup" element={<SignupPage />} />
            <Route path="auth/verify" element={<VerifyEmailPage />} />
            <Route path="auth/forgot" element={<ForgotPasswordPage />} />
            <Route path="auth/reset" element={<ResetPasswordPage />} />
            <Route path="auth/line/callback" element={<LineCallbackPage />} />
            <Route path="auth/line/complete" element={<LineCompletePage />} />
            <Route path="auth/google/callback" element={<GoogleCallbackPage />} />
            <Route path="auth/complete" element={<LineCompletePage />} />
            <Route path="wallet" element={<WalletPage />} />
            <Route path="wallet/topup" element={<TopupPage />} />
            <Route path="wallet/pay/:status" element={<PayResultPage />} />
            <Route path="library" element={<LibraryPage />} />
            <Route path="history" element={<HistoryPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="me" element={<MePage />} />
            <Route path="u/:slug" element={<ProfilePage />} />
            {/* TWILIGHT_COLLECTION_HIDDEN */}
            <Route path="me/collection" element={<Navigate to="/" replace />} />
            <Route path="me/collection/discover" element={<Navigate to="/" replace />} />
            <Route path="me/stats" element={<Navigate to="/" replace />} />
            <Route path="me/achievements" element={<Navigate to="/" replace />} />
            <Route path="me/identity" element={<Navigate to="/" replace />} />
            <Route path="me/wrapped" element={<Navigate to="/" replace />} />
            <Route path="share/identity/:token" element={<Navigate to="/" replace />} />
            <Route path="events" element={<Navigate to="/" replace />} />
            <Route path="events/:slug" element={<Navigate to="/" replace />} />
            <Route path="me/settings" element={<SettingsPage />} />
            {/* TWILIGHT_COLLECTION_HIDDEN */}
            <Route path="me/settings/collection" element={<Navigate to="/" replace />} />
            <Route path="me/settings/devices" element={<DevicesPage />} />
            <Route path="me/settings/line" element={<LineAccountPage />} />
            <Route path="me/settings/delete" element={<DeleteAccountPage />} />
            <Route path="help" element={<HelpPage />} />
            <Route path="news" element={<NewsPage />} />
            <Route path="guide" element={<GuidePage />} />
            <Route path="help/report" element={<ReportPage />} />
            <Route path="authors/:authorId" element={<AuthorPage />} />
            <Route path="legal/tos" element={<LegalTosPage />} />
            <Route path="legal/privacy" element={<LegalPrivacyPage />} />
            <Route path="legal/coins" element={<LegalCoinsPage />} />
            <Route path="legal/takedown" element={<LegalTakedownPage />} />

            <Route path="writer" element={<WriterLayout />}>
              <Route index element={<WriterDashboard />} />
              <Route path="news" element={<WriterNewsPage />} />
              <Route path="learn" element={<WriterLearnPage />} />
              <Route path="learn/:postId" element={<WriterLearnPage />} />
              <Route path="works" element={<WriterWorksPage />} />
              <Route path="works/new" element={<WriterWorkForm />} />
              <Route path="works/:workId" element={<WriterWorkDetailPage />} />
              <Route path="works/:workId/edit" element={<WriterWorkForm />} />
              <Route path="works/:workId/chapters/new" element={<WriterChapterForm />} />
              <Route path="works/:workId/chapters/:chapterId/edit" element={<WriterChapterForm />} />
              <Route path="payout" element={<WriterPayoutPage />} />
              <Route path="commission" element={<WriterCommissionPage />} />
              <Route path="reports" element={<WriterReportsPage />} />
              <Route path="comments" element={<WriterCommentsPage />} />
              {/* TWILIGHT_COLLECTION_HIDDEN — writer suite redirects (see 9520060) */}
              <Route path="stats" element={<Navigate to="/writer" replace />} />
              <Route path="rewards" element={<Navigate to="/writer" replace />} />
              <Route path="identity" element={<Navigate to="/writer" replace />} />
              {/* TWILIGHT_COLLECTION_HIDDEN */}
              <Route path="yearly" element={<Navigate to="/writer" replace />} />
              <Route path="notifications" element={<WriterNotificationsPage />} />
              <Route path="terms" element={<WriterTermsPage />} />
              <Route path="register" element={<WriterRegisterPage />} />
            </Route>

            <Route path="admin" element={<AdminLayout />}>
              <Route index element={<AdminDashboard />} />
              <Route path="creator-news" element={<AdminCreatorNewsPage />} />
              <Route path="creator-learn" element={<AdminCreatorLearnPage />} />
              <Route path="activity" element={<AdminActivityPage />} />
              <Route path="authors" element={<AdminAuthorsPage />} />
              <Route path="authors/:authorId" element={<AdminAuthorDetailPage />} />
              <Route path="works" element={<AdminWorksPage />} />
              <Route path="categories" element={<AdminCategoriesPage />} />
              <Route path="work-types" element={<AdminWorkTypesPage />} />
              <Route path="banners" element={<AdminBannersPage />} />
              <Route path="assets" element={<AdminAssetsPage />} />
              <Route path="comments" element={<AdminCommentsPage />} />
              <Route path="reports" element={<AdminReportsPage />} />
              <Route path="takedowns" element={<AdminTakedownsPage />} />
              <Route path="users" element={<AdminUsersPage />} />
              <Route path="reader-crm" element={<Navigate to="/admin/reader-ranks?tab=crm" replace />} />
              <Route path="gold-codes" element={<AdminGoldCodesPage />} />
              <Route path="coin-packs" element={<AdminCoinPacksPage />} />
              <Route path="topup-cycle" element={<AdminTopupCyclePage />} />
              <Route path="reader-ranks" element={<AdminReaderRanksPage />} />
              <Route path="tiers" element={<AdminTiersPage />} />
              <Route path="ledger" element={<AdminLedgerPage />} />
              <Route path="payouts" element={<AdminPayoutsPage />} />
              <Route path="refunds" element={<AdminRefundsPage />} />
              <Route path="topup-slips" element={<Navigate to="/admin/ledger" replace />} />
              <Route path="free-coins" element={<AdminFreeCoinsPage />} />
              <Route path="emails" element={<AdminEmailsPage />} />
              <Route path="line" element={<AdminLinePage />} />
              <Route path="legal" element={<AdminLegalPagesPage />} />
              <Route path="contact" element={<AdminContactLinksPage />} />
              {/* TWILIGHT_COLLECTION_HIDDEN — admin suite redirects (see 9520060) */}
              <Route path="collection" element={<Navigate to="/admin" replace />} />
              <Route path="achievements" element={<Navigate to="/admin" replace />} />
              <Route path="creator-rewards" element={<Navigate to="/admin" replace />} />
              <Route path="events" element={<Navigate to="/admin" replace />} />
              <Route path="identity" element={<Navigate to="/admin" replace />} />
            </Route>

            {/* Unknown paths: real "not found" page (noindex via RouteSeo; server answers 404) */}
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
        </Suspense>
        </AdultCatalogProvider>
        </ProfileCompletionGate>
        </AuthHydrationGate>
      </BrowserRouter>
      </ErrorBoundary>
    </ToastProvider>
    </SiteAssetsProvider>
    </AppProvider>
    </ThemeProvider>
  );
}
