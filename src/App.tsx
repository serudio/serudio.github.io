import { Suspense } from "react";
import { Routes, Route } from "react-router-dom";
import Box from "@mui/material/Box";
import SiteHeader from "./components/SiteHeader";
import PageChromeProvider from "./components/PageChromeProvider";
import HomePage from "./pages/HomePage";
import ConvertersIndexPage from "./pages/ConvertersIndexPage";
import PrivacyPage from "./pages/PrivacyPage";
import SignInPage from "./pages/SignInPage";
import BooksPage from "./pages/books/BooksPage";
import QuotesPage from "./pages/quotes/QuotesPage";
import GoalsPage from "./pages/goals/GoalsPage";
import FinancePage from "./pages/finance/FinancePage";
import OwnScriptsOnly from "./pages/finance/OwnScriptsOnly";
import ResolutionsPage from "./pages/resolutions/ResolutionsPage";
import WorkoutsPage from "./pages/workouts/WorkoutsPage";
import TodoPage from "./pages/todo/TodoPage";
import TravelPage from "./pages/travel/TravelPage";
import TravelTripPage from "./pages/travel/TravelTripPage";
import TravelRecommendedPage from "./pages/travel/TravelRecommendedPage";
import SharedTripPage from "./pages/travel/SharedTripPage";
import QuotePage from "./pages/quotes/QuotePage";
import QuotesAdminPage from "./pages/quotes/QuotesAdminPage";
import BooksAdminPage from "./pages/books/BooksAdminPage";
import RequireAuth from "./auth/RequireAuth";
import { useAuthReturn } from "./auth/useAuthReturn";
import { converters } from "./data/converters";

export default function App() {
  useAuthReturn();

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        // Header and page, nothing else: the header is one compact row
        // now, so the wide gap that used to separate two blocks of
        // furniture just pushed the content down.
        gap: 1.5,
        p: 2,
      }}
    >
      {/* The header reads its width and its back link from whichever
          page is mounted, so it wraps the routes rather than sitting
          beside them. */}
      <PageChromeProvider>
        <SiteHeader />

        <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/converters" element={<ConvertersIndexPage />} />
        {converters.map(({ slug, titleKey, seoDescriptionKey, Page }) => (
          <Route
            key={slug}
            path={`/converters/${slug}`}
            element={
              <Suspense fallback={null}>
                <Page
                  slug={slug}
                  titleKey={titleKey}
                  seoDescriptionKey={seoDescriptionKey}
                />
              </Suspense>
            }
          />
        ))}
        {/* Quotes. The admin route is declared before the permalink so
            "/quotes/admin" is not swallowed as a slug. */}
        <Route path="/quotes" element={<QuotesPage />} />
        <Route
          path="/quotes/admin"
          element={
            <RequireAuth admin>
              <QuotesAdminPage />
            </RequireAuth>
          }
        />
        <Route path="/quotes/:slug" element={<QuotePage />} />
        {/* Travel. The recommended catalogue is public; a packing list
            is private data, so the rest sits behind RequireAuth — and
            the database enforces the same thing (migration 0011). */}
        <Route path="/travel/recommended" element={<TravelRecommendedPage />} />
        {/* A trip opened by link. Deliberately outside RequireAuth: the
            token in the URL is what grants access, and a signed-out
            visitor reads it. Signing in is what unlocks editing, which
            the database decides, not this route. */}
        <Route path="/travel/share" element={<SharedTripPage />} />
        <Route
          path="/travel"
          element={
            <RequireAuth>
              <TravelPage />
            </RequireAuth>
          }
        />
        <Route
          path="/travel/t/:tripId"
          element={
            <RequireAuth>
              <TravelTripPage />
            </RequireAuth>
          }
        />
        {/* Goals are the account's own, like a packing list: behind
            RequireAuth here, and scoped to auth.uid() in the database
            (migration 0019), which is the half that actually holds. */}
        <Route
          path="/goals"
          element={
            <RequireAuth>
              <GoalsPage />
            </RequireAuth>
          }
        />
        {/* Year resolutions: private in the same two places (migration
            0025). */}
        <Route
          path="/resolutions"
          element={
            <RequireAuth>
              <ResolutionsPage />
            </RequireAuth>
          }
        />
        {/* Workouts, like goals, are the account's own — RequireAuth
            here, and auth.uid() in the database (migration 0020). */}
        <Route
          path="/workouts"
          element={
            <RequireAuth>
              <WorkoutsPage />
            </RequireAuth>
          }
        />
        {/* "100 todo", same again: the account's own list, scoped to
            auth.uid() in the database (migration 0022). */}
        <Route
          path="/100-todo"
          element={
            <RequireAuth>
              <TodoPage />
            </RequireAuth>
          }
        />
        {/* Finance is the owner's alone, not each visitor's own: admin
            here, and is_admin() in the database (migration 0026). */}
        <Route
          path="/finance"
          element={
            <RequireAuth admin>
              <OwnScriptsOnly>
                <FinancePage />
              </OwnScriptsOnly>
            </RequireAuth>
          }
        />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/signin" element={<SignInPage />} />

        {/*
          Both spellings render the catalogue. "/books/" is the indexed,
          canonical URL (see src/pages/books/paths.ts); "/books" exists so
          the in-app link and a hand-typed URL don't 404 before GitHub
          Pages gets a chance to redirect.
        */}
        <Route path="/books" element={<BooksPage />} />
        <Route path="/books/" element={<BooksPage />} />
        <Route
          path="/books/admin"
          element={
            <RequireAuth admin>
              <BooksAdminPage />
            </RequireAuth>
          }
        />
        </Routes>
      </PageChromeProvider>
    </Box>
  );
}
