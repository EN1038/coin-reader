import { useEffect as useSeoEffect } from 'react';
import { useLocation as useSeoLocation } from 'react-router-dom';
import { applyClientSeo } from './lib/clientSeo';
import { BRAND_TITLE, publicPage } from './lib/publicSeo';
import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { PageLoading } from './components/PageLoading';
import { AppProvider, useApp } from './context/AppContext';
import { AdultCatalogProvider } from './context/AdultCatalogContext';
import { SiteAssetsProvider } from './context/SiteAssetsContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppShell } from './components/AppShell';
import { ToastProvider } from './components/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { createErrorReporter, notifyError, setErrorReporter } from './lib/errors';
import { getSupabase } from './lib/supabase';
import { HomePage } from './pages/HomePage';
import { SearchPage } from './pages/SearchPage';
import { SeriesPage } from './pages/SeriesPage';
import { ReadNovelPage } from './pages/ReadNovelPage';
import { ReadMangaPage } from './pages/ReadMangaPage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { TopupPage } from './pages/TopupPage';
import { PayResultPage } from './pages/PayResultPage';
import { WalletPage } from './pages/WalletPage';
import { LibraryPage } from './pages/LibraryPage';
import { HistoryPage } from './pages/HistoryPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { RankingPage } from './pages/RankingPage';
import { MePage } from './pages/MePage';
import { ProfilePage } from './pages/ProfilePage';
import { LegalTosPage } from './pages/LegalTosPage';
import { LegalPrivacyPage } from './pages/LegalPrivacyPage';
import { LegalCoinsPage } from './pages/LegalCoinsPage';
import { GuidePage } from './pages/GuidePage';
import { LegalTakedownPage } from './pages/LegalTakedownPage';
import { HelpPage } from './pages/HelpPage';
import { ReportPage } from './pages/ReportPage';
import { SettingsPage } from './pages/SettingsPage';
import { DevicesPage } from './pages/DevicesPage';
import { DeleteAccountPage } from './pages/DeleteAccountPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { AuthorPage } from './pages/AuthorPage';
import { WriterLayout } from './pages/writer/WriterLayout';
import { WriterDashboard } from './pages/writer/WriterDashboard';
import { WriterWorksPage } from './pages/writer/WriterWorksPage';
import { WriterWorkDetailPage } from './pages/writer/WriterWorkDetailPage';
import { WriterWorkForm } from './pages/writer/WriterWorkForm';
import { WriterChapterForm } from './pages/writer/WriterChapterForm';
import { WriterPayoutPage } from './pages/writer/WriterPayoutPage';
import { WriterRegisterPage } from './pages/writer/WriterRegisterPage';
import { WriterCommissionPage } from './pages/writer/WriterCommissionPage';
import { WriterReportsPage } from './pages/writer/WriterReportsPage';
import { WriterCommentsPage } from './pages/writer/WriterCommentsPage';
import { WriterNotificationsPage } from './pages/writer/WriterNotificationsPage';
import { WriterTermsPage } from './pages/writer/WriterTermsPage';
import { AdminLayout } from './pages/admin/AdminLayout';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { AdminAuthorsPage } from './pages/admin/AdminAuthorsPage';
import { AdminWorksPage } from './pages/admin/AdminWorksPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';
import { AdminCommentsPage } from './pages/admin/AdminCommentsPage';
import { AdminTakedownsPage } from './pages/admin/AdminTakedownsPage';
import { AdminLedgerPage } from './pages/admin/AdminLedgerPage';
import { AdminPayoutsPage } from './pages/admin/AdminPayoutsPage';
import { AdminRefundsPage } from './pages/admin/AdminRefundsPage';
import { AdminTopupSlipsPage } from './pages/admin/AdminTopupSlipsPage';
import { AdminFreeCoinsPage } from './pages/admin/AdminFreeCoinsPage';
import { AdminEmailsPage } from './pages/admin/AdminEmailsPage';
import { AdminLinePage } from './pages/admin/AdminLinePage';
import { LineAccountPage } from './pages/LineAccountPage';
import { LineCallbackPage } from './pages/LineCallbackPage';
import { LineCompletePage } from './pages/LineCompletePage';
import { GoogleCallbackPage } from './pages/GoogleCallbackPage';
import { AdminCategoriesPage } from './pages/admin/AdminCategoriesPage';
import { AdminWorkTypesPage } from './pages/admin/AdminWorkTypesPage';
import { AdminBannersPage } from './pages/admin/AdminBannersPage';
import { AdminAssetsPage } from './pages/admin/AdminAssetsPage';
import { AdminAuthorDetailPage } from './pages/admin/AdminAuthorDetailPage';
import { AdminActivityPage } from './pages/admin/AdminActivityPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { AdminGoldCodesPage } from './pages/admin/AdminGoldCodesPage';
import { AdminCoinPacksPage } from './pages/admin/AdminCoinPacksPage';
import { AdminTiersPage } from './pages/admin/AdminTiersPage';
import { AdminReaderRanksPage } from './pages/admin/AdminReaderRanksPage';
import { AdminTopupCyclePage } from './pages/admin/AdminTopupCyclePage';
import { AdminLegalPagesPage } from './pages/admin/AdminLegalPagesPage';
import { AdminContactLinksPage } from './pages/admin/AdminContactLinksPage';
// TWILIGHT_COLLECTION_HIDDEN — restore these page imports when un-hiding routes below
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
  const { loading } = useApp();
  if (loading) return <PageLoading variant="full" label="กำลังตรวจสอบเซสชัน…" />;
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
        <AdultCatalogProvider>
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
            <Route path="guide" element={<GuidePage />} />
            <Route path="help/report" element={<ReportPage />} />
            <Route path="authors/:authorId" element={<AuthorPage />} />
            <Route path="legal/tos" element={<LegalTosPage />} />
            <Route path="legal/privacy" element={<LegalPrivacyPage />} />
            <Route path="legal/coins" element={<LegalCoinsPage />} />
            <Route path="legal/takedown" element={<LegalTakedownPage />} />

            <Route path="writer" element={<WriterLayout />}>
              <Route index element={<WriterDashboard />} />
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
              <Route path="topup-slips" element={<AdminTopupSlipsPage />} />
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

            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        </AdultCatalogProvider>
        </AuthHydrationGate>
      </BrowserRouter>
      </ErrorBoundary>
    </ToastProvider>
    </SiteAssetsProvider>
    </AppProvider>
    </ThemeProvider>
  );
}
